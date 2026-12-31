import { app, h, svg, head, empty, icon, pl, fmt, diff, look, quiet, toast, GO, SHUT } from '../ui.js';
import { weekStart } from '../moves.js';

const pct = (n, of) => (of ? Math.round((n / of) * 100) : 0);

// Where every application went, counted once each.
export function paths(S) {
  const A = S.applications.filter((a) => a.stage !== 'duplicate'),
    ever = new Map();
  for (const { num, stage } of S.reached ?? []) ever.set(num, (ever.get(num) ?? new Set()).add(stage));
  const got = (a, ...st) => st.includes(a.stage) || st.some((x) => ever.get(a.num)?.has(x));
  const met = new Set(S.interviews.map((i) => i.num)),
    over = (a) => SHUT.includes(a.stage),
    n = (xs, f) => xs.filter(f).length;
  const talked = A.filter((a) => got(a, 'interview', 'offer') || met.has(a.num)),
    inTalk = new Set(talked),
    moved = A.filter((a) => inTalk.has(a) || got(a, ...GO)),
    inMoved = new Set(moved),
    rest = A.filter((a) => !inMoved.has(a)),
    early = moved.filter((a) => !inTalk.has(a)),
    offer = talked.filter((a) => got(a, 'offer')),
    noOffer = talked.filter((a) => !offer.includes(a));
  return {
    sent: A.length,
    moved: moved.length,
    talked: talked.length,
    offer: offer.length,
    waiting: n(rest, (a) => !over(a)),
    closed: n(rest, over),
    earlyOpen: n(early, (a) => !over(a)),
    earlyClosed: n(early, over),
    talking: n(noOffer, (a) => !over(a)),
    talkClosed: n(noOffer, over),
  };
}
const color = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
function flow(p) {
  const [open, gold, shut, ink, soft] = ['--open', '--go', '--shut', '--ink', '--soft'].map(color),
    W = 1160,
    H = 420,
    k = 215 / p.sent,
    thick = (n) => (n ? Math.max(5, n * k) : 0),
    defs = svg('defs'),
    out = svg(
      'svg',
      {
        viewBox: `0 0 ${W} ${H}`,
        class: 'flow',
        role: 'img',
        'font-family': "'Mona Sans', system-ui, sans-serif",
      },
      defs,
    );
  out.setAttribute(
    'aria-label',
    `${p.sent} sent. ${p.moved} moved forward, ${p.waiting} waiting, ${p.closed} closed. ${p.talked} interviews, ${p.offer} offers.`,
  );
  let id = 0;
  const band = (x0, y0, h0, x1, y1, h1, from, to, words) => {
    if (!h0 || !h1) return;
    const g = `flow${id++}`,
      m = (x0 + x1) / 2;
    defs.append(
      svg(
        'linearGradient',
        { id: g, x1: 0, x2: 1 },
        svg('stop', { offset: 0, 'stop-color': from, 'stop-opacity': 0.75 }),
        svg('stop', { offset: 1, 'stop-color': to, 'stop-opacity': 0.4 }),
      ),
    );
    out.append(
      svg(
        'path',
        {
          d: `M${x0} ${y0}C${m} ${y0} ${m} ${y1} ${x1} ${y1}V${y1 + h1}C${m} ${y1 + h1} ${m} ${y0 + h0} ${x0} ${y0 + h0}Z`,
          fill: `url(#${g})`,
        },
        svg('title', {}, words),
      ),
    );
  };
  const node = (x, y, n, c, t, right = true) => {
    if (!n) return;
    const hh = thick(n);
    out.append(
      svg('rect', { x: x - 3, y, width: 6, height: hh, rx: 3, fill: c }),
      svg(
        'text',
        {
          x: right ? x + 16 : x - 16,
          y: y + hh / 2 + 1,
          fill: ink,
          class: 'n1',
          'font-size': 23,
          'font-weight': 640,
          'text-anchor': right ? 'start' : 'end',
        },
        n.toLocaleString(),
      ),
      svg(
        'text',
        {
          x: right ? x + 16 : x - 16,
          y: y + hh / 2 + 20,
          fill: soft,
          class: 't2',
          'font-size': 14,
          'text-anchor': right ? 'start' : 'end',
        },
        t,
      ),
    );
  };
  const X = [96, 400, 690, 1010];
  // Ends are stacked from the top: the good news first, then what is still open, then what is over.
  const parts = (x0, y0, list, from) => {
    let y = y0;
    for (const [n, x1, y1, to, words] of list) {
      const t = thick(n);
      band(x0 + 3, y, t, x1 - 3, y1, t, from, to, words);
      y += t;
    }
  };
  const total = thick(p.moved) + thick(p.waiting) + thick(p.closed),
    left = 165 + (215 - total) / 2;
  const yMoved = 66,
    yWait = 178,
    yClosed = Math.max(yWait + thick(p.waiting) + 22, 330),
    yTalk = 42,
    lift = (n, y) => y - thick(n) / 2;
  parts(
    X[0],
    left,
    [
      [p.moved, X[1], yMoved, gold, `${p.moved} moved forward`],
      [p.waiting, X[3], yWait, open, `${p.waiting} are waiting`],
      [p.closed, X[3], yClosed, shut, `${p.closed} closed without an answer that helped`],
    ],
    open,
  );
  parts(
    X[1],
    yMoved,
    [
      [p.talked, X[2], yTalk, gold, `${p.talked} got an interview`],
      [p.earlyOpen, X[3], lift(p.earlyOpen, 122), gold, `${p.earlyOpen} are moving forward now`],
      [p.earlyClosed, X[3], yWait - 14, shut, `${p.earlyClosed} moved forward, then closed`],
    ],
    gold,
  );
  parts(
    X[2],
    yTalk,
    [
      [p.offer, X[3], lift(p.offer, 24), gold, `${p.offer} became an offer`],
      [p.talking, X[3], lift(p.talking, 74), gold, `${p.talking} are still talking`],
      [p.talkClosed, X[3], yWait - 28, shut, `${p.talkClosed} closed after an interview`],
    ],
    gold,
  );
  out.append(svg('rect', { x: X[0] - 3, y: left, width: 6, height: total, rx: 3, fill: open }));
  out.append(
    svg(
      'text',
      {
        x: X[0] - 16,
        y: left + total / 2,
        class: 'n1',
        fill: ink,
        'font-size': 23,
        'font-weight': 640,
        'text-anchor': 'end',
      },
      p.sent.toLocaleString(),
    ),
    svg(
      'text',
      {
        x: X[0] - 16,
        y: left + total / 2 + 20,
        class: 't2',
        fill: soft,
        'font-size': 14,
        'text-anchor': 'end',
      },
      'Sent',
    ),
  );
  const above = (x, y, n, t, hh) =>
    n &&
    out.append(
      svg('rect', { x: x - 3, y, width: 6, height: hh, rx: 3, fill: gold }),
      svg(
        'text',
        {
          x,
          y: y - 30,
          class: 'n1',
          fill: ink,
          'font-size': 23,
          'font-weight': 640,
          'text-anchor': 'middle',
        },
        String(n),
      ),
      svg('text', { x, y: y - 11, class: 't2', fill: soft, 'font-size': 14, 'text-anchor': 'middle' }, t),
    );
  above(
    X[1],
    yMoved,
    p.moved,
    'Moved forward',
    Math.max(thick(p.moved), thick(p.talked) + thick(p.earlyOpen) + thick(p.earlyClosed)),
  );
  above(
    X[2],
    yTalk,
    p.talked,
    p.talked === 1 ? 'Interview' : 'Interviews',
    Math.max(thick(p.talked), thick(p.offer) + thick(p.talking) + thick(p.talkClosed)),
  );
  node(X[3], lift(p.offer, 24), p.offer, gold, p.offer === 1 ? 'Offer' : 'Offers');
  node(X[3], lift(p.talking, 74), p.talking, gold, 'Still talking');
  node(X[3], lift(p.earlyOpen, 122), p.earlyOpen, gold, 'Moving forward');
  node(X[3], yWait, p.waiting, open, 'Waiting');
  node(X[3], yClosed, p.closed, shut, 'Closed');
  return out;
}
// Saves the picture as a PNG. It holds only numbers, no company names.
async function savePicture(p) {
  const drawing = flow(p);
  drawing.setAttribute('width', 2320);
  drawing.setAttribute('height', 840);
  drawing.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(drawing))}`;
  await img.decode();
  const c = h('canvas', { width: 2480, height: 1180 }),
    g = c.getContext('2d');
  g.fillStyle = color('--ground');
  g.fillRect(0, 0, 2480, 1180);
  g.fillStyle = color('--ink');
  g.font = "640 64px 'Mona Sans', sans-serif";
  g.fillText('My job search', 100, 140);
  g.fillStyle = color('--soft');
  g.font = "400 30px 'Mona Sans', sans-serif";
  g.fillText('Made with Huntboard', 2480 - 100 - g.measureText('Made with Huntboard').width, 136);
  g.drawImage(img, 80, 230);
  const a = h('a', { href: c.toDataURL('image/png'), download: `my-job-search-${app.S.today}.png` });
  a.click();
  toast('Picture saved. It shows numbers only, no company names.');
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
    { class: 'box' },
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
      { class: 'box' },
      h('h2', null, title),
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
            h('span', { class: 'soft' }, `${c.go} of ${xs.length} moved forward`),
            h(
              'div',
              { class: 'track' },
              ['go', 'open', 'shut'].map((s) =>
                c[s] ? h('i', { class: s, style: `width:${(c[s] / max) * 100}%` }) : null,
              ),
            ),
          );
        }),
      ),
    );
  };
  const facts = [
    days.length >= 3 && [
      pl(days[Math.floor(days.length / 2)], 'day'),
      'Half of the rejections came within this time.',
    ],
    silent && [
      silent.toLocaleString(),
      `had no answer for ${S.config.quietAfterDays} days or more. Most of those will stay quiet, so do not wait for them.`,
    ],
    wrote.length >= 3
      ? [
          `${answered} of ${wrote.length}`,
          `people you wrote to answered. Compare that with ${pct(moved, A.length)}% of forms that moved forward.`,
        ]
      : [
          pl(wrote.length, 'person', 'people'),
          `heard from you directly, next to ${A.length} forms. Writing to someone is worth trying for the jobs you want most.`,
        ],
    target &&
      wk.length && [
        `${pct(wk.filter((a) => a.level === 'Mid-level').length, wk.length)}%`,
        `of the last 7 days went to mid-level jobs. Your target is about ${Math.round(target * 100)}%.`,
      ],
  ].filter(Boolean);
  const p = paths(S);
  return [
    head(
      `${moved} of ${pl(A.length, 'application')} ${moved === 1 ? 'is' : 'are'} moving forward`,
      moved < 10
        ? 'That is too few to say for sure which kind of application works best. Read this page as hints.'
        : 'Compare where you move forward with where you do not.',
      h('button', { class: 'btn', onclick: () => savePicture(p) }, icon('share'), 'Save as a picture'),
    ),
    h('section', { class: 'box flow-wrap', style: 'padding:30px 24px 22px' }, flow(p)),
    h(
      'div',
      { class: 'two even', style: 'margin-bottom:14px' },
      weeks(A),
      h(
        'section',
        { class: 'facts-col' },
        facts.map(([n, t]) => h('div', { class: 'fact' }, h('b', null, n), h('p', null, t))),
      ),
    ),
    old.length >= 5 &&
      h(
        'div',
        { style: 'margin-bottom:14px' },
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
