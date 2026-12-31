import {
  app,
  h,
  head,
  select,
  stage,
  lamp,
  fmt,
  diff,
  quiet,
  human,
  change,
  toast,
  go,
  pl,
  STAGE,
  GO,
  SHUT,
  icon,
  mono,
  subnav,
} from '../ui.js';
import { openApp } from '../sheet.js';
import { addApplication, addInterview, importSheet } from '../forms.js';

const placeNames = () => ({ home: app.S.config.homeLabel, remote: 'Remote', relocate: 'Needs a move' });
const openRow = (a) => (e) => {
  if (!e.target.closest('button,a')) openApp(a.num);
};

function table(shown, f, set) {
  const VALUE = {
    sent: (a) => `${a.date}${String(a.num).padStart(6, '0')}`,
    company: (a) => a.company.toLowerCase(),
    place: (a) => a.location.toLowerCase(),
    status: (a) => Object.keys(STAGE).indexOf(a.stage),
  };
  const [key, down] = (f.sort || 'sent-').match(/([a-z]+)(-?)/).slice(1),
    v = VALUE[key] ?? VALUE.sent;
  shown.sort((a, b) => (v(a) < v(b) ? -1 : v(a) > v(b) ? 1 : b.num - a.num) * (down ? -1 : 1));
  const th = (k, t, c) =>
    h(
      'th',
      { class: c, 'aria-sort': key === k ? (down ? 'descending' : 'ascending') : null },
      h(
        'button',
        { onclick: () => set('sort', f.sort === k ? `${k}-` : k) },
        t,
        key === k && h('span', { 'aria-hidden': 'true' }, down ? ' ↓' : ' ↑'),
      ),
    );
  const limit = Number(f.more || 200);
  return [
    h(
      'div',
      { class: 'scroll' },
      h(
        'table',
        null,
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            th('company', 'Company and job'),
            th('place', 'Place', 'hide-s'),
            h('th', { class: 'hide-s' }, 'Sent through'),
            th('sent', 'Sent'),
            th('status', 'Status'),
          ),
        ),
        h(
          'tbody',
          null,
          shown
            .slice(0, limit)
            .map((a) =>
              h(
                'tr',
                { class: 'tap', onclick: openRow(a) },
                h(
                  'td',
                  null,
                  h(
                    'div',
                    { class: 'who' },
                    mono(a.company),
                    h(
                      'div',
                      null,
                      h(
                        'button',
                        { class: 'link plain strong pv', onclick: () => openApp(a.num) },
                        a.company,
                      ),
                      h('div', { class: 'small soft' }, a.role),
                    ),
                  ),
                ),
                h('td', { class: 'hide-s small' }, a.location),
                h('td', { class: 'hide-s small' }, a.source),
                h('td', { class: 'nowrap' }, fmt(a.date)),
                h(
                  'td',
                  null,
                  stage(a.stage, quiet(a) ? `Quiet for ${diff(app.S.today, a.date)} days` : null),
                  a.stage !== 'submitted'
                    ? h('div', { class: 'soft small' }, a.decided_on ? fmt(a.decided_on) : human(a.status))
                    : null,
                ),
              ),
            ),
          shown.length
            ? null
            : h(
                'tr',
                null,
                h(
                  'td',
                  { colSpan: 5, class: 'soft' },
                  'No application matches. Clear a filter or try a shorter word.',
                ),
              ),
        ),
      ),
    ),
    shown.length > limit &&
      h(
        'p',
        { class: 'more-link' },
        h(
          'button',
          { class: 'btn', onclick: () => set('more', String(limit + 300)) },
          `Show more (${shown.length - limit} left)`,
        ),
      ),
  ];
}

// Drag a card, or use its menu, to change the status.
const LANES = [
  ['submitted', 'Waiting', ['submitted']],
  ['moving', 'Moving forward', ['assessment', 'moving']],
  ['interview', 'Interview', ['interview']],
  ['offer', 'Offer', ['offer']],
  ['rejected', 'Closed', SHUT],
];
async function moveTo(a, to) {
  const name = LANES.find(([k]) => k === to)?.[1] ?? STAGE[to];
  if (
    (await change(`/api/application/${a.num}`, { stage: to }, `${a.company}: ${name}`)) &&
    to === 'interview' &&
    !app.S.interviews.some((i) => i.num === a.num)
  )
    addInterview(a.num);
}
function lanes(shown) {
  return h(
    'div',
    { class: 'lanes' },
    LANES.map(([to, title, stages]) => {
      const xs = shown.filter((a) => stages.includes(a.stage)).sort((a, b) => b.num - a.num);
      const lane = h(
        'section',
        { class: 'lane', 'aria-label': title },
        h('h2', null, lamp(to), title, h('span', { class: 'soft' }, String(xs.length))),
        xs.slice(0, 40).map((a) =>
          h(
            'article',
            {
              class: 'card',
              draggable: true,
              onclick: (e) => {
                if (!e.target.closest('select')) openApp(a.num);
              },
              ondragstart: (e) => {
                e.dataTransfer.setData('text/plain', String(a.num));
                e.dataTransfer.effectAllowed = 'move';
              },
            },
            h(
              'div',
              { class: 'who' },
              mono(a.company),
              h(
                'div',
                { class: 'grow' },
                h(
                  'button',
                  {
                    class: 'link plain strong pv',
                    onclick: (e) => {
                      e.stopPropagation();
                      openApp(a.num);
                    },
                  },
                  a.company,
                ),
                h('div', { class: 'small soft' }, a.role),
              ),
            ),
            h(
              'div',
              { class: 'card-end small soft' },
              h('span', null, quiet(a) ? `Quiet ${diff(app.S.today, a.date)} days` : fmt(a.date)),
              select(
                Object.entries(STAGE).filter(([k]) => k !== 'duplicate' || a.stage === k),
                a.stage,
                {
                  class: 'setup-only',
                  'aria-label': `Status of ${a.company}`,
                  onchange: (e) => moveTo(a, e.target.value),
                },
              ),
            ),
          ),
        ),
        xs.length > 40 &&
          h('p', { class: 'small soft' }, `${xs.length - 40} more. Use the list or a filter to see them.`),
        !xs.length && h('p', { class: 'small soft drop' }, 'Drag a card here.'),
      );
      lane.addEventListener('dragover', (e) => {
        e.preventDefault();
        lane.classList.add('over');
      });
      lane.addEventListener('dragleave', (e) => {
        if (!lane.contains(e.relatedTarget)) lane.classList.remove('over');
      });
      lane.addEventListener('drop', (e) => {
        e.preventDefault();
        lane.classList.remove('over');
        const a = app.S.applications.find((x) => x.num === Number(e.dataTransfer.getData('text/plain')));
        if (a && !stages.includes(a.stage)) moveTo(a, to);
      });
      return lane;
    }),
  );
}

function download(rows) {
  const cell = (v) => {
    let t = String(v ?? '');
    if (/^[=+@-]/.test(t)) t = `'${t}`;
    return `"${t.replace(/"/g, '""')}"`;
  }; // a leading = would run as a formula
  const keys = ['num', 'date', 'company', 'role', 'location', 'source', 'status'];
  const a = h('a', {
    href: URL.createObjectURL(
      new Blob([[keys.join(','), ...rows.map((r) => keys.map((k) => cell(r[k])).join(','))].join('\n')], {
        type: 'text/csv',
      }),
    ),
    download: `applications-${app.S.today}.csv`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`${pl(rows.length, 'application')} downloaded`);
}

// Companies and contracts are other ways to look at the same applications.
export const appNav = (now) =>
  subnav(
    'Applications',
    [
      ['applications', 'All applications'],
      ['companies', 'By company'],
      ...(app.S.applications.some((a) => a.track === 'contract') ? [['contracts', 'Contracts']] : []),
    ],
    now,
  );

export function applications(q) {
  const S = app.S,
    f = Object.fromEntries(q),
    body = h('div'),
    count = h('span', { class: 'count', role: 'status' });
  const view = f.view ?? localStorage.getItem('view') ?? 'list';
  let shown = [];
  const set = (k, v) => {
    if (v) {
      q.set(k, v);
      f[k] = v;
    } else {
      q.delete(k);
      delete f[k];
    }
    history.replaceState(null, '', `#/applications?${q}`);
    draw();
  };
  function draw() {
    const words = (f.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    shown = S.applications.filter(
      (a) =>
        words.every((w) =>
          `#${a.num} ${a.company} ${a.role} ${a.location} ${a.via} ${a.status} ${a.note ?? ''}`
            .toLowerCase()
            .includes(w),
        ) &&
        (!f.stage ||
          (f.stage === 'quiet' ? quiet(a) : f.stage === 'go' ? GO.includes(a.stage) : a.stage === f.stage)) &&
        ['place', 'source', 'track', 'level'].every((k) => !f[k] || a[k] === f[k]),
    );
    count.textContent = `${shown.length.toLocaleString()} of ${S.applications.length.toLocaleString()}`;
    body.replaceChildren(...[view === 'board' ? lanes(shown) : table(shown, f, set)].flat().filter(Boolean));
  }
  const filter = (k, label, all, opts) =>
    select([['', all], ...opts], f[k] ?? '', {
      'aria-label': label,
      class: f[k] ? 'set' : '',
      onchange: (e) => {
        e.target.classList.toggle('set', !!e.target.value);
        set(k, e.target.value);
      },
    });
  const has = (k) => new Set(S.applications.map((a) => a[k])).size > 1;
  const show = (v) => () => {
    localStorage.setItem('view', v);
    q.set('view', v);
    go(`/applications?${q}`);
  };
  draw();
  return [
    head(
      'Applications',
      'Open one to see exactly what you sent.',
      h('button', { class: 'btn setup-only', onclick: importSheet }, 'Import'),
      h(
        'button',
        { class: 'btn setup-only', onclick: () => addApplication() },
        icon('link'),
        'Paste a job link',
      ),
    ),
    appNav('applications'),
    h(
      'div',
      { class: 'filters' },
      h(
        'div',
        { class: 'finder' },
        icon('search'),
        h('input', {
          type: 'search',
          id: 'find',
          'aria-label': 'Search',
          placeholder: 'Search company, job, place or note',
          value: f.q ?? '',
          oninput: (e) => set('q', e.target.value),
        }),
      ),
      filter('stage', 'Status', 'Any status', [
        ['go', 'Any progress'],
        ['quiet', `Quiet ${S.config.quietAfterDays}+ days`],
        ...Object.entries(STAGE),
      ]),
      filter('place', 'Place', 'Any place', Object.entries(placeNames())),
      has('track') &&
        filter('track', 'Type', 'Any type', [
          ['fulltime', 'Full-time'],
          ['contract', 'Contract'],
        ]),
      has('level') &&
        filter('level', 'Level', 'Any level', [
          ['Mid-level', 'Mid-level'],
          ['Senior', 'Senior'],
        ]),
      has('source') &&
        filter(
          'source',
          'Sent through',
          'Sent anywhere',
          [...new Set(S.applications.map((a) => a.source))].sort().map((x) => [x, x]),
        ),
    ),
    h(
      'div',
      { class: 'row-h' },
      h(
        'div',
        { class: 'switch', role: 'group', 'aria-label': 'View' },
        [
          ['list', 'List'],
          ['board', 'Board'],
        ].map(([v, t]) => h('button', { 'aria-pressed': String(v === view), onclick: show(v) }, t)),
      ),
      count,
      h('button', { class: 'link small', onclick: () => download(shown) }, 'Download as CSV'),
    ),
    body,
  ];
}
