// The assistant inside the board, against a pretend model. No test here uses the internet.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.js';
import { serve } from '../src/server.js';
import { Ai, CHAT_TOOLS } from '../src/ai.js';
import { fromPage, isPublic, plain, readPosting } from '../src/posting.js';
import { plan } from '../public/js/plan.js';

const APP = path.resolve(import.meta.dirname, '..');
const KEY = 'sk-test-0123456789-SECRET';
function board() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hb-ai-'));
  fs.mkdirSync(path.join(d, 'applications'));
  for (const [a, b] of [
    ['tracker.md', 'applications/tracker.md'],
    ['PROFILE.md', 'PROFILE.md'],
    ['huntboard.json', 'huntboard.json'],
  ])
    fs.copyFileSync(path.join(APP, 'templates', a), path.join(d, b));
  const s = new Store(d);
  s.addApplication({ company: 'Acme', role: 'Dev', location: 'Remote', via: 'Site' });
  return s;
}
const sse = (list) => list.map((e) => `event: ${e.type ?? 'x'}\ndata: ${JSON.stringify(e)}\n\n`).join('');
// Claude's stream, cut into small pieces so that a line never arrives whole.
const claude = (blocks, stop) => [
  { type: 'message_start', message: { usage: { input_tokens: 10 } } },
  ...blocks.flatMap((b, index) => {
    const d = (delta) => ({ type: 'content_block_delta', index, delta });
    if (b.type === 'text')
      return [
        { type: 'content_block_start', index, content_block: { type: 'text', text: '' } },
        d({ type: 'text_delta', text: b.text }),
      ];
    if (b.type === 'thinking')
      return [
        {
          type: 'content_block_start',
          index,
          content_block: { type: 'thinking', thinking: '', signature: '' },
        },
        d({ type: 'signature_delta', signature: b.signature }),
      ];
    const s = JSON.stringify(b.input);
    return [
      {
        type: 'content_block_start',
        index,
        content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} },
      },
      d({ type: 'input_json_delta', partial_json: s.slice(0, 5) }),
      d({ type: 'input_json_delta', partial_json: s.slice(5) }),
    ];
  }),
  { type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 5 } },
];
function fake(turns) {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ url, headers: init.headers, body: init.body && JSON.parse(init.body) });
    if (url.includes('/models'))
      return Response.json({
        data: [
          { id: 'other', created_at: '2027-01-01' },
          { id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6', created_at: '2026-01-01' },
        ],
      });
    const t = turns.shift();
    if (t instanceof Response) return t;
    const bytes = new TextEncoder().encode(sse(t));
    return new Response(
      new ReadableStream({
        start(c) {
          for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
          c.close();
        },
      }),
    );
  };
  return { fetch, seen };
}
async function talk(turns, words, reply = () => true) {
  const store = board(),
    f = fake(turns),
    ai = new Ai(store, f);
  await ai.connect({ provider: 'anthropic', key: KEY });
  const got = [];
  const say = (w) =>
    ai.chat({ id: 'a', words: w }, (m) => {
      got.push(m);
      if (m.type === 'ask') setImmediate(() => ai.answer('a', m.id, reply(m)));
    });
  await say(words);
  return { store, ai, got, say, posts: f.seen.filter((x) => x.body) };
}

test('the key is checked, saved for this person only, and never sent back to the page', async () => {
  const store = board(),
    f = fake([]),
    ai = new Ai(store, f);
  const r = await ai.connect({ provider: 'anthropic', key: ` ${KEY} ` });
  assert.equal(r.model, 'claude-opus-5-6');
  assert.equal(f.seen[0].headers['x-api-key'], KEY);
  if (process.platform !== 'win32') assert.equal(fs.statSync(ai.file).mode & 0o777, 0o600);
  const srv = await serve(store, 0, { appDir: APP }, null, null, null, ai);
  const at = `http://localhost:${srv.address().port}`;
  const state = await (await fetch(`${at}/api/state`)).text();
  assert.ok(!state.includes(KEY) && JSON.parse(state).ai.end === KEY.slice(-4));
  assert.equal(
    (
      await fetch(`${at}/api/ai/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
        body: '{}',
      })
    ).status,
    403,
  );
  srv.close();
  assert.equal(ai.off().provider, undefined);
  assert.ok(!fs.existsSync(ai.file));
});

test('a key the service refuses is not saved', async () => {
  const ai = new Ai(board(), {
    fetch: async () => Response.json({ error: { message: 'invalid x-api-key' } }, { status: 401 }),
  });
  await assert.rejects(ai.connect({ provider: 'anthropic', key: KEY }), /did not accept this key/);
  assert.equal(ai.saved, null);
});

test('the key is never sent to a plain http address on another computer', async () => {
  const ai = new Ai(board(), fake([]));
  await assert.rejects(ai.connect({ provider: 'local', base: 'http://192.168.1.5/v1', key: KEY }), /https/);
});

test('a saved key does not follow to a different address', async () => {
  const f = fake([]),
    ai = new Ai(board(), f);
  await ai.connect({ provider: 'local', base: 'https://one.example/v1', key: KEY });
  await ai.connect({ provider: 'local', base: 'https://one.example/v1/' });
  assert.equal(f.seen[1].headers.authorization, `Bearer ${KEY}`);
  await ai.connect({ provider: 'local', base: 'https://two.example/v1' });
  assert.equal(f.seen[2].headers.authorization, undefined);
});

test('looking needs no question, and the history goes back to Claude unchanged', async () => {
  const think = { type: 'thinking', thinking: '', signature: 'sig==' },
    call = { type: 'tool_use', id: 't1', name: 'get_overview', input: {} };
  const { got, posts, say } = await talk(
    [
      claude([think, { type: 'text', text: 'Looking.' }, call], 'tool_use'),
      claude([{ type: 'text', text: 'Sent: ünï 1' }], 'end_turn'),
      claude([{ type: 'text', text: 'Sure.' }], 'end_turn'),
    ],
    'How is it going?',
  );
  assert.deepEqual(
    got.map((m) => m.type),
    ['words', 'look', 'done', 'words', 'end'],
  );
  assert.equal(got[3].text, 'Sent: ünï 1');
  const second = posts[1].body.messages;
  assert.deepEqual(second[1].content, [think, { type: 'text', text: 'Looking.' }, call]);
  assert.equal(second[2].content[0].tool_use_id, 't1');
  assert.ok(Object.keys(JSON.parse(second[2].content[0].content)).length);
  await say('Thanks');
  assert.equal(got.at(-2).text, 'Sure.');
});

test('a change waits for a yes, and a no changes nothing', async () => {
  const change = () => [
    claude(
      [{ type: 'tool_use', id: 't1', name: 'update_status', input: { num: 1, stage: 'rejected' } }],
      'tool_use',
    ),
    claude([{ type: 'text', text: 'ok' }], 'end_turn'),
  ];
  let before;
  const no = await talk(change(), 'Acme said no', () => false);
  assert.equal(no.store.state().applications[0].stage, 'submitted');
  assert.match(no.posts[1].body.messages[2].content[0].content, /declined/);
  const yes = await talk(change(), 'Acme said no', (m) => {
    before = m;
    return true;
  });
  assert.equal(before.tool, 'update_status');
  assert.equal(yes.store.state().applications[0].stage, 'rejected');
});

test('every tool that can change the board asks first', () => {
  const free = CHAT_TOOLS.filter((t) => t.annotations.readOnlyHint)
    .map((t) => t.name)
    .sort();
  assert.deepEqual(free, [
    'check_company',
    'find_applications',
    'get_application',
    'get_overview',
    'get_profile',
    'list_leads',
    'read_posting',
  ]);
});

test('a link the person did not give is not opened without asking', async () => {
  const open = (url) => [
    claude([{ type: 'tool_use', id: 't1', name: 'read_posting', input: { url } }], 'tool_use'),
    claude([{ type: 'text', text: 'ok' }], 'end_turn'),
  ];
  const strange = await talk(open('https://evil.example/?secret=1'), 'Hello', () => false);
  assert.ok(strange.got.some((m) => m.type === 'ask' && m.tool === 'read_posting'));
  const { ai } = strange;
  ai.chats.get('a').links.add('https://jobs.example/1');
  assert.ok(ai.known(ai.chats.get('a'), 'https://jobs.example/1'));
  assert.ok(!ai.known(ai.chats.get('a'), 'https://jobs.example/1?name=Sam'));
});

test('a failure leaves the talk usable, and a refusal is said plainly', async () => {
  const { got, say, ai } = await talk(
    [
      claude([], 'refusal'),
      Response.json({ error: { message: 'slow down' } }, { status: 429 }),
      claude([{ type: 'text', text: 'Hi' }], 'end_turn'),
    ],
    'One',
  );
  assert.match(got.at(-1).note, /declined/);
  await assert.rejects(say('Two'), /limit/);
  assert.equal(ai.chats.get('a').history.length, 0);
  await say('Three');
  assert.equal(got.at(-1).type, 'end');
});

test('closing the page while a question is open means no', async () => {
  const store = board(),
    ai = new Ai(
      store,
      fake([
        claude(
          [{ type: 'tool_use', id: 't1', name: 'update_status', input: { num: 1, stage: 'rejected' } }],
          'tool_use',
        ),
      ]),
    );
  await ai.connect({ provider: 'anthropic', key: KEY });
  const stop = new AbortController();
  await assert.rejects(
    ai.chat({ id: 'a', words: 'x' }, (m) => m.type === 'ask' && stop.abort(), stop.signal),
  );
  assert.equal(store.state().applications[0].stage, 'submitted');
  assert.equal(ai.chats.get('a').busy, false);
});

test('models that speak the OpenAI format work too, tool calls in pieces', async () => {
  const seen = [];
  const srv = http.createServer((req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'tiny' }] }));
    let b = '';
    req
      .on('data', (d) => (b += d))
      .on('end', () => {
        seen.push(JSON.parse(b));
        const c = (delta, finish_reason = null) =>
          `data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`;
        res.end(
          seen.length === 1
            ? c({
                tool_calls: [
                  { index: 0, id: 'c1', function: { name: 'check_company', arguments: '{"comp' } },
                ],
              }) +
                c({ tool_calls: [{ index: 0, function: { arguments: 'any":"Acme"}' } }] }) +
                c({}, 'tool_calls') +
                'data: [DONE]\n\n'
            : `${c({ content: 'Once.' }, 'stop')}data: [DONE]\n\n`,
        );
      });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const ai = new Ai(board());
  await ai.connect({ provider: 'local', base: `http://127.0.0.1:${srv.address().port}/v1/` });
  const got = [];
  await ai.chat({ id: 'a', words: 'Did I apply to Acme?' }, (m) => got.push(m));
  srv.close();
  assert.deepEqual(
    got.map((m) => m.type),
    ['look', 'done', 'words', 'end'],
  );
  assert.equal(seen[1].messages.at(-1).tool_call_id, 'c1');
});

test('a job link cannot reach this computer or the home network', async () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '192.168.0.1',
    '169.254.169.254',
    '172.20.0.1',
    '100.100.1.1',
    '0.0.0.0',
    '::1',
    'fe80::1',
    'fd00::1',
    '::ffff:127.0.0.1',
    '64:ff9b::7f00:1',
    '2002:7f00:1::',
  ])
    assert.equal(isPublic(ip), false, ip);
  for (const ip of ['8.8.8.8', '2606:4700::1111']) assert.equal(isPublic(ip), true, ip);
  for (const u of [
    'http://example.com',
    'https://127.0.0.1/',
    'https://localhost/',
    'https://[::1]/',
    'file:///etc/passwd',
    'nonsense',
  ])
    await assert.rejects(readPosting(u), undefined, u);
});

test('a posting is read from the hidden copy that search engines use', async () => {
  const ld = {
    '@type': 'JobPosting',
    title: 'Backend Engineer',
    hiringOrganization: { name: 'Acme &amp; Co' },
    jobLocation: { address: { addressLocality: 'Austin', addressRegion: 'TX' } },
    jobLocationType: 'TELECOMMUTE',
    baseSalary: { currency: 'USD', value: { minValue: 120000, maxValue: 150000, unitText: 'YEAR' } },
    datePosted: '2026-12-01T00:00',
    description: '&lt;p&gt;Build&lt;/p&gt;&lt;ul&gt;&lt;li&gt;APIs&lt;/li&gt;&lt;/ul&gt;',
  };
  const r = await readPosting(
    'https://careers.acme.example/1',
    async () => `<script type="application/ld+json">${JSON.stringify(ld)}</script>`,
  );
  assert.deepEqual(
    [r.company, r.role, r.location, r.pay, r.posted, r.text],
    [
      'Acme & Co',
      'Backend Engineer',
      'Austin, TX, Remote',
      '$120,000 - $150,000 per year',
      '2026-12-01',
      'Build\n\n- APIs',
    ],
  );
  assert.equal(fromPage('<title>Dev at Acme</title>').role, 'Dev');
  assert.equal(plain('<script>x()</script>a<br>b &#8364;'), 'a\nb €');
});

test('the city has one floor for each application', () => {
  const apps = [1, 2, 3].map((num) => ({
    num,
    date: num < 3 ? '2026-12-28' : '2026-12-30',
    stage: 'submitted',
    company: 'A',
    role: 'B',
  }));
  const p = plan(
    [...apps, { ...apps[0], num: 9, date: '2027-02-01' }, { ...apps[0], num: 8, date: 'soon' }],
    '2026-12-31',
  );
  assert.deepEqual(
    p.floors.map((f) => f.num),
    [1, 2, 3],
  );
  assert.equal(p.floors[0].x, p.floors[1].x);
  assert.ok(p.floors[1].y > p.floors[0].y && p.floors[2].x > p.floors[0].x);
  assert.equal(p.weeks, 1);
  assert.equal(plan([], '2026-12-31').floors.length, 0);
  // The busiest day still fits on the screen.
  const busy = plan(
    Array.from({ length: 200 }, (_, i) => ({ ...apps[0], num: i + 1 })),
    '2026-12-31',
  );
  assert.ok(busy.floors.at(-1).y + busy.tall < 12);
});
