import { app, api, h, head, act, clock, doc, dueText, fmt, out, pl, toast, LOCKED } from '../ui.js';
import { openApp } from '../sheet.js';
import { setNav } from './profile.js';

const appLink = (a) => h('button', { class: 'link pv', onclick: () => openApp(a.num) }, a.company);
let draft = null; // edits that are not saved yet
export const discard = () => {
  draft = null;
};

export function runReport(r) {
  const s = r.summary,
    line = (a) =>
      h(
        'li',
        null,
        h(
          'div',
          null,
          appLink(a),
          `: ${a.role}`,
          a.location && h('div', { class: 'soft small' }, a.location),
        ),
      );
  const part = (t, xs, f, none) =>
    h(
      'div',
      null,
      h('h3', null, `${t}: ${xs.length}`),
      xs.length ? h('ul', { class: 'list' }, xs.map(f)) : none && h('p', { class: 'soft small' }, none),
    );
  if (!s) return r.report ? h('div', { class: 'pv' }, doc(r.report)) : null;
  return h(
    'div',
    { class: 'report' },
    h(
      'p',
      null,
      `So far: ${pl(s.totals.sent, 'application')}, ${s.totals.waiting} waiting, ${s.totals.rejected} rejected, ${s.totals.progress} moving forward, ${pl(s.totals.interviews, 'interview')}.`,
    ),
    part(
      'Moved forward in this run',
      s.progress,
      (a) => h('li', null, h('div', null, appLink(a), `: ${a.status}`)),
      'No interviews or other progress this time.',
    ),
    part('Needs you', s.tasks, (t) =>
      h(
        'li',
        null,
        h('div', { class: 'pv' }, t.title),
        t.due && h('span', { class: 'due nowrap' }, dueText(t.due)),
      ),
    ),
    part(
      'Follow-ups due',
      s.followUps,
      (o) =>
        h(
          'li',
          null,
          h('div', { class: 'pv' }, `${o.person}, ${o.org}`),
          h('span', { class: 'soft nowrap' }, `Sent ${fmt(o.on_date)}`),
        ),
      'Nobody to follow up with yet.',
    ),
    part('New rejections', s.rejected, line),
    part('Sent', s.sent, line),
    r.report &&
      h(
        'details',
        null,
        h('summary', null, "The assistant's own notes"),
        h('div', { class: 'pv' }, doc(r.report)),
      ),
  );
}
export const runTitle = (r) =>
  `${r.name} run, ${clock(r.started)}: ${RUN[r.state].toLowerCase()}, ${r.submitted} sent${r.target ? ` of up to ${r.target}` : ''}`;
const DAYS = [
  ['Mo', 1, 'Monday'],
  ['Tu', 2, 'Tuesday'],
  ['We', 3, 'Wednesday'],
  ['Th', 4, 'Thursday'],
  ['Fr', 5, 'Friday'],
  ['Sa', 6, 'Saturday'],
  ['Su', 0, 'Sunday'],
];
const RUN = {
  running: 'Going now',
  done: 'Finished',
  failed: 'Failed',
  stopped: 'Stopped',
  missed: 'Missed',
  skipped: 'Skipped',
};
export function schedule() {
  if (app.S.demo || !app.S.schedule)
    return [
      head(
        'Scheduled runs',
        'Runs are turned off in the demo. On your own board, you choose the times and how many applications each run may send.',
      ),
      setNav('schedule'),
    ];
  const s = app.S.schedule,
    d = (draft ??= structuredClone({
      enabled: s.enabled,
      assistant: s.assistant,
      unattended: s.unattended,
      browser: s.browser,
      maxHours: s.maxHours,
      dailyLimit: s.dailyLimit,
      runs: s.runs,
    })),
    run = s.history.find((x) => x.state === 'running');
  const redraw = () => app.render(),
    num = (v) => (v === '' ? NaN : Number(v)),
    box = (k, t) =>
      h(
        'label',
        { class: 'check' },
        h('input', {
          type: 'checkbox',
          checked: d[k],
          onchange: (e) => {
            d[k] = e.target.checked;
            redraw();
          },
        }),
        h('span', null, t),
      );
  const save = async (msg = 'Schedule saved') => {
    try {
      await api('/api/schedule', d);
      draft = null;
      toast(msg);
      await app.load(true);
    } catch (e) {
      toast(e.message);
    }
  };
  const total = d.runs.filter((r) => r.on && r.mode !== 'replies').reduce((n, r) => n + (r.target || 0), 0),
    dirty =
      JSON.stringify(d) !==
      JSON.stringify({
        enabled: s.enabled,
        assistant: s.assistant,
        unattended: s.unattended,
        browser: s.browser,
        maxHours: s.maxHours,
        dailyLimit: s.dailyLimit,
        runs: s.runs,
      });
  const m = h(
      'select',
      { 'aria-label': 'What to run' },
      Object.entries(s.modes).map(([v, t]) => h('option', { value: v }, t)),
    ),
    n = h('input', {
      type: 'number',
      min: 1,
      max: 50,
      value: 5,
      'aria-label': 'Most applications to send',
      style: 'width:80px',
    });
  return [
    head(
      s.enabled
        ? s.next
          ? `Next run: ${s.next.name}, ${clock(s.next.at)}`
          : 'The schedule is on, but no run is active'
        : 'The schedule is off',
      s.enabled
        ? `${s.appliedToday} of ${s.dailyLimit} applications sent today.`
        : LOCKED
          ? 'Turn it on, or change the times, on your computer.'
          : 'Set the times and targets below, then turn it on. Each run starts your assistant on this computer and sends real applications.',
      false,
    ),
    LOCKED ? null : setNav('schedule'),
    run &&
      h(
        'div',
        { class: 'banner' },
        `${run.name} is going since ${clock(run.started)}, up to ${run.target} applications.`,
        h('button', { class: 'btn', onclick: act('/api/schedule/stop', {}, 'Stopping the run') }, 'Stop run'),
      ),
    LOCKED &&
      h(
        'section',
        null,
        h('h2', null, 'Runs'),
        h(
          'ul',
          { class: 'list' },
          s.runs.map((r) =>
            h(
              'li',
              null,
              h(
                'div',
                null,
                h(
                  'div',
                  { class: 'strong' },
                  `${r.name}, ${new Date(`2000-01-01T${r.time}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`,
                ),
                h(
                  'div',
                  { class: 'small' },
                  `${s.modes[r.mode]}${r.mode === 'replies' ? '' : `, up to ${r.target} applications`}`,
                ),
                h(
                  'div',
                  { class: 'soft small' },
                  r.days.length === 7
                    ? 'Every day'
                    : DAYS.filter(([, v]) => r.days.includes(v))
                        .map(([, , d]) => d)
                        .join(', '),
                ),
              ),
              h('span', { class: 'soft' }, s.enabled && r.on ? 'On' : 'Off'),
            ),
          ),
        ),
        h(
          'p',
          { class: 'soft small', style: 'margin-top:10px' },
          `Copied from your computer ${clock(app.S.publishedAt)}. To change the times, use the board on your computer.`,
        ),
      ),
    h(
      'section',
      { class: 'panel setup-only' },
      h(
        'div',
        { class: 'row-h' },
        h('h2', null, 'Runs'),
        h(
          'button',
          {
            class: `btn${s.enabled ? '' : ' main'}`,
            onclick: () => {
              d.enabled = !s.enabled;
              save(d.enabled ? 'Schedule turned on' : 'Schedule turned off');
            },
          },
          s.enabled ? 'Turn schedule off' : 'Turn schedule on',
        ),
      ),
      d.runs.map((r, i) =>
        h(
          'div',
          { class: `run${r.on ? '' : ' off'}` },
          h(
            'label',
            { title: 'Use this run' },
            h('input', {
              type: 'checkbox',
              checked: r.on,
              'aria-label': `Use the ${r.name} run`,
              onchange: (e) => {
                r.on = e.target.checked;
                redraw();
              },
            }),
          ),
          h(
            'label',
            null,
            'Name',
            h('input', {
              type: 'text',
              value: r.name,
              onchange: (e) => {
                r.name = e.target.value;
                redraw();
              },
            }),
          ),
          h(
            'label',
            null,
            'Time',
            h('input', {
              type: 'time',
              value: r.time,
              onchange: (e) => {
                r.time = e.target.value;
                redraw();
              },
            }),
          ),
          h(
            'label',
            null,
            'Target',
            h('input', {
              type: 'number',
              min: 1,
              max: 50,
              value: r.target,
              disabled: r.mode === 'replies',
              onchange: (e) => {
                r.target = num(e.target.value);
                redraw();
              },
            }),
          ),
          h(
            'label',
            null,
            'What it does',
            h(
              'select',
              {
                onchange: (e) => {
                  r.mode = e.target.value;
                  redraw();
                },
              },
              Object.entries(s.modes).map(([v, t]) => h('option', { value: v, selected: v === r.mode }, t)),
            ),
          ),
          h(
            'fieldset',
            { class: 'wk' },
            h('legend', null, 'Days'),
            DAYS.map(([t, v, full]) =>
              h(
                'button',
                {
                  type: 'button',
                  'aria-label': full,
                  'aria-pressed': String(r.days.includes(v)),
                  onclick: () => {
                    r.days = r.days.includes(v) ? r.days.filter((x) => x !== v) : [...r.days, v];
                    redraw();
                  },
                },
                t,
              ),
            ),
          ),
          h(
            'button',
            {
              class: 'x',
              'aria-label': `Remove ${r.name}`,
              onclick: () => {
                d.runs.splice(i, 1);
                redraw();
              },
            },
            '×',
          ),
        ),
      ),
      h(
        'p',
        { style: 'margin:14px 0' },
        h(
          'button',
          {
            class: 'btn',
            onclick: () => {
              d.runs.push({
                id: `run${Date.now()}`,
                name: 'New run',
                time: '10:00',
                days: [1, 2, 3, 4, 5],
                target: 5,
                mode: 'full',
                on: true,
              });
              redraw();
            },
          },
          'Add a run',
        ),
      ),
      h(
        'div',
        { class: 'set' },
        h(
          'label',
          null,
          'Assistant',
          h(
            'select',
            {
              onchange: (e) => {
                d.assistant = e.target.value;
                redraw();
              },
            },
            [
              ['claude', 'Claude Code'],
              ['codex', 'Codex (ChatGPT)'],
            ].map(([v, t]) =>
              h(
                'option',
                { value: v, selected: v === d.assistant },
                `${t}${s.installed[v] ? '' : ', not installed'}`,
              ),
            ),
          ),
        ),
        h(
          'label',
          null,
          'Daily limit',
          h('input', {
            type: 'number',
            min: 1,
            max: 100,
            value: d.dailyLimit,
            onchange: (e) => {
              d.dailyLimit = num(e.target.value);
              redraw();
            },
          }),
        ),
        h(
          'label',
          null,
          'Stop a run after (hours)',
          h('input', {
            type: 'number',
            min: 1,
            max: 12,
            value: d.maxHours,
            onchange: (e) => {
              d.maxHours = num(e.target.value);
              redraw();
            },
          }),
        ),
      ),
      h(
        'div',
        { style: 'display:grid;gap:10px;margin-bottom:18px' },
        d.assistant === 'claude' &&
          box(
            'browser',
            'Let it use Chrome. Needed to fill in forms. Chrome must be open with the Claude extension signed in.',
          ),
        box(
          'unattended',
          'Let it work without asking for permission. A scheduled run usually needs this, because nobody is there to approve steps. It can then use any file or command on this computer, so turn it on only for instructions you trust.',
        ),
      ),
      total > d.dailyLimit
        ? h(
            'p',
            { class: 'due', style: 'margin-bottom:12px' },
            `The runs add up to ${total}, more than the daily limit of ${d.dailyLimit}. Later runs will send fewer.`,
          )
        : h(
            'p',
            { class: 'soft', style: 'margin-bottom:12px' },
            `Up to ${total} applications on a day when every run happens. A target is the most it may send: it stops early when good jobs run out.`,
          ),
      h(
        'div',
        { class: 'acts' },
        h('button', { class: 'btn main', disabled: !dirty, onclick: () => save() }, 'Save schedule'),
        dirty &&
          h(
            'button',
            {
              class: 'btn',
              onclick: () => {
                draft = null;
                redraw();
              },
            },
            'Discard changes',
          ),
      ),
    ),
    h(
      'section',
      { class: 'setup-only' },
      h('h2', null, 'Try it'),
      h(
        'div',
        { class: 'set' },
        h(
          'button',
          {
            class: 'btn',
            onclick: async (e) => {
              const b = e.currentTarget;
              b.disabled = true;
              b.textContent = 'Checking…';
              try {
                await api('/api/schedule/check', {});
                toast('It works: your assistant answered.');
              } catch (x) {
                toast(x.message);
              }
              b.disabled = false;
              b.textContent = 'Check that it can start';
            },
          },
          'Check that it can start',
        ),
        h('label', null, 'Run now', m),
        h('label', null, 'Send at most', n),
        h(
          'button',
          {
            class: 'btn',
            disabled: !!run,
            onclick: () =>
              act('/api/schedule/start', { mode: m.value, target: Number(n.value) }, 'Run started')(),
          },
          'Start this run',
        ),
      ),
    ),
    phone(),
    h(
      'section',
      null,
      h('h2', null, 'Past runs'),
      s.history.length
        ? h(
            'ul',
            { class: 'list' },
            s.history.map((r) =>
              h(
                'li',
                null,
                h(
                  'div',
                  { class: 'grow' },
                  h(
                    'div',
                    null,
                    h('strong', null, `${r.name}: ${RUN[r.state]}`),
                    h('span', { class: 'soft' }, ` ${clock(r.started)}`),
                  ),
                  h(
                    'div',
                    { class: 'small' },
                    `${s.modes[r.mode]}. ${r.submitted} sent${r.target ? ` of ${r.target}` : ''}.`,
                  ),
                  r.report &&
                    h('details', { class: 'small' }, h('summary', null, 'Read the report'), runReport(r)),
                ),
              ),
            ),
          )
        : h('p', { class: 'empty' }, 'No runs yet. Each one will leave its report here.'),
    ),
  ];
}

function phone() {
  const t = app.S.telegram;
  if (!t) return null;
  const go = (path, body, msg) => async () => {
      try {
        await api(path, body());
        toast(msg);
        document.activeElement?.blur();
        await app.load(true);
      } catch (e) {
        toast(e.message);
      }
    },
    key = h('input', { type: 'password', autocomplete: 'off', placeholder: '123456789:AAE…' });
  return h(
    'section',
    { class: 'setup-only' },
    h('h2', null, 'Reports on your phone'),
    t.connected
      ? h(
          'div',
          null,
          h('p', null, `Every run sends its report to you on Telegram, through @${t.bot}.`),
          t.error && h('p', { class: 'bad' }, `The last message did not arrive. ${t.error}`),
          h(
            'p',
            { style: 'margin-top:10px' },
            h(
              'button',
              { class: 'btn', onclick: go('/api/telegram/finish', () => ({}), 'Test message sent') },
              'Send a test message',
            ),
            ' ',
            h(
              'button',
              { class: 'btn', onclick: go('/api/telegram/off', () => ({}), 'Phone reports turned off') },
              'Turn off',
            ),
          ),
        )
      : t.waiting
        ? h(
            'div',
            null,
            h('p', null, 'Open this link on your phone and tap Start: ', out(t.link, t.link)),
            h(
              'p',
              { style: 'margin-top:10px' },
              h(
                'button',
                {
                  class: 'btn main',
                  onclick: go('/api/telegram/finish', () => ({}), 'Connected. Check your phone.'),
                },
                'I tapped Start',
              ),
              ' ',
              h(
                'button',
                { class: 'btn', onclick: go('/api/telegram/off', () => ({}), 'Cleared') },
                'Start over',
              ),
            ),
          )
        : h(
            'div',
            null,
            h(
              'p',
              null,
              'In Telegram, open ',
              out('https://t.me/BotFather', '@BotFather'),
              ', send /newbot and pick a name. It gives you a key. Paste it here.',
            ),
            h(
              'div',
              { class: 'set' },
              h('label', { style: 'flex:0 1 380px' }, 'Bot key', key),
              h(
                'button',
                {
                  class: 'btn main',
                  onclick: go('/api/telegram', () => ({ token: key.value }), 'Key accepted'),
                },
                'Connect',
              ),
            ),
          ),
  );
}
