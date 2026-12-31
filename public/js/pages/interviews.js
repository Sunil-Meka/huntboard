import { app, h, head, empty, fmt, time, dueText, byNum, pl, human, mono, LOCKED, GO } from '../ui.js';
import { openApp, downloadIcs, placeLink } from '../sheet.js';
import { addInterview } from '../forms.js';

export function interviews() {
  const S = app.S,
    all = S.interviews.map((i) => ({ i, a: byNum(i.num) })).filter((x) => x.a);
  const next = all.filter((x) => x.i.on_date >= S.today),
    past = all.filter((x) => x.i.on_date < S.today).reverse();
  const add = h(
    'button',
    { class: 'btn main setup-only', onclick: () => addInterview() },
    'Add an interview',
  );
  const undated = S.applications.filter(
    (a) => a.stage === 'interview' && !all.some((x) => x.a.num === a.num),
  );
  const row = ({ i, a }) =>
    h(
      'li',
      { class: i.on_date >= S.today ? 'lit' : null },
      h(
        'div',
        { class: 'when' },
        h('div', { class: 'strong' }, i.on_date >= S.today ? dueText(i.on_date) : fmt(i.on_date)),
        h('div', null, time(i.at_time)),
      ),
      mono(a.company),
      h(
        'div',
        { class: 'grow' },
        h('button', { class: 'link plain strong pv', onclick: () => openApp(a.num, 'Prepare') }, a.company),
        h('div', null, a.role),
        h('div', { class: 'small soft pv' }, i.kind, i.who && ` with ${i.who}`, `, ${i.minutes} minutes`),
        i.note && h('div', { class: 'small pv' }, i.note),
        i.place && h('div', { class: 'small pv' }, placeLink(i.place)),
      ),
      h(
        'div',
        { class: 'acts' },
        i.on_date >= S.today &&
          h('button', { class: 'btn', onclick: () => downloadIcs(i, a) }, 'Add to calendar'),
        i.on_date >= S.today &&
          h('button', { class: 'btn main', onclick: () => openApp(a.num, 'Prepare') }, 'Prepare'),
        h('button', { class: 'btn setup-only', onclick: () => addInterview(a.num, i) }, 'Change'),
      ),
    );
  return [
    head(
      next.length ? `${pl(next.length, 'interview')} coming up` : 'Interviews',
      'Dates, people and what to prepare. You get a nudge before each one, and another to say thank you after.',
      all.length ? add : null,
    ),
    !all.length &&
      empty(
        'No interviews on the calendar yet',
        S.applications.some((a) => GO.includes(a.stage))
          ? 'Some companies have moved you forward. Add the date as soon as you have it.'
          : 'When a company asks to talk, add it here. You will get a prep sheet with your own answers and the job description.',
        LOCKED ? null : add,
      ),
    next.length ? h('section', { class: 'sheetlist' }, h('ul', { class: 'list big' }, next.map(row))) : null,
    undated.length
      ? h(
          'section',
          null,
          h('h2', null, 'Waiting for a date'),
          h(
            'ul',
            { class: 'list sheetlist' },
            undated.map((a) =>
              h(
                'li',
                null,
                mono(a.company),
                h(
                  'div',
                  { class: 'grow' },
                  h('button', { class: 'link plain strong pv', onclick: () => openApp(a.num) }, a.company),
                  h('div', { class: 'small soft' }, human(a.status)),
                ),
                h(
                  'div',
                  { class: 'acts setup-only' },
                  h('button', { class: 'btn', onclick: () => addInterview(a.num) }, 'Add the date'),
                ),
              ),
            ),
          ),
        )
      : null,
    past.length
      ? h(
          'section',
          null,
          h('h2', null, 'Done'),
          h('div', { class: 'sheetlist' }, h('ul', { class: 'list big' }, past.map(row))),
        )
      : null,
  ];
}
