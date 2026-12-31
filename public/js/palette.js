// "Who is calling?" Press / or Ctrl+K anywhere, type a few letters, and see what you sent them.
import { app, h, $, STAGE, stage, fmt, go, icon, mono, LOCKED } from './ui.js';
import { openApp } from './sheet.js';
import { addApplication, addInterview, saveJob, addTask, importSheet } from './forms.js';

const score = (a, words) => {
  const company = a.company.toLowerCase(),
    all = `#${a.num} ${company} ${a.role} ${a.location} ${a.note ?? ''}`.toLowerCase();
  if (!words.every((w) => all.includes(w))) return -1;
  return (
    (company.startsWith(words[0]) ? 100 : company.includes(words[0]) ? 50 : 0) +
    (['interview', 'offer', 'moving', 'assessment'].includes(a.stage) ? 20 : 0) +
    a.num / 1e5
  );
};

export function openPalette(pages) {
  const d = $('#palette'),
    list = h('ul', { id: 'palette-list', role: 'listbox', 'aria-label': 'Results' });
  let items = [],
    at = 0;
  const actions = [
    ...(LOCKED
      ? []
      : [
          ['Add an application', () => addApplication()],
          ['Add an interview', () => addInterview()],
          ['Save a job for later', saveJob],
          ['Add a task', addTask],
          ['Import a spreadsheet', importSheet],
        ]),
    ...pages.map(([k, t]) => [`Go to ${t}`, () => go(`/${k}`)]),
  ];
  const run = (n) => {
    if (!items[n]) return;
    d.close();
    items[n].run();
  };
  const mark = () => {
    [...list.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === at)));
    list.children[at]?.scrollIntoView({ block: 'nearest' });
    q.setAttribute('aria-activedescendant', items.length ? `pick-${at}` : '');
  };
  const draw = () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    const apps = words.length
      ? app.S.applications
          .map((a) => [score(a, words), a])
          .filter(([s]) => s >= 0)
          .sort((a, b) => b[0] - a[0])
          .slice(0, 8)
          .map(([, a]) => a)
      : [];
    const acts = actions
      .filter(([t]) => words.every((w) => t.toLowerCase().includes(w)))
      .slice(0, words.length ? 5 : 6);
    items = [
      ...apps.map((a) => ({
        run: () => openApp(a.num),
        el: [
          mono(a.company),
          h(
            'div',
            { class: 'grow' },
            h('div', { class: 'strong pv' }, a.company),
            h('div', { class: 'small soft' }, `${a.role}, sent ${fmt(a.date)}`),
          ),
          stage(a.stage, STAGE[a.stage]),
        ],
      })),
      ...acts.map(([t, f]) => ({ run: f, el: h('div', null, t) })),
    ];
    at = 0;
    list.replaceChildren(
      ...items.map((x, n) =>
        h(
          'li',
          {
            id: `pick-${n}`,
            role: 'option',
            onclick: () => run(n),
            onmousemove: () => {
              if (at !== n) {
                at = n;
                mark();
              }
            },
          },
          x.el,
        ),
      ),
    );
    if (!items.length)
      list.append(
        h(
          'li',
          { class: 'none' },
          `You have not applied to "${q.value}". If they called you, they found you themselves.`,
        ),
      );
    mark();
  };
  const q = h('input', {
    type: 'text',
    class: 'palette-q',
    placeholder: 'Who is calling? Type a company',
    role: 'combobox',
    'aria-expanded': 'true',
    'aria-controls': 'palette-list',
    'aria-label': 'Find an application or a command',
    autocomplete: 'off',
    spellcheck: false,
    oninput: draw,
    onkeydown: (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        at = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % (items.length || 1);
        mark();
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        run(at);
      }
    },
  });
  d.replaceChildren(q, list);
  draw();
  d.showModal();
  q.focus();
}
