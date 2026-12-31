import { app, h, STATIC, LOCKED } from '../ui.js';
import { city } from '../city.js';
import { addApplication, importSheet, saveJob } from '../forms.js';

export function welcome() {
  const S = app.S,
    seen = Object.keys(S.assistants).length > 0 || !!S.ai?.provider,
    c = city(true);
  c?.el.setAttribute('role', 'img');
  c?.el.setAttribute('aria-label', 'An example city');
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
      { class: `hero first${c ? '' : ' flat'}`, 'aria-label': 'Welcome' },
      c?.el,
      h(
        'div',
        { class: 'hero-text' },
        h('h1', null, 'Build your way to an offer.'),
        h(
          'p',
          null,
          'Every application you send adds a floor to your city. When a company answers, its floor lights up.',
        ),
        LOCKED
          ? null
          : h(
              'div',
              { class: 'acts' },
              h(
                'button',
                { class: 'btn main', onclick: () => addApplication() },
                'Add your first application',
              ),
              h('button', { class: 'btn', onclick: importSheet }, 'Import a spreadsheet'),
            ),
      ),
      c &&
        h(
          'p',
          { class: 'small soft first-note' },
          'This is an example city. Yours starts with your first application.',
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
        'Connect AI, if you want it',
        'Paste a key from Claude or OpenAI, or connect Claude Code or Codex. It can judge jobs, prepare you for interviews and keep the board up to date.',
        h('a', { class: 'btn', href: '#/setup' }, 'Connect AI'),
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
