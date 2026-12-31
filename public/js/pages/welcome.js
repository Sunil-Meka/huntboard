import { app, h, STATIC, LOCKED } from '../ui.js';
import { addApplication, importSheet, saveJob } from '../forms.js';

// An empty city block: the outline of what the board will become.
const GHOST = [3, 5, 2, 6, 4, 7, 3, 8, 5, 6, 9, 4, 7, 10, 6, 8];
const LIT = new Set(['5-2', '10-6', '13-3', '13-8']);

export function welcome() {
  const S = app.S,
    seen = Object.keys(S.assistants).length > 0;
  const step = (done, title, text, ...actions) =>
    h(
      'li',
      { class: done ? 'done' : '' },
      h(
        'div',
        null,
        h('h2', null, title, done && h('span', { class: 'tick' }, ' Done')),
        h('p', null, text),
        h('div', { class: 'acts' }, actions),
      ),
    );
  return h(
    'div',
    { class: 'welcome' },
    h(
      'section',
      { class: 'sky ghost' },
      h(
        'div',
        { class: 'sky-text' },
        h('h1', null, 'Your job search, as a city at night'),
        h(
          'p',
          null,
          'Every application adds a window. When a company answers, the light goes on. Add your first one to start building.',
        ),
        LOCKED
          ? null
          : h(
              'div',
              { class: 'acts' },
              h('button', { class: 'btn main', onclick: () => addApplication() }, 'Add an application'),
              h('button', { class: 'btn on-dark', onclick: importSheet }, 'Import a spreadsheet'),
            ),
      ),
      h(
        'div',
        { class: 'city', style: '--w:15px', 'aria-hidden': 'true' },
        GHOST.map((n, d) =>
          h(
            'div',
            { class: 'day' },
            h(
              'div',
              { class: 'tower', style: `grid-template-rows:repeat(${n},var(--w))` },
              Array.from({ length: n * 2 }, (_, i) =>
                h('i', { class: `win ${LIT.has(`${d}-${i}`) ? 'go' : 'open'}` }),
              ),
            ),
          ),
        ),
      ),
    ),
    h(
      'ol',
      { class: 'steps' },
      step(
        S.ready?.profile,
        'Say who you are',
        'Your name, the jobs you want and the answers forms always ask for. An assistant may only use facts you write here.',
        h('a', { class: 'btn', href: '#/profile' }, 'Fill in your profile'),
      ),
      step(
        false,
        'Put in what you have already sent',
        'Add applications one by one, or bring your spreadsheet. If you find a job you like but are not ready to apply, save it.',
        h('button', { class: 'btn', onclick: importSheet }, 'Import a spreadsheet'),
        h('button', { class: 'btn', onclick: saveJob }, 'Save a job for later'),
      ),
      step(
        seen,
        'Connect an assistant, if you want one',
        'Claude Code or Codex can look for jobs, prepare you for interviews and keep this board up to date. The board works fine without one.',
        h('a', { class: 'btn', href: '#/setup' }, 'Connect an assistant'),
      ),
    ),
    STATIC
      ? null
      : h(
          'p',
          { class: 'soft' },
          'Curious what a busy board looks like? ',
          h(
            'a',
            { href: 'https://sunil-meka.github.io/huntboard/', target: '_blank', rel: 'noreferrer' },
            'Open the demo',
          ),
          '.',
        ),
  );
}
