import {
  app,
  h,
  pl,
  fmt,
  clock,
  dueText,
  time,
  out,
  act,
  change,
  doc,
  byNum,
  openTasks,
  icon,
  mono,
  svg,
  STATIC,
} from '../ui.js';
import { nextMoves, weekProgress } from '../moves.js';
import { city, cityLabel } from '../city.js';
import { skyline } from '../skyline.js';
import { openApp, downloadIcs, placeLink } from '../sheet.js';
import { addInterview, addTask } from '../forms.js';
import { runReport, runTitle } from './schedule.js';
import { welcome } from './welcome.js';

function button(m, small) {
  if (['goal', 'leads', 'setup'].includes(m.kind))
    return m.href ? h('a', { class: `btn ${small}`, href: m.href }, 'Open') : null;
  if (m.kind === 'prepare')
    return h('button', { class: `btn main ${small}`, onclick: () => openApp(m.num, 'Prepare') }, 'Prepare');
  if (m.kind === 'date')
    return h(
      'button',
      { class: `btn setup-only ${small}`, onclick: () => addInterview(m.num) },
      'Add the date',
    );
  return h(
    'button',
    {
      class: `btn setup-only ${small}`,
      onclick:
        m.kind === 'task'
          ? act(`/api/task/${m.task}`, { state: 'done' }, 'Marked done')
          : () => change('/api/move', { key: m.key }, 'Marked done'),
    },
    'Done',
  );
}
const when = (m) =>
  m.date &&
  h(
    'span',
    { class: `due${m.date < app.S.today ? ' late' : ''}` },
    dueText(m.date),
    m.time && `, ${time(m.time)}`,
  );
// Pointing at a move lights up its floor in the city.
const pointer = (m, c) =>
  c && m.num ? { onmouseenter: () => c.show(m.num), onmouseleave: () => c.show(-1) } : {};

const card = (m, c) => {
  const a = m.num && byNum(m.num);
  return h(
    'article',
    { class: `next${['prepare', 'offer'].includes(m.kind) ? ' lit' : ''}`, ...pointer(m, c) },
    h('h3', { class: 'pv' }, m.title),
    m.why && h('p', { class: 'soft small pv' }, m.why),
    h(
      'div',
      { class: 'next-end' },
      when(m) ||
        (a && m.kind !== 'prepare'
          ? h('button', { class: 'link small', onclick: () => openApp(a.num) }, 'See what you sent')
          : h('span')),
      button(m, 'small-btn'),
    ),
  );
};
function row(m, c) {
  const a = m.num && byNum(m.num);
  return h(
    'li',
    pointer(m, c),
    a && mono(a.company),
    h(
      'div',
      { class: 'grow' },
      h('div', { class: 'strong pv' }, m.title),
      m.why && h('div', { class: 'soft small pv' }, m.why),
      h(
        'div',
        { class: 'small links' },
        when(m),
        out(m.url, 'Open link'),
        a && h('button', { class: 'link', onclick: () => openApp(a.num) }, `See ${a.company}`),
      ),
    ),
    h('div', { class: 'acts' }, button(m, 'small-btn')),
  );
}

function goal() {
  const { sent, goal: target } = weekProgress(app.S);
  if (!target) return null;
  const R = 34,
    round = 2 * Math.PI * R,
    part = Math.min(1, sent / target);
  const ring = svg(
    'svg',
    { viewBox: '0 0 76 76', class: 'ring', role: 'img', 'aria-label': `${sent} of ${target} sent` },
    svg('circle', { cx: 38, cy: 38, r: R }),
    svg('circle', {
      cx: 38,
      cy: 38,
      r: R,
      class: `on${part >= 1 ? ' full' : ''}`,
      transform: 'rotate(-90 38 38)',
      'stroke-dasharray': round,
      'stroke-dashoffset': round * (1 - part),
      ...(sent ? {} : { opacity: 0 }),
    }),
    svg('text', { x: 38, y: 45 }, String(sent)),
  );
  return h(
    'section',
    { class: 'box week' },
    ring,
    h(
      'div',
      null,
      h('h2', null, 'This week'),
      h(
        'p',
        { class: 'soft' },
        sent >= target
          ? `You reached your goal of ${target}.`
          : `${target - sent} more to reach your goal of ${target}.`,
      ),
    ),
  );
}

function headline() {
  const S = app.S,
    n = (s) => S.applications.filter((a) => a.stage === s).length;
  const coming = new Set(S.interviews.filter((i) => i.on_date >= S.today).map((i) => i.num)).size;
  const lights = S.applications.filter((a) =>
    ['assessment', 'moving', 'interview', 'offer'].includes(a.stage),
  ).length;
  if (n('offer')) return n('offer') === 1 ? 'You have an offer.' : `You have ${n('offer')} offers.`;
  if (coming) return `${pl(coming, 'interview')} coming up.`;
  if (lights) return `${pl(lights, 'light')} on.`;
  return `${pl(n('submitted'), 'application')} out there.`;
}

const COUNTS = [
  ['go', 'Moving forward', ['assessment', 'moving', 'interview', 'offer']],
  ['open', 'Waiting', ['submitted']],
  ['shut', 'Closed', ['rejected', 'closed', 'duplicate']],
];
let only = null;
function hero(c, moves, line) {
  const S = app.S;
  c.el.setAttribute('role', 'img');
  c.el.setAttribute('aria-label', cityLabel());
  c.filter(only);
  const keys = COUNTS.map(([k, t, stages]) =>
    h(
      'button',
      {
        'aria-pressed': String(only === k),
        onclick: () => {
          only = only === k ? null : k;
          keys.forEach((b, i) => b.setAttribute('aria-pressed', String(COUNTS[i][0] === only)));
          c.filter(only);
        },
      },
      h(
        'b',
        null,
        h('i', { class: `win ${k}` }),
        S.applications.filter((a) => stages.includes(a.stage)).length.toLocaleString(),
      ),
      t,
    ),
  );
  const tool = (name, label, f) =>
    h('button', { class: 'icon-btn', title: label, 'aria-label': label, onclick: f }, icon(name));
  const walk = (by) => () => {
    const at = c.walk(by);
    earlier.disabled = at >= c.weeks - 1;
    later.disabled = at <= 0;
  };
  const earlier = tool('back', 'Walk to an earlier week', walk(1)),
    later = tool('front', 'Walk back to this week', walk(-1));
  earlier.disabled = c.want.back >= c.weeks - 1;
  later.disabled = c.want.back <= 0;
  return h(
    'section',
    { class: 'hero', 'aria-label': 'Your job search' },
    c.el,
    h(
      'div',
      { class: 'hero-text' },
      h('h1', { class: headline().length > 22 ? 'long' : null }, headline()),
      h('p', null, line),
    ),
    h('div', { class: 'keys', role: 'group', 'aria-label': 'Show only' }, keys),
    h(
      'div',
      { class: 'hero-tools', role: 'group', 'aria-label': 'Move around the city' },
      earlier,
      later,
      tool('plus', 'Closer', () => c.zoom(1.25)),
      tool('minus', 'Further away', () => c.zoom(0.8)),
    ),
    moves.length
      ? h(
          'div',
          { class: 'dock' },
          moves.slice(0, 3).map((m) => card(m, c)),
        )
      : h('div', { class: 'dock' }),
  );
}

function coming() {
  const S = app.S;
  const xs = [
    ...S.interviews
      .filter((i) => i.on_date >= S.today && byNum(i.num))
      .map((i) => ({ d: i.on_date, t: i.at_time, i, a: byNum(i.num) })),
    ...openTasks()
      .filter((t) => t.due && t.due >= S.today)
      .map((t) => ({ d: t.due, t: '', text: t.title })),
    ...Object.entries(
      Object.groupBy(
        S.outreach.filter((o) => o.status === 'scheduled' && o.on_date >= S.today),
        (o) => o.on_date,
      ),
    ).map(([d, os]) => ({
      d,
      t: '',
      text: os.length > 1 ? `${os.length} messages go out` : `Message goes out to ${os[0].org}`,
    })),
  ].sort((x, y) => `${x.d}${x.t}`.localeCompare(`${y.d}${y.t}`));
  return h(
    'section',
    { class: 'box' },
    h('h2', null, 'Coming up'),
    xs.length
      ? h(
          'ul',
          { class: 'list' },
          xs
            .slice(0, 7)
            .map((x) =>
              h(
                'li',
                { class: x.i ? 'lit' : null },
                h('div', { class: 'when' }, h('div', null, dueText(x.d)), x.t && h('div', null, time(x.t))),
                x.i
                  ? h(
                      'div',
                      { class: 'grow' },
                      h(
                        'button',
                        { class: 'link plain strong pv', onclick: () => openApp(x.a.num, 'Prepare') },
                        x.a.company,
                      ),
                      h('div', { class: 'small soft pv' }, [x.i.kind, x.i.who && ` with ${x.i.who}`]),
                      h(
                        'div',
                        { class: 'small links' },
                        /^https?:/.test(x.i.place) && placeLink(x.i.place),
                        h(
                          'button',
                          { class: 'link', onclick: () => downloadIcs(x.i, x.a) },
                          'Add to calendar',
                        ),
                      ),
                    )
                  : h('div', { class: 'grow pv' }, x.text),
              ),
            ),
        )
      : h('p', { class: 'soft' }, 'No dates yet. Interviews, due tasks and scheduled messages show up here.'),
  );
}

export function today() {
  const S = app.S;
  if (!S.applications.length) return [welcome()];
  const moves = nextMoves(S),
    sc = S.schedule,
    running = sc?.history.find((x) => x.state === 'running'),
    last = sc?.history.find((x) => x.state !== 'running');
  const sent = S.applications.filter((a) => a.date === S.today).length,
    reply = S.replies.at(-1),
    c = city();
  const line = `${fmt(S.today, { weekday: 'long', month: 'long', day: 'numeric' })}. ${sent ? pl(sent, 'application') : 'Nothing'} sent today.${S.publishedAt ? ` Copied from your computer ${clock(S.publishedAt)}.` : ''}`;
  const rest = moves.slice(c ? 3 : 0, c ? 10 : 7);

  return [
    c ? hero(c, moves, line) : skyline(headline(), line),
    S.demo &&
      h(
        'p',
        { class: 'soft small', style: 'margin:-8px 0 26px' },
        `This is a demo with invented companies. Click anything: ${STATIC ? 'changes stay on this page until you reload' : 'it is all thrown away when you stop it'}.`,
      ),
    running &&
      h(
        'div',
        { class: 'banner' },
        h(
          'span',
          null,
          `${running.name} run is going since ${clock(running.started)}. Up to ${running.target} applications.`,
        ),
        h('a', { href: '#/schedule' }, 'See the run'),
      ),
    S.progress.length
      ? h(
          'div',
          { class: 'banner' },
          h(
            'span',
            null,
            'Being filled in now: ',
            h(
              'span',
              { class: 'pv' },
              S.progress.map((p) => `${p.company} (${p.step}, ${p.agent})`).join('; '),
            ),
          ),
        )
      : null,
    h(
      'div',
      { class: 'two' },
      h(
        'div',
        null,
        h(
          'section',
          null,
          h(
            'div',
            { class: 'row-h' },
            h('h2', null, c && moves.length > 3 ? 'After that' : 'Next moves'),
            h('button', { class: 'btn small-btn setup-only', onclick: addTask }, icon('plus'), 'Add a task'),
          ),
          h(
            'div',
            { class: 'sheetlist' },
            rest.length
              ? h(
                  'ul',
                  { class: 'list' },
                  rest.map((m) => row(m, c)),
                )
              : h(
                  'p',
                  { class: 'soft', style: 'padding:14px 0' },
                  moves.length ? 'That is everything for now.' : 'Nothing is waiting for you.',
                ),
          ),
          h('p', { class: 'more-link small' }, h('a', { href: '#/needs' }, 'See everything that needs you')),
        ),
        last &&
          h(
            'section',
            { class: 'box' },
            h('h2', null, 'Latest run'),
            h('p', null, runTitle(last)),
            last.summary &&
              h(
                'p',
                { class: 'small soft' },
                `${pl(last.summary.rejected.length, 'rejection')}, ${last.summary.progress.length} moved forward.`,
              ),
            h('details', null, h('summary', null, 'Read the report'), runReport(last)),
          ),
        reply &&
          h(
            'section',
            { class: 'box' },
            h('h2', null, `Last reply check, ${fmt(reply.date)}`),
            h('div', { class: 'small pv' }, doc(reply.text)),
          ),
      ),
      h(
        'div',
        null,
        goal(),
        coming(),
        S.events.length
          ? h(
              'section',
              { class: 'box' },
              h('h2', null, 'Latest changes'),
              h(
                'ul',
                { class: 'list tight' },
                S.events
                  .filter((e) => e.actor !== 'import')
                  .slice(0, 5)
                  .map((e) =>
                    h(
                      'li',
                      null,
                      h(
                        'div',
                        { class: 'grow small' },
                        h('span', { class: 'pv' }, e.text),
                        h('div', { class: 'soft' }, `${clock(e.at)}, ${e.actor}`),
                      ),
                    ),
                  ),
              ),
            )
          : null,
      ),
    ),
  ];
}
