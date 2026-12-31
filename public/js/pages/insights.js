import { app, h, head, empty, pl, fmt, diff, look, quiet, GO } from '../ui.js';
import { weekStart } from '../moves.js';

const pct = (n, of) => (of ? Math.round((n / of) * 100) : 0);

function funnel(A) {
  const ever = new Map();
  for (const { num, stage } of app.S.reached ?? []) ever.set(num, (ever.get(num) ?? new Set()).add(stage));
  const got = (a, ...stages) => stages.includes(a.stage) || stages.some((s) => ever.get(a.num)?.has(s));
  const met = new Set(app.S.interviews.map((i) => i.num));
  const steps = [
    ['Sent', A.length],
    ['Answered', A.filter((a) => a.stage !== 'submitted' && a.stage !== 'closed').length],
    ['Moved forward', A.filter((a) => got(a, ...GO) || met.has(a.num)).length],
    ['Interview', A.filter((a) => got(a, 'interview', 'offer') || met.has(a.num)).length],
    ['Offer', A.filter((a) => got(a, 'offer')).length],
  ];
  return h(
    'section',
    null,
    h('h2', null, 'How far they get'),
    h(
      'ol',
      { class: 'funnel' },
      steps.map(([t, n], i) =>
        h(
          'li',
          { class: i > 1 ? 'go' : '' },
          h('span', { class: 'funnel-n' }, n.toLocaleString()),
          h('span', null, t),
          h(
            'div',
            { class: 'funnel-bar' },
            h('i', { style: `width:${Math.max(n ? 1.2 : 0, (n / Math.max(1, A.length)) * 100)}%` }),
          ),
          h(
            'span',
            { class: 'small soft' },
            !i ? '' : n && !pct(n, A.length) ? 'under 1% of sent' : `${pct(n, A.length)}% of sent`,
          ),
        ),
      ),
    ),
  );
}
function weeks(A) {
  const by = Object.groupBy(A, (a) => weekStart(a.date)),
    list = [],
    d = new Date(`${weekStart(app.S.today)}T12:00`),
    goal = app.S.config.weeklyGoal;
  for (let i = 0; i < 10; i++) {
    const k = d.toLocaleDateString('en-CA');
    list.unshift({ k, xs: by[k] ?? [] });
    d.setDate(d.getDate() - 7);
  }
  while (list.length > 4 && !list[0].xs.length) list.shift();
  const top = Math.max(goal ?? 0, ...list.map((w) => w.xs.length), 1);
  return h(
    'section',
    null,
    h('h2', null, 'Week by week'),
    h(
      'div',
      { class: 'weeks' },
      goal &&
        h(
          'div',
          { class: 'goal-line', style: `bottom:calc(24px + ${(goal / top) * 150}px)` },
          h('span', null, `Goal ${goal}`),
        ),
      list.map((w) =>
        h(
          'div',
          { class: 'wk-col' },
          h('span', { class: 'small' }, w.xs.length || ''),
          h('i', { style: `height:${(w.xs.length / top) * 150}px` }),
          h('time', null, fmt(w.k)),
        ),
      ),
    ),
  );
}

export function insights() {
  const S = app.S,
    A = S.applications.filter((a) => a.stage !== 'duplicate'),
    old = A.filter((a) => diff(S.today, a.date) >= 7);
  if (A.length < 5)
    return [
      head('Insights'),
      empty(
        'Too early to say anything useful',
        `This page needs at least 5 applications to show a pattern. You have ${A.length}.`,
      ),
    ];
  const place = { home: S.config.homeLabel, remote: 'Remote', relocate: 'Needs a move' },
    wk = A.filter((a) => diff(S.today, a.date) < 7),
    target = S.config.midLevelTarget;
  const days = A.filter((a) => a.stage === 'rejected' && a.decided_on)
    .map((a) => diff(a.decided_on, a.date))
    .filter((x) => x >= 0)
    .sort((a, b) => a - b);
  const moved = A.filter((a) => GO.includes(a.stage)).length,
    silent = A.filter(quiet).length,
    wrote = S.outreach.filter((o) => ['sent', 'replied'].includes(o.status)),
    answered = wrote.filter((o) => o.status === 'replied').length;
  const group = (title, f) => {
    const g = Object.entries(Object.groupBy(old, f))
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 10),
      max = Math.max(1, ...g.map(([, x]) => x.length));
    if (g.length < 2) return null;
    return h(
      'section',
      null,
      h('h3', null, title),
      h(
        'div',
        { class: 'bars' },
        g.map(([k, xs]) => {
          const c = { go: 0, open: 0, shut: 0 };
          for (const a of xs) c[look(a.stage)]++;
          return h(
            'div',
            { class: 'bar', title: `${k}: ${c.go} moving forward, ${c.open} waiting, ${c.shut} closed` },
            h('span', null, k),
            h(
              'div',
              { class: 'track' },
              ['go', 'open', 'shut'].map((s) =>
                c[s] ? h('i', { class: s, style: `width:${(c[s] / max) * 100}%` }) : null,
              ),
            ),
            h('span', { class: 'small' }, `${c.go} of ${xs.length} moved forward`),
          );
        }),
      ),
    );
  };
  const facts = [
    days.length >= 3 && `Half of the rejections came within ${pl(days[Math.floor(days.length / 2)], 'day')}.`,
    silent &&
      `${pl(silent, 'application')} had no answer for ${S.config.quietAfterDays} days or more. Most of those will stay quiet, so do not wait for them.`,
    wrote.length >= 3
      ? `${answered} of ${wrote.length} people you wrote to answered. Compare that with ${pct(moved, A.length)}% of forms that moved forward.`
      : `You wrote to ${pl(wrote.length, 'person', 'people')} directly and sent ${A.length} forms. Writing to someone is worth trying for the jobs you want most.`,
    target &&
      wk.length &&
      `${pct(wk.filter((a) => a.level === 'Mid-level').length, wk.length)}% of the last 7 days went to mid-level jobs. Your target is about ${Math.round(target * 100)}%.`,
  ].filter(Boolean);
  return [
    head(
      `${moved} of ${pl(A.length, 'application')} ${moved === 1 ? 'is' : 'are'} moving forward`,
      moved < 10
        ? 'That is too few to say for sure which kind of application works best. Read the bars below as hints.'
        : 'Compare where you move forward with where you do not.',
    ),
    h('div', { class: 'two even' }, funnel(A), weeks(A)),
    h(
      'section',
      null,
      h('h2', null, 'What stands out'),
      h(
        'ul',
        { class: 'list' },
        facts.map((x) => h('li', null, x)),
      ),
    ),
    old.length >= 5 &&
      h(
        'section',
        null,
        h('h2', null, 'Where it works'),
        h(
          'p',
          { class: 'soft' },
          `Counts the ${old.length} applications that are at least a week old, so new ones do not hide the pattern.`,
        ),
        h(
          'div',
          { class: 'legend flat' },
          [
            ['go', 'Moving forward'],
            ['open', 'Waiting'],
            ['shut', 'Closed'],
          ].map(([k, t]) => h('span', null, h('i', { class: `win ${k}` }), t)),
        ),
      ),
    h(
      'div',
      { class: 'two even' },
      group('By place', (a) => place[a.place]),
      group('By level', (a) => a.level),
      group('By where it was sent', (a) => a.source),
      group('By type', (a) => (a.track === 'contract' ? 'Contract' : 'Full-time')),
    ),
  ];
}
