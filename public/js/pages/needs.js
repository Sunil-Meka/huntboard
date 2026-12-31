import { app, h, head, empty, pl, fmt, out, act, doc, dueText, byNum, openTasks } from '../ui.js';
import { openApp } from '../sheet.js';
import { addTask } from '../forms.js';

const KINDS = {
  waiting: [
    'Stopped, waiting for you',
    'Filled in part way, then stopped at a password, a CAPTCHA, an essay or a legal question. Check that the job is still open first.',
  ],
  held: ['Held on purpose', 'Ready but not sent, usually because of a company limit.'],
  prepared: ['Prepared, no reason recorded', 'A folder exists but there is no record that it was sent.'],
  skipped: ['Skipped', 'Looked at and turned down.'],
};
function task(t) {
  const a = t.num && byNum(t.num),
    set = (state, label, said) =>
      h('button', { class: 'btn', onclick: act(`/api/task/${t.id}`, { state }, said) }, label);
  return h(
    'li',
    null,
    h(
      'div',
      { class: 'grow' },
      h('div', { class: 'strong pv' }, t.title),
      t.detail && h('div', { class: 'soft small pv' }, t.detail),
      h(
        'div',
        { class: 'small links' },
        t.due &&
          h(
            'span',
            { class: `due${t.state === 'open' && t.due < app.S.today ? ' late' : ''}` },
            t.state === 'open' ? dueText(t.due) : fmt(t.due),
          ),
        out(t.url, 'Open link'),
        a && h('button', { class: 'link', onclick: () => openApp(a.num) }, `See ${a.company}`),
      ),
    ),
    h(
      'div',
      { class: 'acts setup-only' },
      t.state === 'open'
        ? [set('done', 'Done', 'Marked done'), set('dismissed', 'Dismiss', 'Dismissed')]
        : set('open', 'Reopen', 'Reopened'),
    ),
  );
}
export function needs() {
  const S = app.S,
    tasks = openTasks(),
    done = S.tasks.filter((t) => t.state !== 'open'),
    add = h('button', { class: 'btn main setup-only', onclick: addTask }, 'Add a task');
  const groups = Object.entries(KINDS)
    .map(([k, [title, why]]) => {
      const xs = S.setAside.filter((x) => x.kind === k);
      return xs.length
        ? h(
            'details',
            { class: 'group' },
            h('summary', null, `${title}: ${xs.length}`),
            h('p', { class: 'soft small' }, why),
            h(
              'ul',
              { class: 'list' },
              xs.map((x) =>
                h(
                  'li',
                  null,
                  h('div', { class: 'when' }, fmt(x.date)),
                  h(
                    'div',
                    { class: 'grow' },
                    h(
                      'div',
                      { class: 'strong pv', style: 'text-transform:capitalize' },
                      `${x.company.replace(/-/g, ' ')}: ${x.role}`,
                    ),
                    x.text
                      ? h(
                          'details',
                          { class: 'small' },
                          h('summary', null, 'Why it stopped'),
                          h('div', { class: 'pv' }, doc(x.text)),
                        )
                      : h('div', { class: 'soft small' }, x.title),
                    out(x.url, 'Open link'),
                  ),
                ),
              ),
            ),
          )
        : null;
    })
    .filter(Boolean);
  return [
    head(
      tasks.length ? `${pl(tasks.length, 'thing')} only you can do` : 'Needs you',
      'Tests, calls, sign-ins and answers nobody can give for you.',
      tasks.length ? add : null,
    ),
    tasks.length
      ? h('section', null, h('ul', { class: 'list sheetlist' }, tasks.map(task)))
      : empty(
          'Nothing needs you right now',
          'Add a reminder for a coding test, a form to sign or a call to return.',
          add,
        ),
    groups.length ? h('section', null, h('h2', null, 'Applications that were never sent'), groups) : null,
    done.length
      ? h(
          'details',
          { class: 'group' },
          h('summary', null, `Finished: ${done.length}`),
          h('ul', { class: 'list' }, done.map(task)),
        )
      : null,
  ];
}
