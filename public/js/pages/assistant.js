// Talk to the board. The model works through the same tools as any other assistant, and every change waits for a click.
import { app, h, head, api, doc, icon, byNum, toast } from '../ui.js';

const LOOK = {
  get_overview: () => 'Looked at the whole board',
  check_company: (x) => `Checked what you sent to ${x.company}`,
  find_applications: (x) => (x.query ? `Searched for "${x.query}"` : 'Searched your applications'),
  get_application: (x) => `Read application ${name(x.num)}`,
  list_leads: () => 'Looked at your saved jobs',
  get_profile: () => 'Read your profile',
  read_posting: () => 'Read the job posting',
};
const ASK = {
  add_application: ['Add this application?', 'Add it'],
  update_status: ['Change this status?', 'Change it'],
  add_interview: ['Put this interview on the board?', 'Add it'],
  save_prep: ['Save this preparation?', 'Save it'],
  add_task: ['Add this task?', 'Add it'],
  close_task: ['Close this task?', 'Close it'],
  save_job: ['Save this job for later?', 'Save it'],
  close_lead: ['Mark this saved job?', 'Mark it'],
  save_outreach: ['Write this person down?', 'Save it'],
  read_posting: ['Open this link?', 'Open it'],
};
const WORD = {
  num: 'Application',
  on_date: 'Date',
  at_time: 'Time',
  url: 'Link',
  job_description: 'Job description',
  org: 'Company',
  stage: 'Status',
  state: 'Mark as',
  due: 'Due',
  id: 'Item',
  text: 'Text',
};
const STARTS = [
  ['What should I do next?', 'Looks at dates, tasks and replies.'],
  ['Prepare me for my next interview', 'Uses your own answers and the job text.'],
  ['Does this job fit me? ', 'Paste a link after the question.'],
  ['Which kind of job answers me most?', 'Compares what moved forward.'],
];
const name = (n) => (byNum(n) ? `${byNum(n).company}: ${byNum(n).role}` : `#${n}`);

let id = crypto.randomUUID(),
  busy = null, // stops the answer that is being written
  about = null,
  box = null;
const talk = h('div', { class: 'talk', role: 'log', 'aria-label': 'Conversation' });
const down = () => {
  talk.scrollTop = talk.scrollHeight;
};
const put = (e) => {
  const near = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 140;
  talk.append(e);
  if (near) down();
  return e;
};

function question(m, answer) {
  const [title, yes] = ASK[m.tool] ?? ['Do this?', 'Yes'];
  const show = (k, v) => (k === 'num' ? name(v) : k === 'stage' ? String(v) : String(v));
  const card = h(
    'div',
    { class: 'wants' },
    h('h3', null, title),
    h(
      'dl',
      { class: 'facts' },
      Object.entries(m.input).map(([k, v]) => [
        h('dt', null, WORD[k] ?? k[0].toUpperCase() + k.slice(1).replace(/_/g, ' ')),
        h('dd', { class: 'pv' }, show(k, v)),
      ]),
    ),
  );
  const settle = (ok) => {
    card.classList.add('settled');
    acts.replaceWith(
      h('p', { class: 'soft small', style: 'margin-top:10px' }, ok ? 'You said yes.' : 'You said no.'),
    );
    answer(ok);
  };
  const acts = h(
    'div',
    { class: 'acts' },
    h('button', { class: 'btn main small-btn', onclick: () => settle(true) }, yes),
    h('button', { class: 'btn small-btn', onclick: () => settle(false) }, 'No'),
  );
  card.append(acts);
  return card;
}

async function ask(words) {
  if (busy) return;
  const stop = new AbortController();
  busy = stop;
  put(h('div', { class: 'me pv' }, words));
  paint();
  let part = null,
    text = '',
    steps = null,
    drawn = 0;
  const wait = put(h('div', { class: 'did' }, h('div', null, h('span', { class: 'busy' }), 'Thinking')));
  const last = () => talk.append(wait);
  const draw = () => {
    drawn = 0;
    const near = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 140;
    part?.replaceChildren(doc(text));
    if (near) down();
  };
  const on = {
    words: (m) => {
      steps = null;
      if (!part) {
        text = '';
        part = put(h('div', { class: 'it pv' }));
      }
      text += m.text;
      drawn ||= requestAnimationFrame(draw);
      last();
    },
    look: (m) => {
      part = null;
      steps ??= put(h('div', { class: 'did' }));
      steps.append(
        h('div', { 'data-id': m.id, class: 'pv' }, icon('check'), LOOK[m.tool]?.(m.input) ?? m.tool),
      );
      last();
    },
    ask: (m) => {
      part = steps = null;
      put(
        question(m, (yes) => api('/api/ai/answer', { id, call: m.id, yes }).catch((e) => toast(e.message))),
      );
      wait.hidden = true;
    },
    done: (m) => {
      wait.hidden = false;
      if (m.error) put(h('p', { class: 'bad small' }, m.error));
      last();
    },
    note: (m) => put(h('p', { class: 'soft small' }, m.text)),
    error: (m) => put(h('p', { class: 'bad' }, m.text)),
    end: (m) => {
      if (m.note) put(h('p', { class: 'soft' }, m.note));
      if (m.used) put(h('p', { class: 'soft small' }, `${m.used.toLocaleString()} tokens used`));
    },
  };
  try {
    const r = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, words, about }),
      signal: stop.signal,
    });
    if (!r.ok) throw new Error((await r.json()).error);
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (buf + value).split('\n');
      buf = lines.pop();
      for (const l of lines) {
        const m = JSON.parse(l);
        on[m.type]?.(m);
      }
    }
  } catch (e) {
    put(
      h(
        'p',
        { class: e.name === 'AbortError' ? 'soft' : 'bad' },
        e.name === 'AbortError' ? 'Stopped.' : e.message,
      ),
    );
    for (const a of talk.querySelectorAll('.wants:not(.settled) .acts')) a.remove();
  }
  if (drawn) draw();
  wait.remove();
  about = null;
  busy = null;
  paint();
}

// What a talk looks like, for the demo, which has no model behind it.
function example() {
  talk.replaceChildren(
    h(
      'div',
      { class: 'me' },
      'I just had my phone screen with Cedar Transit. They want a second round Tuesday at 2. What now?',
    ),
    h(
      'div',
      { class: 'did' },
      h('div', null, icon('check'), 'Looked at the whole board'),
      h('div', null, icon('check'), 'Read application Cedar Transit: Backend Engineer'),
    ),
    h(
      'div',
      { class: 'it' },
      doc(
        'Good news. Put the second round on the board first, so you get the reminder to prepare.\n\nThen send Dana Whitfield two lines today to say thank you. Mention one thing you talked about, so it does not read like a template.',
      ),
    ),
    question(
      {
        tool: 'add_interview',
        input: {
          num: app.S.applications.find((a) => a.company === 'Cedar Transit')?.num ?? 1,
          on_date: 'Next Tuesday',
          at_time: '14:00',
          kind: 'Second round',
        },
      },
      () => toast('This is only an example. On your own board, it would be saved now.'),
    ),
  );
}

function paint() {
  if (!box) return;
  const S = app.S,
    ai = S.ai,
    ready = !!ai?.provider,
    fresh = !talk.childElementCount;
  if (S.demo && fresh) example();
  if (!S.demo && !ready && fresh) {
    box.replaceChildren(
      head(
        'Assistant',
        'Ask about your search, get ready for interviews, and let it keep the board up to date. It asks before it changes anything.',
      ),
      h(
        'div',
        { class: 'panel', style: 'align-self:start' },
        h('h2', null, 'Connect a model to start'),
        h(
          'p',
          { class: 'soft measure' },
          'Use your own key from Claude or OpenAI, or a free model that runs on your computer. The key stays in your job search folder.',
        ),
        h('p', null, h('a', { class: 'btn main', href: '#/setup' }, icon('key'), 'Connect a model')),
      ),
    );
    return;
  }
  const t = h('textarea', {
    name: 'words',
    rows: 1,
    'aria-label': 'Your message',
    placeholder: S.demo
      ? 'The demo has no model behind it'
      : about
        ? `Ask about ${byNum(about)?.company ?? 'this application'}`
        : 'Ask anything about your job search',
    disabled: !!S.demo,
    onkeydown: (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        e.target.form.requestSubmit();
      }
    },
  });
  const form = h(
    'form',
    {
      class: 'say',
      onsubmit: (e) => {
        e.preventDefault();
        const words = t.value.trim();
        if (words && !busy) ask(words);
      },
    },
    t,
    busy
      ? h(
          'button',
          { class: 'btn', type: 'button', 'aria-label': 'Stop', onclick: () => busy?.abort() },
          icon('close'),
        )
      : h('button', { class: 'btn main', 'aria-label': 'Send', disabled: !!S.demo }, icon('up')),
  );
  const talking = talk.childElementCount > 0;
  box.replaceChildren(
    h(
      'div',
      { class: 'chat-head' },
      h(
        'h1',
        { style: talking ? 'font-size:22px' : null },
        talking
          ? 'Assistant'
          : about
            ? `About ${byNum(about)?.company ?? 'this one'}`
            : 'What do you want to know?',
      ),
      h(
        'div',
        { class: 'acts' },
        S.demo
          ? h('span', { class: 'soft small' }, 'An example conversation')
          : h('a', { class: 'btn small-btn', href: '#/setup' }, ai.model),
        talking &&
          !S.demo &&
          h(
            'button',
            {
              class: 'btn small-btn',
              onclick: () => {
                busy?.abort();
                id = crypto.randomUUID();
                talk.replaceChildren();
                setTimeout(paint);
              },
            },
            'New chat',
          ),
      ),
    ),
    talking
      ? talk
      : h(
          'div',
          null,
          h(
            'div',
            { class: 'starts' },
            (about
              ? [
                  ['Prepare me for an interview here', 'Uses your answers and the job text.'],
                  ['Write a short follow-up message', 'Two or three lines you can send.'],
                  ['Did I fit this job?', 'An honest look at the posting and your profile.'],
                  ['What did I tell them?', 'Pay, start date and other answers.'],
                ]
              : STARTS
            ).map(([q, why]) =>
              h(
                'button',
                {
                  onclick: () => {
                    if (!q.endsWith(' ')) return ask(q);
                    t.value = q;
                    t.focus();
                  },
                },
                h('div', { class: 'strong' }, q.trim()),
                h('span', null, why),
              ),
            ),
          ),
        ),
    h(
      'div',
      null,
      form,
      h(
        'p',
        { class: 'say-note' },
        S.demo
          ? 'On your own board, you connect a model with your own key.'
          : `What it reads goes to ${ai.provider === 'local' ? ai.base : ai.name}. It can be wrong, so check what matters.`,
      ),
    ),
  );
  if (!S.demo && !matchMedia('(hover: none)').matches) t.focus({ preventScroll: true });
}

export function assistant(q) {
  const n = Number(q.get('about'));
  if (n && byNum(n) && n !== about && !busy) {
    about = n;
    id = crypto.randomUUID();
    talk.replaceChildren();
    history.replaceState(null, '', '#/assistant'); // so coming back does not start over
  }
  box ??= h('div', { class: 'chat' });
  const y = talk.scrollTop;
  paint();
  requestAnimationFrame(() => {
    talk.scrollTop = y || (app.S.demo ? 0 : talk.scrollHeight);
  });
  return [box];
}
