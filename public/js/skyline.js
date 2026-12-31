// The skyline: every day is a building, every application is a window. When a company answers, the light goes on.
import { app, h, look, STAGE, fmt, day, diff, pl, $ } from './ui.js';
import { openApp } from './sheet.js';
import { realDate } from './rules.js';

const ROWS = 12; // the tallest a building gets before it grows wider
let lit = false; // the lights come on once per visit, not on every refresh

const shift = (iso, n) => {
  const d = day(iso);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
};

function buildings() {
  const byDay = new Map();
  // A date typed wrongly by hand in the file must not stretch the city back a thousand years.
  for (const a of [...app.S.applications].reverse())
    if (realDate(a.date)) byDay.set(a.date, [...(byDay.get(a.date) ?? []), a]);
  const first = [...byDay.keys()].sort()[0] ?? app.S.today;
  // At least three weeks of ground, so a new search does not look like a mistake.
  let d = [first, shift(app.S.today, -20)].sort()[0];
  const list = [],
    long = diff(app.S.today, d) > 45;
  let gap = 0;
  for (; d <= app.S.today; d = shift(d, 1)) {
    const apps = byDay.get(d) ?? [];
    gap = apps.length ? 0 : gap + 1;
    if (!long || gap <= 3 || d === app.S.today) list.push({ d, apps }); // in a long search, a break is drawn shorter
  }
  return list;
}

// The two dates that need words are the first of a month and today. The rest are numbers.
const label = (b, i, all) =>
  i === 0 || b.d.slice(0, 7) !== all[i - 1].d.slice(0, 7) ? fmt(b.d) : String(day(b.d).getDate());

export function skyline(title, text) {
  const S = app.S,
    all = buildings(),
    tip = $('#tip');
  const cols = all.reduce((n, b) => n + Math.max(1, Math.ceil(b.apps.length / ROWS)), 0);
  // Windows are as large as the space allows. On a small screen the city scrolls, starting at today.
  const room = innerWidth > 860 ? Math.min(1240, innerWidth - 316) - 64 : 0;
  const size = Math.max(
    9,
    Math.min(17, Math.floor((room - all.length * 6) / (cols * 1.32 + all.length * 0.52))),
  );
  let order = 0;

  const city = h(
    'div',
    {
      class: 'city',
      style: `--w:${size}px`,
      tabindex: 0,
      role: 'group',
      'aria-label': `Skyline of ${pl(S.applications.length, 'application')}, one building for each day`,
    },
    all.map((b, i) => {
      const wide = Math.max(1, Math.ceil(b.apps.length / ROWS));
      const tall = Math.ceil(b.apps.length / wide);
      return h(
        'div',
        { class: `day${b.d === S.today ? ' now' : ''}` },
        b.apps.length
          ? h(
              'div',
              {
                class: `tower${b.apps.some((a) => a.stage === 'offer') ? ' beacon' : ''}`,
                style: `grid-template-rows:repeat(${tall},var(--w))`,
              },
              // Filled from the ground up, so the oldest application of the day is at street level.
              b.apps.map((a, n) =>
                h('button', {
                  class: `win ${look(a.stage)}`,
                  tabindex: -1,
                  'data-num': a.num,
                  'aria-label': `${a.company}, ${a.role}, ${STAGE[a.stage]}`,
                  style: `grid-row:${tall - Math.floor(n / wide)};grid-column:${(n % wide) + 1}${look(a.stage) === 'go' ? `;--i:${order++}` : ''}`,
                }),
              ),
            )
          : h('div', { class: 'lot' }),
        h('time', { datetime: b.d }, label(b, i, all)),
      );
    }),
  );

  const show = (e) => {
    const a = e.target.dataset?.num && S.applications.find((x) => x.num === Number(e.target.dataset.num));
    if (!a) {
      tip.hidden = true;
      return;
    }
    tip.replaceChildren(
      h('div', { class: 'strong pv' }, a.company),
      h('div', null, a.role),
      h('div', null, `${STAGE[a.stage]}, sent ${fmt(a.date)}`),
    );
    tip.hidden = false;
    tip.style.left = `${Math.min(e.clientX + 14, innerWidth - 290)}px`;
    tip.style.top = `${Math.min(e.clientY + 16, innerHeight - 90)}px`;
  };
  city.addEventListener('mousemove', show);
  city.addEventListener('mouseleave', () => {
    tip.hidden = true;
  });
  city.addEventListener('click', (e) => {
    const n = e.target.dataset?.num;
    if (n) openApp(Number(n));
  });

  let only = null;
  const count = (k) => S.applications.filter((a) => look(a.stage) === k).length;
  const keys = [
    ['go', 'Moving forward'],
    ['open', 'Waiting'],
    ['shut', 'Closed'],
  ].map(([k, t]) =>
    h(
      'button',
      {
        'aria-pressed': 'false',
        onclick: (e) => {
          only = only === k ? null : k;
          for (const b of keys) b.setAttribute('aria-pressed', String(b === e.currentTarget && !!only));
          city.dataset.only = only ?? '';
        },
      },
      h('i', { class: `win ${k}` }),
      `${t} ${count(k).toLocaleString()}`,
    ),
  );

  const box = h(
    'section',
    { class: `sky${lit ? '' : ' dusk'}`, 'aria-label': 'Your job search' },
    h('div', { class: 'sky-text' }, h('h1', null, title), text && h('p', null, text)),
    city,
    S.applications.length ? h('div', { class: 'legend' }, keys) : null,
  );
  lit ||= S.applications.length > 0;
  requestAnimationFrame(() => {
    city.scrollLeft = city.scrollWidth;
  });
  return box;
}
