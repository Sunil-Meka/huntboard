// Starts the page: picks the right view for the address, keeps it live, and handles the locked online copy.
import { app, api, h, $, STATIC, LOCKED, icon, openTasks, toast, typed } from './js/ui.js';
import { openPalette } from './js/palette.js';
import { addApplication } from './js/forms.js';
import { today } from './js/pages/today.js';
import { applications } from './js/pages/applications.js';
import { interviews } from './js/pages/interviews.js';
import { leads } from './js/pages/leads.js';
import { needs } from './js/pages/needs.js';
import { people } from './js/pages/people.js';
import { companies } from './js/pages/companies.js';
import { contracts } from './js/pages/contracts.js';
import { insights } from './js/pages/insights.js';
import { profile } from './js/pages/profile.js';
import { schedule, discard } from './js/pages/schedule.js';
import { setup } from './js/pages/setup.js';
import { assistant } from './js/pages/assistant.js';

const PAGES = {
  today: ['Today', today],
  applications: ['Applications', applications],
  interviews: ['Interviews', interviews],
  leads: ['Saved jobs', leads],
  outreach: ['People', people],
  insights: ['Insights', insights],
  assistant: ['Assistant', assistant],
  profile: ['Settings', profile],
  needs: ['Needs you', needs],
  companies: ['Companies', companies],
  contracts: ['Contracts', contracts],
  schedule: ['Scheduled runs', schedule],
  setup: ['Connect AI', setup],
};
const MENU = ['today', 'applications', 'interviews', 'leads', 'outreach', 'insights'];
const LOW = ['assistant', 'profile'];
// Pages that are reached from another page light up that page in the menu.
const PARENT = {
  needs: 'today',
  companies: 'applications',
  contracts: 'applications',
  schedule: 'profile',
  setup: 'profile',
};
const HIDDEN_ONLINE = ['profile', 'setup', 'assistant'];
const root = document.documentElement;
if (LOCKED) {
  app.box = await import('./unlock.js');
  root.classList.add('ro');
}

const route = () => {
  const [page, q] = location.hash.replace(/^#\/?/, '').split('?');
  const known = Object.hasOwn(PAGES, page) && !(LOCKED && HIDDEN_ONLINE.includes(page));
  return { page: known ? page : 'today', q: new URLSearchParams(q) };
};
const visible = () =>
  Object.entries(PAGES)
    .filter(
      ([k]) =>
        !(LOCKED && HIDDEN_ONLINE.includes(k)) &&
        (k !== 'contracts' || app.S.applications.some((a) => a.track === 'contract')),
    )
    .map(([k, [t]]) => [k, t]);

function side() {
  const S = app.S,
    { page } = route(),
    next = S.interviews.filter((i) => i.on_date >= S.today).length;
  const counts = {
    applications: S.applications.length,
    interviews: next,
    leads: S.leads.filter((l) => l.state === 'new').length,
    today: openTasks().length,
  };
  const dark = root.dataset.theme === 'dark',
    names = !root.classList.contains('private');
  const link = ([k, t]) =>
    h(
      'a',
      { href: `#/${k}`, 'aria-current': k === page ? 'page' : k === PARENT[page] ? 'true' : null },
      icon(k),
      t,
      counts[k]
        ? h('span', { class: `n${k === 'interviews' ? ' lit' : ''}` }, counts[k].toLocaleString())
        : null,
    );
  const all = visible();
  $('#side').replaceChildren(
    h(
      'div',
      { class: 'side-top' },
      h(
        'a',
        { class: 'brand', href: '#/today' },
        h(
          'span',
          { class: 'logo', 'aria-hidden': 'true' },
          Array.from({ length: 3 }, () => h('i')),
        ),
        'Huntboard',
      ),
      h(
        'button',
        {
          class: 'icon-btn menu',
          'aria-label': 'Menu',
          'aria-expanded': String($('#side').classList.contains('open')),
          onclick: () => {
            $('#side').classList.toggle('open');
            side();
          },
        },
        icon('menu'),
      ),
    ),
    h(
      'button',
      { class: 'ask', onclick: () => openPalette(visible()) },
      icon('search'),
      h('span', null, 'Who is calling?'),
      h('kbd', null, '/'),
    ),
    ...(LOCKED
      ? []
      : [
          h(
            'button',
            { class: 'btn main add', onclick: () => addApplication() },
            icon('plus'),
            'Add application',
          ),
        ]),
    h('nav', { 'aria-label': 'Pages' }, all.filter(([k]) => MENU.includes(k)).map(link)),
    h('nav', { 'aria-label': 'Set up', class: 'low' }, all.filter(([k]) => LOW.includes(k)).map(link)),
    h(
      'div',
      { class: 'foot' },
      h(
        'button',
        {
          'aria-pressed': String(!names),
          onclick: () => {
            root.classList.toggle('private');
            localStorage.setItem('private', names ? '1' : '0');
            side();
          },
        },
        icon('eye'),
        LOCKED ? 'Names' : names ? 'Hide names' : 'Show names',
      ),
      h(
        'button',
        {
          onclick: () => {
            root.dataset.theme = dark ? 'light' : 'dark';
            localStorage.setItem('theme', root.dataset.theme);
            side();
          },
        },
        icon(dark ? 'sun' : 'moon'),
        dark ? 'Day' : 'Night',
      ),
      LOCKED &&
        h(
          'button',
          {
            onclick: async () => {
              await app.box.forget();
              location.reload();
            },
          },
          icon('lock'),
          'Lock',
        ),
    ),
  );
}

// Finds the same control again after the page was rebuilt, so the keyboard does not jump back to the top.
const signature = (e) =>
  `${e.tagName}|${e.id || e.name || ''}|${e.getAttribute('aria-label') ?? e.textContent}`;
const controls = (box) => [...box.querySelectorAll('a,button,input,select,textarea,[tabindex="0"]')];
function keepFocus(box, rebuild) {
  const e = document.activeElement,
    held = box.contains(e) && e !== box;
  const mark = held && signature(e),
    nth =
      held &&
      controls(box)
        .filter((x) => signature(x) === mark)
        .indexOf(e);
  rebuild();
  if (!held) return;
  const same = controls(box).filter((x) => signature(x) === mark);
  const next = same[nth] ?? same.at(-1) ?? $('#main');
  next.focus({ preventScroll: true });
  if (e.type === 'text' || e.type === 'search') next.setSelectionRange?.(e.selectionStart, e.selectionEnd);
}

app.render = () => {
  const { page, q } = route();
  keepFocus($('#side'), side);
  keepFocus($('#main'), () => $('#main').replaceChildren(...PAGES[page][1](q).flat(3).filter(Boolean)));
  if (app.S.demo && page !== 'today' && page !== 'assistant')
    $('#main').prepend(
      h(
        'p',
        { class: 'demo-note' },
        STATIC
          ? 'This is a demo with invented companies. Click anything: changes stay on this page until you reload.'
          : 'This is a demo with invented companies. Click anything: it is all thrown away when you stop it.',
      ),
    );
  document.title = `${PAGES[page][0]} | ${app.S.config.title}`;
};
// A live update must not wipe what someone is typing or reading. A change they just made always shows.
app.load = async (force = false) => {
  app.S = await api('/api/state');
  const e = document.activeElement,
    main = $('#main');
  const busy =
    !force &&
    ((main.contains(e) && /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName)) ||
      main.querySelector('details[open]'));
  const unsaved = [...main.querySelectorAll('form')].some(typed);
  if (busy || unsaved) return keepFocus($('#side'), side);
  const y = scrollY;
  app.render();
  scrollTo(0, y);
};

addEventListener('hashchange', () => {
  discard();
  for (const id of ['#sheet', '#modal', '#palette']) if ($(id).open) $(id).close();
  $('#side').classList.remove('open');
  if (!app.S) return;
  app.render();
  scrollTo(0, 0);
  $('#main').focus({ preventScroll: true });
});
addEventListener('keydown', (e) => {
  if (!app.S || document.querySelector('dialog[open]')) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  if ((e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
    e.preventDefault();
    openPalette(visible());
  }
  if (e.key === 'n' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && !LOCKED) {
    e.preventDefault();
    addApplication();
  }
});
// A click on the dark area closes a window, unless it is a form with something typed in it.
for (const id of ['#sheet', '#palette', '#modal'])
  $(id).addEventListener('mousedown', (e) => {
    if (e.target !== e.currentTarget) return;
    if (id === '#modal' && typed(e.currentTarget)) toast('Press Close or Esc to leave without saving.');
    else e.currentTarget.close();
  });

$('.skip').addEventListener('click', (e) => {
  e.preventDefault();
  $('#main').focus();
}); // the address belongs to the page

function askPassword(message) {
  const pw = h('input', {
    type: 'password',
    id: 'pw',
    name: 'password',
    autocomplete: 'current-password',
    required: true,
    autocapitalize: 'none',
  });
  const keep = h('input', { type: 'checkbox', checked: true }),
    error = h('p', { class: 'bad', role: 'alert' }, message ?? ''),
    open = h('button', { class: 'btn main' }, 'Open board');
  document.body.classList.add('locked');
  $('#main').replaceChildren(
    h(
      'form',
      {
        class: 'gate form',
        onsubmit: async (e) => {
          e.preventDefault();
          open.disabled = true;
          error.textContent = '';
          try {
            await app.box.unlock(pw.value, keep.checked);
            document.body.classList.remove('locked');
            await begin();
          } catch (x) {
            error.textContent = x.message;
            open.disabled = false;
          }
        },
      },
      h('h1', null, 'This board is locked'),
      h('input', {
        type: 'text',
        name: 'username',
        autocomplete: 'username',
        value: 'huntboard',
        hidden: true,
      }),
      h('label', { class: 'field' }, h('span', null, 'Password'), pw),
      h('label', { class: 'check' }, keep, h('span', null, 'Keep it open on this device')),
      open,
      error,
    ),
  );
  pw.focus();
}

let live = false;
async function begin() {
  try {
    if (LOCKED && !app.box.ready() && !(await app.box.savedKey())) return askPassword();
    app.S = await api('/api/state');
    app.render();
    if (live) return;
    live = true;
    if (LOCKED)
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) app.load().catch(() => {});
      });
    else if (!STATIC) {
      const stream = new EventSource('/api/stream');
      let lost = false;
      stream.onmessage = () => app.load().catch(() => {});
      stream.onerror = () => {
        if (!lost) toast('The board stopped. Start it again with "huntboard start".');
        lost = true;
      };
      stream.onopen = () => {
        if (lost) {
          lost = false;
          toast('Connected again');
          app.load().catch(() => {});
        }
      };
    }
  } catch (e) {
    if (e.locked) {
      await app.box.forget();
      return askPassword('The password was changed. Type the new one.');
    }
    $('#main').replaceChildren(
      h(
        'div',
        { class: 'empty' },
        h('p', { class: 'strong' }, 'The board could not open'),
        h('p', null, e.message),
        h('button', { class: 'btn', onclick: () => location.reload() }, 'Try again'),
      ),
    );
  }
}
await begin();
