// Shared pieces: building elements, words and dates, talking to the board.
import { GO, SHUT, look } from './rules.js';
import { diffDays } from './moves.js';

export const $ = (s) => document.querySelector(s);

// Builds elements from data. Text always goes in as text, so nothing in a job posting or email can run as code.
export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    // The starting value is kept too, so the page can tell whether something was typed.
    else if (k === 'value' && 'defaultValue' in e) e.value = e.defaultValue = v;
    else if (k in e && !k.includes('-') && !['list', 'form', 'style'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return e;
}
export function svg(tag, props = {}, ...kids) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

const mode = document.querySelector('meta[name=board]')?.content;
export const STATIC = mode === 'static'; // the public demo: plain files, changes live only in the page
export const LOCKED = mode === 'locked'; // the encrypted online copy: for reading
// "S" is the latest state of the board. app.js fills in load and render.
export const app = { S: null, box: null, load: null, render: null };

export const STAGE = {
  submitted: 'Waiting',
  assessment: 'Test to take',
  moving: 'Moving forward',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
  closed: 'Closed',
  duplicate: 'Duplicate',
};
export { GO, SHUT, look };

export const pl = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const day = (iso) => new Date(`${iso}T12:00`);
export const fmt = (iso, o = { month: 'short', day: 'numeric' }) =>
  iso ? day(iso).toLocaleDateString(undefined, o) : '';
export const diff = diffDays;
export const clock = (ms) =>
  new Date(ms).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
export const time = (hhmm) =>
  hhmm
    ? new Date(`2000-01-01T${hhmm}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : '';
export function dueText(d) {
  const n = diff(d, app.S.today);
  if (n < 0) return `${pl(-n, 'day')} late`;
  return n === 0
    ? 'Today'
    : n === 1
      ? 'Tomorrow'
      : fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });
}

export const human = (text) => text.replace(/\d{4}-\d\d-\d\d/g, (d) => fmt(d)); // statuses in the file carry dates like 2026-01-31
export const pv = (t) => h('span', { class: 'pv' }, t); // blurred while "Hide names" is on
export const safeUrl = (u) => (/^https?:\/\//.test(u ?? '') ? u : null);
export const out = (u, t) => safeUrl(u) && h('a', { href: u, target: '_blank', rel: 'noreferrer' }, t);
export const go = (hash) => {
  location.hash = hash;
};
export const byNum = (num) => app.S.applications.find((a) => a.num === num);
export const lamp = (s) => h('i', { class: `win ${look(s)}` });
export const stage = (s, text) => h('span', { class: `stage ${look(s)}` }, lamp(s), text ?? STAGE[s]);
export const openTasks = () => app.S.tasks.filter((t) => t.state === 'open');
export const quiet = (a) =>
  a.stage === 'submitted' && diff(app.S.today, a.date) >= app.S.config.quietAfterDays;

export async function api(path, data) {
  if (LOCKED) {
    if (data) throw new Error('This online copy is for reading. Make changes on your computer.');
    if (path === '/api/state') return app.box.open('state');
    const n = path.split('/').pop();
    return (await app.box.open(`apps-${Math.floor(n / 50)}`))[n];
  }
  if (STATIC) return (await import('./demo.js')).answer(path, data);
  const r = await fetch(
    path,
    data && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) },
  );
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error), { allow: j.allow });
  return j;
}

export const typed = (box) =>
  [...box.querySelectorAll('input:not([type=hidden],[type=checkbox],[type=file]),textarea')].some(
    (i) => i.value !== i.defaultValue,
  );
// After a save, what is in the form is the new starting point.
export const settled = (form) => {
  for (const i of form.elements)
    if ('defaultValue' in i && !['file', 'checkbox'].includes(i.type)) i.defaultValue = i.value;
};
let timer;
export function toast(message) {
  const t = $('#toast');
  t.textContent = message;
  // Shown above an open dialog too, which the page's own stacking order cannot do.
  if (t.matches(':popover-open')) t.hidePopover();
  t.showPopover();
  clearTimeout(timer);
  timer = setTimeout(() => t.hidePopover(), 4500);
}
// Runs a change, says what happened, and refreshes the page. Resolves to false if it failed.
export async function change(path, data, message) {
  try {
    const r = await api(path, data);
    if (message) toast(message);
    await app.load(true);
    return r ?? {};
  } catch (e) {
    toast(e.message);
    return false;
  }
}
export const act = (path, data, message) => () => change(path, data, message);
export const copyButton = (label, text, cls = 'btn') =>
  h(
    'button',
    {
      class: cls,
      type: 'button',
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(typeof text === 'function' ? await text() : text);
          toast('Copied');
        } catch {
          toast('Could not copy. Select the text instead.');
        }
      },
    },
    label,
  );

// Small, safe markdown reader for the saved files.
export function doc(text) {
  const box = h('div', { class: 'doc' });
  let list = null;
  const inline = (s) =>
    s
      .split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)>\]]+)/)
      .map((p) =>
        p.startsWith('**') ? h('strong', null, p.slice(2, -2)) : /^https?:/.test(p) ? out(p, p) : p,
      );
  for (const line of text.split('\n')) {
    const li = line.match(/^\s*(?:[-*•]|\d+\.) (.*)/);
    if (li) {
      if (!list) box.append((list = h('ul')));
      list.append(h('li', null, inline(li[1])));
      continue;
    }
    list = null;
    if (!line.trim()) continue;
    const title = line.match(/^#+ (.*)/);
    box.append(title ? h('h3', null, inline(title[1])) : h('p', null, inline(line.replace(/^> ?/, ''))));
  }
  return box;
}

export const head = (title, text, ...actions) =>
  h(
    'header',
    { class: 'top' },
    h('div', null, h('h1', null, title), text && h('p', null, text)),
    actions.some(Boolean) ? h('div', { class: 'acts' }, actions) : null,
  );
export const empty = (title, text, ...actions) =>
  h(
    'div',
    { class: 'empty' },
    h('p', { class: 'strong' }, title),
    text && h('p', null, text),
    actions.some(Boolean) ? h('div', { class: 'acts' }, actions) : null,
  );
export const field = (label, input, hint) =>
  h('label', { class: 'field' }, h('span', null, label), input, hint && h('small', null, hint));
export const select = (options, value, props = {}) =>
  h(
    'select',
    props,
    options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)),
  );

const PATHS = {
  close: 'M5 5l10 10M15 5L5 15',
  plus: 'M10 4v12M4 10h12',
  minus: 'M4 10h12',
  search: 'M9 3.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 0 0 0-11zM13 13l4 4',
  menu: 'M3 6h14M3 10h14M3 14h14',
  today: 'M3 17V9.5h4V17M7 17V3h6v14M13 17V7.5h4V17M2 17h16M10 6.5v0M10 10v0M10 13.5v0',
  applications: 'M4 4.5h12M4 10h12M4 15.5h7',
  interviews: 'M3.5 5.5h13v11h-13zM3.5 9h13M7 3v4M13 3v4',
  leads: 'M5.5 3h9v14L10 13.5 5.5 17z',
  outreach:
    'M7.5 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 16.5c.4-3 2.500-4.500 5.500-4.500s5.100 1.500 5.500 4.500M13 3.900a3 3 0 0 1 0 5.200M15 12.400c1.700.600 2.700 2 3 4.100',
  insights: 'M3 16.500h14M5 13l3.500-4 3 2.500L16 5M16 5h-3.500M16 5v3.500',
  assistant:
    'M10 2.500l1.700 4.800 4.800 1.700-4.800 1.700L10 15.500l-1.700-4.800L3.500 9l4.800-1.700zM16 14v3.500M14.200 15.700h3.600',
  profile: 'M3 6h8M15 6h2M3 14h2M9 14h8M13 4v4M7 12v4',
  sun: 'M10 6.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM10 2v1.500M10 16.500V18M2 10h1.500M16.500 10H18M4.300 4.300l1.100 1.100M14.600 14.600l1.100 1.100M4.300 15.700l1.100-1.100M14.600 5.400l1.100-1.100',
  moon: 'M16.500 11.700A7 7 0 0 1 8.300 3.500a7 7 0 1 0 8.200 8.200z',
  eye: 'M2 10c2-3.700 4.700-5.500 8-5.500s6 1.800 8 5.500c-2 3.700-4.700 5.500-8 5.500S4 13.700 2 10zM10 7.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',
  lock: 'M4.500 9h11v7.500h-11zM7 9V6.500a3 3 0 0 1 6 0V9',
  back: 'M10 16V4M5 9l5-5 5 5',
  front: 'M10 4v12M5 11l5 5 5-5',
  up: 'M10 16V4.500M5 9.500l5-5 5 5',
  check: 'M4 10.500l4 4 8-9',
  key: 'M12.500 3.500a4 4 0 1 1-2.900 6.700L4 15.800V17h2.500v-2H8v-1.500l2-2M13.500 6.500v0',
  terminal: 'M3 4h14v12H3zM6 8l2.500 2L6 12M10 12.500h4',
  share: 'M10 12V3M6.500 6.500L10 3l3.500 3.500M4 11v5.500h12V11',
  link: 'M8.500 11.500l3-3M7 9L5 11a2.800 2.800 0 0 0 4 4l2-2M13 11l2-2a2.800 2.800 0 0 0-4-4L9 7',
};
export const icon = (name) =>
  svg(
    'svg',
    {
      viewBox: '0 0 20 20',
      width: 18,
      height: 18,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.6,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svg('path', { d: PATHS[name] }),
  );

// Two letters on a color of its own, so a company is easy to spot again. No logo is loaded from anywhere.
export const mono = (name) => {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  let n = 7;
  for (const c of name.toLowerCase()) n = (n * 31 + c.codePointAt(0)) % 997;
  return h(
    'span',
    { class: 'mono pv', 'aria-hidden': 'true', style: `--h:${168 + ((n * 47) % 150)}` },
    (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase(),
  );
};
// The links under a title that move between pages of one group.
export const subnav = (label, links, now) =>
  h(
    'nav',
    { class: 'subnav', 'aria-label': label },
    links.map(([k, t]) => h('a', { href: `#/${k}`, 'aria-current': k === now ? 'page' : null }, t)),
  );
