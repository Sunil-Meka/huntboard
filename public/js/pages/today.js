import { app, h, pl, fmt, clock, dueText, time, out, act, change, doc, byNum, openTasks } from '../ui.js';
import { nextMoves, weekProgress } from '../moves.js';
import { skyline } from '../skyline.js';
import { openApp, downloadIcs, placeLink } from '../sheet.js';
import { addInterview, addTask } from '../forms.js';
import { runReport, runTitle } from './schedule.js';
import { welcome } from './welcome.js';

function move(m) {
  const a = m.num && byNum(m.num);
  const main =
    m.kind === 'task'
      ? h(
          'button',
          { class: 'btn', onclick: act(`/api/task/${m.task}`, { state: 'done' }, 'Marked done') },
          'Done',
        )
      : m.kind === 'prepare'
        ? h('button', { class: 'btn main', onclick: () => openApp(m.num, 'Prepare') }, 'Prepare')
        : m.kind === 'date'
          ? h('button', { class: 'btn', onclick: () => addInterview(m.num) }, 'Add the date')
          : h(
              'button',
              { class: 'btn', onclick: () => change('/api/move', { key: m.key }, 'Marked done') },
              'Done',
            );
  return h(
    'li',
    { class: m.kind === 'prepare' ? 'lit' : null },
    h(
      'div',
      { class: 'grow' },
      h('div', { class: 'strong pv' }, m.title),
      m.why && h('div', { class: 'soft small pv' }, m.why),
      h(
        'div',
        { class: 'small links' },
        m.date &&
          h(
            'span',
            { class: `due${m.date < app.S.today ? ' late' : ''}` },
            dueText(m.date),
            m.time && `, ${time(m.time)}`,
          ),
        out(m.url, 'Open link'),
        m.href && h('a', { href: m.href }, m.link),
        a &&
          m.kind !== 'prepare' &&
          h('button', { class: 'link', onclick: () => openApp(a.num) }, `See ${a.company}`),
      ),
    ),
    h('div', { class: 'acts setup-only' }, ['goal', 'leads'].includes(m.kind) ? null : main),
  );
}

function goal() {
  const { sent, goal: target } = weekProgress(app.S);
  if (!target) return null;
  const n = Math.min(target, 40);
  return h(
    'section',
    { class: 'week' },
    h('h2', null, 'This week'),
    h(
      'div',
      { class: 'week-row', role: 'img', 'aria-label': `${sent} of ${target} sent` },
      Array.from({ length: n }, (_, i) =>
        h('i', { class: i < Math.round((Math.min(sent, target) / target) * n) ? 'on' : '' }),
      ),
    ),
    h(
      'p',
      { class: 'small soft' },
      sent >= target
        ? `${sent} sent. You reached your goal of ${target}.`
        : `${sent} of ${target} sent since Monday.`,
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

export function today() {
  const S = app.S;
  if (!S.applications.length) return [welcome()];
  const moves = nextMoves(S),
    sc = S.schedule,
    running = sc?.history.find((x) => x.state === 'running'),
    last = sc?.history.find((x) => x.state !== 'running');
  const waiting = S.applications.filter((a) => a.stage === 'submitted').length,
    sent = S.applications.filter((a) => a.date === S.today).length;
  const ahead = [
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
  const reply = S.replies.at(-1);

  return [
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
    skyline(
      headline(),
      `${fmt(S.today, { weekday: 'long', month: 'long', day: 'numeric' })}. ${pl(waiting, 'application')} waiting for an answer, ${sent || 'none'} sent today.${S.publishedAt ? ` Copied from your computer ${clock(S.publishedAt)}.` : ''}`,
    ),
    h(
      'div',
      { class: 'two' },
      h(
        'section',
        null,
        h(
          'div',
          { class: 'row-h' },
          h('h2', null, 'Next moves'),
          h('button', { class: 'btn setup-only', onclick: addTask }, 'Add a task'),
        ),
        moves.length
          ? h('ul', { class: 'list' }, moves.slice(0, 7).map(move))
          : h('p', { class: 'soft' }, 'Nothing is waiting for you.'),
        moves.length > 7 &&
          h('p', { class: 'more-link' }, h('a', { href: '#/needs' }, 'See everything that needs you')),
      ),
      h(
        'div',
        null,
        goal(),
        h(
          'section',
          null,
          h('h2', null, 'Coming up'),
          ahead.length
            ? h(
                'ul',
                { class: 'list' },
                ahead
                  .slice(0, 7)
                  .map((x) =>
                    h(
                      'li',
                      { class: x.i ? 'lit' : null },
                      h(
                        'div',
                        { class: 'when' },
                        dueText(x.d),
                        x.t && h('div', { class: 'small' }, time(x.t)),
                      ),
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
            : h(
                'p',
                { class: 'soft' },
                'No dates yet. Interviews, due tasks and scheduled messages show up here.',
              ),
        ),
        last &&
          h(
            'section',
            null,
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
            null,
            h('h2', null, `Last reply check, ${fmt(reply.date)}`),
            h('div', { class: 'small pv' }, doc(reply.text)),
          ),
        S.events.length
          ? h(
              'section',
              null,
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
