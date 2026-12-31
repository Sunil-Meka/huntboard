import { app, h, head, empty, pl, fmt, diff, out, act, doc, byNum, mono } from '../ui.js';
import { openApp } from '../sheet.js';
import { addPerson } from '../forms.js';

const GROUPS = [
  ['replied', 'They answered'],
  ['scheduled', 'Going out'],
  ['sent', 'Sent, no answer yet'],
  ['draft', 'Drafts'],
  ['bounced', 'Did not arrive'],
];
function row(o) {
  const a = o.num && byNum(o.num),
    age = o.on_date ? diff(app.S.today, o.on_date) : 0;
  return h(
    'li',
    { class: o.status === 'replied' ? 'lit' : null },
    h('div', { class: 'when' }, fmt(o.on_date)),
    mono(o.person),
    h(
      'div',
      { class: 'grow' },
      h('div', { class: 'strong pv' }, `${o.person}, ${o.org}`),
      h(
        'div',
        { class: 'small pv' },
        [o.role, o.channel, o.contact && !/^http/.test(o.contact) ? o.contact : null]
          .filter(Boolean)
          .join(', '),
      ),
      h(
        'div',
        { class: 'small links' },
        out(o.contact, 'Profile'),
        a && h('button', { class: 'link', onclick: () => openApp(a.num) }, 'See the application'),
      ),
      o.status === 'sent' &&
        age >= 7 &&
        h('div', { class: 'small due' }, `No answer for ${age} days. One short follow-up is fair.`),
      o.message &&
        h(
          'details',
          { class: 'small' },
          h('summary', null, 'Read the message'),
          h('div', { class: 'pv' }, doc(o.message)),
        ),
      o.reply && h('div', { class: 'small pv' }, h('strong', null, 'Answer: '), o.reply),
    ),
    ['sent', 'scheduled', 'draft'].includes(o.status)
      ? h(
          'div',
          { class: 'acts setup-only' },
          h(
            'button',
            {
              class: 'btn',
              onclick: act(
                `/api/outreach/${o.id}`,
                { status: o.status === 'sent' ? 'replied' : 'sent' },
                'Saved',
              ),
            },
            o.status === 'sent' ? 'They answered' : 'It was sent',
          ),
        )
      : null,
  );
}
export function people() {
  const S = app.S,
    n = (s) => S.outreach.filter((o) => o.status === s).length,
    add = h('button', { class: 'btn main setup-only', onclick: addPerson }, 'Add a person'),
    told = n('sent') + n('replied');
  return [
    head(
      S.outreach.length ? `${pl(told, 'person', 'people')} contacted, ${n('replied')} answered` : 'People',
      'Recruiters, managers and friends you wrote to. This page keeps track. It never sends anything.',
      S.outreach.length ? add : null,
    ),
    !S.outreach.length &&
      empty(
        'Nobody here yet',
        'One message to a real person often does more than another form. Keep track of who you wrote to, and you will be told when to follow up.',
        add,
      ),
    GROUPS.map(([s, t]) => {
      const xs = S.outreach.filter((o) => o.status === s);
      if (s === 'scheduled') xs.reverse();
      return xs.length
        ? h(
            'section',
            null,
            h('h2', null, `${t}: ${xs.length}`),
            h('ul', { class: 'list sheetlist' }, xs.map(row)),
          )
        : null;
    }),
  ];
}
