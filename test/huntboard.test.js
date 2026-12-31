import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.js';
import { handle, TOOLS } from '../src/mcp.js';
import { serve } from '../src/server.js';
import { Scheduler, DEFAULT_SCHEDULE, dueRuns, nextRun, buildCommand, validate } from '../src/scheduler.js';
import { stageOf } from '../src/parse.js';
import { makeDemo } from '../src/demo.js';

const HEAD =
  '# T\n\n| # | Date | Company | Role | Location | Via | Status | Folder |\n|---|---|---|---|---|---|---|---|\n';
const ROW =
  '| 1 | 2026-12-01 | Acme | Engineer | Atlanta, GA | Ashby | Submitted | [link](2026-12-01_acme/application.md) |\n';
function space(rows = ROW) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hb-'));
  fs.mkdirSync(path.join(d, 'applications'));
  fs.writeFileSync(path.join(d, 'applications/tracker.md'), `${HEAD}${rows}\n## Notes\n- keep me\n`);
  fs.writeFileSync(path.join(d, 'huntboard.json'), '{"companyCap":2,"homePlaces":["Atlanta"]}');
  return new Store(d);
}
const file = (s) => fs.readFileSync(s.tracker, 'utf8');

test('status text maps to stages', () => {
  for (const [t, s] of [
    ['Submitted (screening)', 'submitted'],
    ['Rejected by 2026-12-09', 'rejected'],
    ['**Moving forward**: x', 'moving'],
    ['**Interview** 2026-12-30', 'interview'],
    ['Closed 2026-12-28 (limit)', 'closed'],
    ['Duplicate (same job)', 'duplicate'],
  ])
    assert.equal(stageOf(t), s);
});
test('adding writes the tracker, keeps the notes, and refuses repeats and full companies', () => {
  const s = space();
  const add = (role, x) =>
    s.addApplication({ company: 'Acme', role, location: 'Remote', via: 'Lever | odd', ...x });
  assert.throws(() => add('engineer'), /Already applied/);
  assert.equal(add('Designer').num, 2);
  assert.throws(() => add('Writer'), /limit 2/);
  assert.equal(add('Writer', { allow_over_cap: true }).num, 3);
  assert.match(file(s), /\| 3 \|.*Lever \/ odd.*\n\n## Notes\n- keep me/);
});
test('first application works on an empty tracker', () => {
  const s = space('');
  assert.equal(s.addApplication({ company: 'A', role: 'B', location: 'C', via: 'D' }).num, 1);
  assert.equal(s.summary().total, 1);
});
test('status change edits only its own row and makes a backup', () => {
  const s = space(ROW + ROW.replace('| 1 |', '| 11 |').replace('Engineer', 'Other'));
  s.setStage(1, 'interview', 'Tue | 2 PM');
  assert.match(file(s), /\| 1 \|.*\*\*Interview\*\*.*Tue \/ 2 PM/);
  assert.match(file(s), /\| 11 \|.*\| Submitted \|/);
  assert.equal(fs.readdirSync(path.join(s.dataDir, 'backups')).length, 1);
  assert.throws(() => s.setStage(1, 'hired'), /Unknown status/);
  assert.throws(() => s.setStage(99, 'offer'), /no application/);
});
test('edits made to the file by other tools show up, and a finished task stays finished', () => {
  const s = space();
  fs.writeFileSync(s.tracker, file(s).replace('Submitted', 'Rejected 2026-12-05'));
  s.sync();
  assert.equal(s.get('select stage from applications').stage, 'rejected');
  const t = s.putTask({ key: 'k', title: 'Call' });
  s.closeTask(t.id);
  s.putTask({ key: 'k', title: 'Call them' });
  assert.equal(s.get("select state from tasks where key='k'").state, 'done');
});
test('two assistants cannot work on one job', () => {
  const s = space(),
    j = { company: 'Zed', role: 'Dev', step: 'form filled' };
  s.saveProgress(j, 'claude');
  assert.throws(() => s.saveProgress(j, 'codex'), /working on this/);
  s.saveProgress(j, 'claude');
});
test('assistant tools answer over MCP and report errors as results', () => {
  const s = space(),
    me = {};
  const call = (name, args) =>
    handle(s, { id: 2, method: 'tools/call', params: { name, arguments: args } }, me);
  handle(s, { id: 1, method: 'initialize', params: { clientInfo: { name: 'codex' } } }, me);
  assert.equal(handle(s, { id: 1, method: 'tools/list' }, me).result.tools.length, TOOLS.length);
  assert.equal(JSON.parse(call('get_overview').result.content[0].text).total, 1);
  assert.equal(call('add_application', { company: 'X' }).result.isError, true);
  assert.equal(handle(s, { method: 'notifications/initialized' }, me), null);
});
test('the server refuses other hosts, other origins and paths outside the app', async () => {
  const s = space(),
    srv = await serve(s, 0),
    port = srv.address().port;
  const req = (o, body) =>
    new Promise((ok) => {
      const r = http.request({ port, host: '127.0.0.1', ...o }, (x) => {
        x.resume();
        ok(x.statusCode);
      });
      r.end(body);
    });
  const post = (origin) =>
    req(
      { method: 'POST', path: '/api/application/1', headers: { origin, 'content-type': 'application/json' } },
      '{"note":"hi"}',
    );
  assert.equal(await req({ path: '/api/state' }), 200);
  assert.equal(await req({ path: '/api/state', headers: { host: 'evil.test' } }), 403);
  assert.equal(await post('http://evil.test'), 403);
  assert.equal(await post(`http://127.0.0.1:${port}`), 200);
  s.config.privateHost = 'mac.example.ts.net';
  const far = (origin) =>
    req(
      {
        method: 'POST',
        path: '/api/application/1',
        headers: { host: 'mac.example.ts.net', origin, 'content-type': 'application/json' },
      },
      '{"note":"hi"}',
    );
  assert.equal(await req({ path: '/api/state', headers: { host: 'mac.example.ts.net' } }), 200);
  assert.equal(await req({ path: '/api/state', headers: { host: 'x.mac.example.ts.net' } }), 403);
  assert.equal(await far('https://mac.example.ts.net'), 200);
  assert.equal(await far('https://evil.test'), 403);
  assert.equal(await req({ path: '/..%2f..%2fpackage.json' }), 404);
  srv.closeAllConnections();
  srv.close();
});

const at = (h, m = 0) => new Date(2026, 11, 28, h, m); // a Monday
const on = { ...DEFAULT_SCHEDULE, enabled: true, savedAt: +at(7) };
test('runs come due on time, never before the schedule was saved, and late ones count as missed', () => {
  assert.deepEqual(dueRuns(on, at(7, 59)), []);
  assert.equal(dueRuns(on, at(8, 1))[0].run.id, 'morning');
  assert.equal(dueRuns(on, at(9, 30))[0].late, true);
  assert.deepEqual(dueRuns({ ...on, savedAt: +at(12) }, at(12, 5)), []);
  assert.deepEqual(dueRuns({ ...on, enabled: false }, at(8, 1)), []);
  assert.equal(nextRun(on, at(21)).id, 'morning');
});
test('settings are checked', () => {
  assert.throws(() => validate({ ...on, runs: [{ ...on.runs[0], target: 0 }] }), /1 to 50/);
  assert.throws(() => validate({ ...on, runs: [{ ...on.runs[0], days: [] }] }), /one day/);
});
test('nothing bypasses permissions unless the person allowed it', () => {
  assert.ok(!buildCommand(on, 'x')[1].includes('bypassPermissions'));
  assert.ok(buildCommand({ ...on, unattended: true }, 'x')[1].includes('bypassPermissions'));
});
test('a run starts once, respects the daily limit, counts what was sent and keeps the report', () => {
  const s = space(),
    calls = [];
  const launch = (bin, args) => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter();
    c.stderr = new EventEmitter();
    c.pid = 999999;
    calls.push(args);
    launch.c = c;
    return c;
  };
  const k = new Scheduler(s, { launch, find: () => '/bin/x' });
  k.save({ ...on, dailyLimit: 3 });
  s.run("insert or replace into meta values('schedule',?)", JSON.stringify({ ...on, dailyLimit: 3 }));
  k.tick(at(8, 1));
  k.tick(at(8, 2));
  assert.equal(calls.length, 1);
  assert.match(calls[0][1], /at most 3 /);
  s.addApplication({ company: 'N', role: 'R', location: 'L', via: 'V' });
  launch.c.stdout.emit('data', 'All done');
  launch.c.emit('close', 0);
  const r = k.state().history[0];
  assert.equal(r.state, 'done');
  assert.equal(r.submitted, 1);
  assert.equal(r.report, 'All done');
  k.tick(at(8, 5));
  assert.equal(calls.length, 1);
  k.tick(at(15));
  assert.equal(k.state().history[0].state, 'missed');
});
test('the demo builds', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hb-'));
  const fill = makeDemo(d),
    s = new Store(d);
  fill(s);
  assert.ok(s.summary().total > 50);
});
test('the online copy holds nothing readable and opens only with the password', async () => {
  const { Online } = await import('../src/online.js');
  const { webcrypto } = await import('node:crypto');
  const zlib = await import('node:zlib');
  const s = space(),
    on = new Online(s, path.resolve(import.meta.dirname, '..'));
  on.setup();
  const out = on.build();
  const data = path.join(out, 'data');
  for (const f of fs.readdirSync(data)) assert.ok(!fs.readFileSync(path.join(data, f)).includes('Acme'));
  for (const f of fs.readdirSync(out, { recursive: true })) {
    const p = path.join(out, f);
    if (fs.statSync(p).isFile()) assert.ok(!fs.readFileSync(p).includes(on.config.password));
  }
  const lock = JSON.parse(fs.readFileSync(path.join(data, 'lock.json'))),
    b = fs.readFileSync(path.join(data, 'state.bin'));
  const read = async (pw, name = 'state') => {
    const raw = await webcrypto.subtle.importKey('raw', Buffer.from(pw), 'PBKDF2', false, ['deriveKey']);
    const k = await webcrypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', iterations: lock.iterations, salt: Buffer.from(lock.salt, 'hex') },
      raw,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt'],
    );
    return JSON.parse(
      zlib.gunzipSync(
        Buffer.from(
          await webcrypto.subtle.decrypt(
            { name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: Buffer.from(name) },
            k,
            b.subarray(12),
          ),
        ),
      ),
    );
  };
  assert.equal((await read(on.config.password)).applications[0].company, 'Acme');
  await assert.rejects(read('wrong'));
  await assert.rejects(read(on.config.password, 'apps-0'));
});
test('a run report lists what was sent, what was rejected and who to follow up with', () => {
  const s = space();
  let c;
  const k = new Scheduler(s, {
    find: () => '/bin/x',
    launch: () => {
      c = new EventEmitter();
      c.stdout = new EventEmitter();
      c.stderr = new EventEmitter();
      c.pid = 999999;
      return c;
    },
  });
  let told;
  k.onFinish = (x) => {
    told = x;
  };
  s.putOutreach({ person: 'Ann', org: 'Acme', status: 'sent', on_date: '2026-01-02' });
  k.start({ name: 'Night', mode: 'full', target: 2 });
  s.setStage(1, 'rejected');
  s.addApplication({ company: 'New', role: 'R', location: 'L', via: 'V' });
  s.setStage(2, 'interview');
  c.emit('close', 0);
  const r = k.state().history[0].summary;
  assert.deepEqual(
    [r.sent.length, r.rejected[0].num, r.followUps[0].person, r.totals.interviews],
    [1, 1, 'Ann', 1],
  );
  assert.equal(told.name, 'Night');
});
test('phone reports go only to the person with the one-time link, and the key never reaches the page', async () => {
  const { Telegram, reportText } = await import('../src/telegram.js');
  const key = '12345:' + 'A'.repeat(35);
  let updates = [];
  const sent = [];
  const http = async (url, o) => ({
    json: async () => ({
      ok: true,
      result: url.endsWith('getMe')
        ? { username: 'my_bot' }
        : url.endsWith('getUpdates')
          ? updates
          : sent.push(JSON.parse(o.body)),
    }),
  });
  const t = new Telegram(space(), { http });
  await assert.rejects(t.connect('nope'), /bot key/);
  await t.connect(key);
  const code = t.state().link.split('=')[1];
  const from = (id, text) => ({ message: { text, chat: { id, type: 'private' } } });
  updates = [from(1, '/start'), from(2, '/start guess')];
  await assert.rejects(t.finish(), /No message yet/);
  updates.push(from(7, `/start ${code}`));
  await t.finish();
  assert.equal(sent[0].chat_id, 7);
  assert.ok(!JSON.stringify(t.state()).includes(key));
  const bad = new Telegram(space(), {
    http: async (u) => {
      throw new Error(u);
    },
  });
  await assert.rejects(bad.connect(key), (e) => !e.message.includes(key));
  const a = { company: 'Acme', role: 'Dev', location: 'Remote', status: 'x' };
  const text = reportText({
    name: 'Night',
    state: 'done',
    target: 25,
    summary: {
      sent: Array(25).fill(a),
      rejected: [a],
      progress: [],
      followUps: [],
      tasks: [{ title: 'Call', due: null }],
      totals: { sent: 9, waiting: 1, rejected: 2, interviews: 0 },
    },
  });
  assert.match(text, /25 sent of up to 25, 1 new rejections/);
  assert.match(text, /and 17 more/);
  assert.ok(text.length < 4096);
});
test('a job logged by another tool is no longer in progress', () => {
  const s = space();
  s.saveProgress({ company: 'Acme', role: 'Engineer (123)', step: 'form filled' }, 'x');
  s.saveProgress({ company: 'Other', role: 'Dev', step: 'form filled' }, 'x');
  s.sync();
  assert.deepEqual(
    s.all('select company from progress').map((p) => p.company),
    ['Other'],
  );
});
test('job links: one spelling per job, and only safe https links', async () => {
  const { jobUrl } = await import('../src/leadcore.js');
  assert.equal(
    jobUrl('https://jobs.ashbyhq.com/x/1/application?utm_source=a&ref=b#top'),
    'https://jobs.ashbyhq.com/x/1',
  );
  assert.equal(jobUrl('https://x.co/job?id=7'), 'https://x.co/job?id=7');
  for (const u of [
    'http://x.co/a',
    'javascript:alert(1)',
    'https://localhost/a',
    'https://127.0.0.1/a',
    'https://a:b@x.co/',
    'nope',
    null,
  ])
    assert.equal(jobUrl(u), null, String(u));
});
test('leads: repeats, company limits and sent jobs are refused, and an application closes its lead', () => {
  const s = space(
    ROW +
      '| 2 | 2026-12-02 | Bolt | Dev (ab12cd34) | Remote | Ashby | Submitted | [link](b/application.md) |\n',
  );
  const put = (x) =>
    s.putLead({ url: `https://j.co/${Math.random()}`, company: 'New Co', role: 'Dev', ...x }, 'ChatGPT');
  assert.equal(put({ company: 'Acme, Inc', role: 'Engineer' }), null);
  assert.match(s.leads('skipped')[0].why, /Already applied/);
  assert.equal(put({ url: 'https://jobs.co/bolt/ab12cd34', company: '', role: '' }), null);
  const l = put({ url: 'https://j.co/1', note: 'a\nb\u200b'.repeat(400) });
  assert.equal(l.state, 'new');
  assert.ok(l.note.length <= 300 && !/[\n\u200b]/.test(l.note));
  assert.equal(put({ url: 'https://j.co/1?utm_source=z' }), null);
  s.addApplication({ company: 'New Co', role: 'Dev', location: 'L', via: 'V' });
  assert.equal(s.leads('new').length, 0);
  assert.equal(s.leads('applied').length, 1);
  s.addApplication({ company: 'New Co', role: 'Dev 2', location: 'L', via: 'V' });
  assert.equal(put({ role: 'Dev 3' }), null);
  assert.match(s.leads('skipped')[0].why, /limit/);
});
test('the online inbox needs the private link, shares only the job list, and delivers leads once', async () => {
  const { Online } = await import('../src/online.js');
  const { answer } = await import('../src/leadapi.js');
  const { unseal, linkKey } = await import('../src/seal.js');
  const s = space();
  s.setNote(1, 'SECRETNOTE');
  s.putOutreach({ person: 'SECRETPERSON', org: 'Acme' });
  s.config.leadBrief = 'Atlanta jobs';
  const on = new Online(s, path.resolve(import.meta.dirname, '..'));
  on.setup();
  on.save({ url: 'https://b.example.app' });
  const { secret } = on.leads.setup();
  const out = on.build();
  for (const f of fs.readdirSync(out, { recursive: true })) {
    const p = path.join(out, f);
    if (fs.statSync(p).isFile()) {
      const t = fs.readFileSync(p);
      assert.ok(!t.includes(secret) && !t.includes('Acme'), f);
    }
  }
  const share = Buffer.from(
    fs.readFileSync(path.join(out, 'api/_lib/share.js'), 'utf8').split("'")[1],
    'base64',
  );
  let box = [];
  const deps = {
    open: (k) => {
      try {
        return unseal(linkKey(k), 'share', share);
      } catch {
        return null;
      }
    },
    inbox: {
      put: async (leads) => {
        box.push({ name: `leads/${box.length}-a.bin`, at: 5, leads });
      },
      list: async () => box,
      remove: async (n) => {
        box = box.filter((b) => !n.includes(b.name));
      },
    },
  };
  const call = (o) => answer({ method: 'POST', key: secret, ...o }, deps),
    rpc = async (name, args) =>
      (
        await call({
          body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
        })
      ).body.result;
  for (const key of ['x'.repeat(43), '', undefined])
    for (const method of ['GET', 'POST'])
      assert.equal((await call({ key, method, query: { view: 'jobs' }, body: { jobs: [] } })).status, 404);
  assert.ok(!JSON.stringify(deps.open(secret)).includes('SECRET'));
  assert.match((await rpc('get_search_brief')).content[0].text, /Atlanta jobs/);
  assert.match((await rpc('list_applications')).content[0].text, /Acme \| Engineer/);
  assert.match((await call({ method: 'GET', query: { view: 'jobs' } })).body, /Acme/);
  assert.equal((await call({ body: { jsonrpc: '2.0', method: 'notifications/initialized' } })).status, 202);
  const jobs = [
    { url: 'https://j.co/1', company: 'Fresh', role: 'Dev' },
    { url: 'https://j.co/2', company: 'Acme', role: 'Engineer' },
    { url: 'bad', company: 'B', role: 'R' },
  ];
  const r = JSON.parse((await rpc('add_leads', { jobs })).content[0].text);
  assert.deepEqual([r.added.length, r.refused.length], [1, 2]);
  assert.equal(
    (await call({ body: { jobs: [{ url: 'https://j.co/3', company: 'Hook', role: 'Dev' }] } })).body.added
      .length,
    1,
  );
  assert.equal((await call({ body: { jobs: [] } })).status, 400);
  const open = (q) => call({ method: 'GET', query: q });
  assert.match((await open({ url: 'https://j.co/4', company: 'Link', role: 'Dev' })).body, /^ADDED/);
  assert.match(
    (await open({ url: 'https://j.co/5', company: 'Acme', role: 'Engineer' })).body,
    /^NOT ADDED: Already applied/,
  );
  assert.match((await open({ url: 'http://bad' })).body, /^NOT ADDED/);
  const { Leads } = await import('../src/leads.js');
  const l = new Leads(s, {
    site: () => 'https://b.example.app',
    http: async (url, o) => {
      assert.ok(url.includes(secret));
      const x = await answer(
        { method: o.method ?? 'GET', key: secret, query: { inbox: '1' }, body: o.body && JSON.parse(o.body) },
        deps,
      );
      return { ok: x.status === 200, status: x.status, json: async () => JSON.parse(JSON.stringify(x.body)) };
    },
  });
  assert.equal((await l.pull()).added, 3);
  assert.equal(box.length, 0);
  assert.equal((await l.pull()).added, 0);
  const down = new Leads(s, {
    site: () => 'https://b.example.app',
    http: async (u) => {
      throw new Error(u);
    },
  });
  assert.ok(!(await down.pull()).problems.join().includes(secret));
});
test('only links from the connected person become leads', async () => {
  const { Telegram } = await import('../src/telegram.js');
  const s = space();
  const asked = [];
  const t = new Telegram(s, {
    http: async (u, o) => {
      const b = JSON.parse(o.body);
      asked.push(b.offset);
      return {
        json: async () => ({
          ok: true,
          result: b.offset
            ? []
            : [
                { update_id: 4, message: { chat: { id: 7 }, text: 'see https://j.co/9, ok' } },
                { update_id: 5, message: { chat: { id: 8 }, text: 'https://evil.co/1' } },
              ],
        }),
      };
    },
  });
  t.save({ token: 'k', chat: 7 });
  assert.deepEqual(await t.links(), ['https://j.co/9']);
  assert.deepEqual(await t.links(), []);
  assert.deepEqual(asked, [0, 6]);
});
