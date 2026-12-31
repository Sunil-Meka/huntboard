// Everything about one application. Built for the moment a recruiter calls: the answers you gave come first.
import {
  app,
  api,
  h,
  $,
  LOCKED,
  STAGE,
  change,
  copyButton,
  diff,
  doc,
  field,
  fmt,
  human,
  GO,
  SHUT,
  icon,
  mono,
  out,
  pl,
  select,
  stage,
  time,
  toast,
} from './ui.js';
import { addInterview, editApplication } from './forms.js';
import { interviewIcs } from './ics.js';

const PAY =
  /\$\s?\d{2,3}(?:,\d{3}|(?:\.\d+)?\s?[kK])?(?:\.\d\d)?(?:\s*(?:-|–|—|to)\s*\$?\s?\d{2,3}(?:,\d{3}|(?:\.\d+)?\s?[kK])?(?:\.\d\d)?)?/g;
export const payIn = (jd) =>
  [...new Set((jd.match(PAY) ?? []).filter((x) => /[,kK]|-|–|—|to/.test(x)))].slice(0, 3).join('; ');

// What a recruiter asks in the first minute: pay, start date, permission to work, moving.
const ASKED = [
  ['Pay you gave', /salary|\bpay\b|compensation|\bbase\b|\brate\b/i],
  ['Start date', /start date|notice|available|earliest/i],
  ['Work authorization', /authori[sz]|sponsor|visa/i],
  ['Moving', /relocat|willing to move/i],
];
export function saidEarlier(text) {
  const lines = text
    .split(/\n|(?<=[.;]) (?=[A-Z][^:.]{2,40}:)/)
    .map((l) => l.replace(/^[\s\-*•]+|\*\*/g, '').trim())
    .filter((l) => l && l.length < 260 && !l.startsWith('#'));
  return ASKED.map(([t, re]) => [t, lines.find((l) => re.test(l))]).filter(([, l]) => l);
}

// Lines of the posting that say what they want. Used when no assistant has prepared anything.
export function wants(jd) {
  return [
    ...new Set(
      jd
        .split('\n')
        .map((l) => l.replace(/^[\s\-*•·]+/, '').trim())
        .filter(
          (l) =>
            l.length > 25 &&
            l.length < 240 &&
            /\b(experience|years|proficien|knowledge|ability|skilled|familiar|understanding|track record|strong)\b/i.test(
              l,
            ),
        ),
    ),
  ].slice(0, 7);
}
const prompt = (a) => `Help me prepare for an interview. Use only facts I give you. Do not invent experience.

Company: ${a.company}
Job: ${a.role}
${a.interviews.length ? `Interview: ${a.interviews.map((i) => `${i.kind} on ${i.on_date}${i.who ? ` with ${i.who}` : ''}`).join('; ')}\n` : ''}
Job description:
${a.jd || '(not saved)'}

What I sent them:
${a.sent || '(not saved)'}

Give me:
1. The five questions they are most likely to ask, and why.
2. For each one, what a strong answer covers. Ask me for a real story if you need one.
3. Three good questions I can ask them.
4. Anything in my answers I should be ready to explain.`;

export function downloadIcs(i, a) {
  const link = h('a', {
    href: URL.createObjectURL(new Blob([interviewIcs(i, a)], { type: 'text/calendar' })),
    download: `${a.company.replace(/[^\w-]+/g, '-')}-interview.ics`,
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export const placeLink = (p) => (/^https?:\/\//.test(p) ? out(p, 'Join link') : p);

function prepare(a) {
  if (a.prep)
    return h(
      'div',
      null,
      doc(a.prep),
      h(
        'p',
        { class: 'acts' },
        copyButton('Copy a prompt for any AI', () => prompt(a)),
      ),
    );
  const said = saidEarlier(a.sent),
    asks = wants(a.jd);
  return h(
    'div',
    { class: 'doc' },
    said.length
      ? [
          h('h3', null, 'Say the same thing you wrote'),
          h(
            'ul',
            null,
            said.map(([, l]) => h('li', { class: 'pv' }, l)),
          ),
        ]
      : null,
    asks.length
      ? [
          h('h3', null, 'Have a real example ready for each of these'),
          h(
            'ul',
            null,
            asks.map((l) => h('li', null, l)),
          ),
        ]
      : null,
    h('h3', null, 'Good questions to ask them'),
    h(
      'ul',
      null,
      [
        'What would you want this person to have done after three months?',
        'What is the hardest part of this job right now?',
        'What happens after this conversation, and when will I hear from you?',
      ].map((q) => h('li', null, q)),
    ),
    h('h3', null, 'Want more?'),
    h(
      'p',
      null,
      'Ask your connected assistant to "prepare me for this interview". It saves the result here. Or copy a prompt with the posting and your answers and paste it into any AI.',
    ),
    h(
      'p',
      { class: 'acts' },
      copyButton('Copy a prompt for any AI', () => prompt(a)),
    ),
  );
}

// How far this one got, as a line of windows.
function path(a) {
  const met = a.interviews.length > 0,
    ended = SHUT.includes(a.stage),
    far = { submitted: 0, assessment: 1, moving: 1, interview: 2, offer: 3 }[a.stage] ?? (met ? 2 : 0);
  const steps = [
    ['Sent', fmt(a.date)],
    ['Moved forward', ''],
    ['Interview', a.interviews[0] ? fmt(a.interviews[0].on_date) : ''],
    ended ? [STAGE[a.stage], a.decided_on ? fmt(a.decided_on) : ''] : ['Offer', ''],
  ];
  return h(
    'ol',
    { class: 'path', 'aria-label': 'Progress' },
    steps.map(([t, d], i) => {
      const on = i <= far || (ended && i === 3);
      return h(
        'li',
        {
          class: on
            ? `on${ended && i === 3 ? ' shut' : i && (GO.includes(a.stage) || met) ? ' go' : ''}`
            : '',
        },
        h('b', null, t),
        d,
      );
    }),
  );
}

const drafts = new Map(); // notes typed but not saved yet, by application
export async function openApp(num, tab) {
  let a;
  try {
    a = await api(`/api/application/${num}`);
  } catch (e) {
    return toast(e.message);
  }
  $('#tip').hidden = true;
  const d = $('#sheet'),
    pane = h('div', { class: 'pane', role: 'tabpanel' });
  const fact = (k, v) => (v ? [h('dt', null, k), h('dd', null, v)] : null);
  const link = a.sent.match(/https?:\/\/[^\s)>\]]+/)?.[0];
  const age = diff(app.S.today, a.date),
    said = saidEarlier(a.sent);
  const none = (t) => h('p', { class: 'soft' }, t);

  const notes = () => {
    const t = h('textarea', {
      value: drafts.get(num) ?? a.note ?? '',
      oninput: () => drafts.set(num, t.value),
      rows: 9,
      'aria-label': 'Your notes',
      placeholder: 'What they said, who called, pay discussed',
    });
    return h(
      'div',
      { class: 'form' },
      t,
      h(
        'div',
        { class: 'form-end setup-only' },
        h(
          'button',
          {
            class: 'btn main',
            onclick: async () => {
              if (await change(`/api/application/${num}`, { note: t.value }, 'Note saved')) {
                a.note = t.value;
                drafts.delete(num);
              }
            },
          },
          'Save note',
        ),
      ),
    );
  };
  const tabs = {
    Prepare: () => prepare(a),
    'Your answers': () => (a.sent ? doc(a.sent) : none('The answers for this one were not saved.')),
    'Job description': () => (a.jd ? doc(a.jd) : none('The job description was not saved.')),
    Resume: () =>
      a.hasResume
        ? h('iframe', { src: `/resume/${num}.pdf`, title: 'Resume that was sent' })
        : none(
            LOCKED
              ? 'Resume files stay on your computer.'
              : 'No resume file was saved. Use "Fix the details" to add one.',
          ),
    ...(a.cover && { 'Cover letter': () => doc(a.cover) }),
    Notes: notes,
  };
  const bar = h(
    'div',
    { class: 'tabs', role: 'tablist' },
    Object.keys(tabs).map((k) => h('button', { role: 'tab', onclick: () => show(k) }, k)),
  );
  const show = (k) => {
    for (const b of bar.children) b.setAttribute('aria-selected', String(b.textContent === k));
    pane.replaceChildren(tabs[k]());
  };
  show(tab ?? (a.stage === 'interview' ? 'Prepare' : 'Your answers'));

  const st = select(Object.entries(STAGE), a.stage, { name: 'stage' });
  const detail = h('input', { type: 'text', placeholder: 'They will call back on Friday' });
  const save = async () => {
    if (await change(`/api/application/${num}`, { stage: st.value, detail: detail.value }, 'Status saved'))
      openApp(num);
  };

  d.replaceChildren(
    h(
      'div',
      { class: 'sheet-in' },
      h(
        'div',
        { class: 'sheet-head' },
        h(
          'div',
          { class: 'who' },
          mono(a.company),
          h(
            'div',
            null,
            h('h2', { class: 'pv', tabindex: -1 }, a.company),
            h('p', { class: 'soft' }, a.role),
          ),
        ),
        h(
          'div',
          { class: 'acts' },
          !LOCKED && h('a', { class: 'btn', href: `#/assistant?about=${num}` }, icon('assistant'), 'Ask'),
          h('button', { class: 'btn setup-only', onclick: () => editApplication(a) }, 'Fix the details'),
          h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => d.close() }, icon('close')),
        ),
      ),
      path(a),
      h(
        'div',
        { class: 'callcard' },
        h(
          'p',
          { class: 'callcard-lead' },
          stage(a.stage, human(a.status)),
          h(
            'span',
            null,
            `Sent ${age === 0 ? 'today' : `${pl(age, 'day')} ago`}, ${fmt(a.date, { weekday: 'long', month: 'long', day: 'numeric' })}`,
          ),
        ),
        h(
          'dl',
          { class: 'facts' },
          fact('Pay in the posting', payIn(a.jd)),
          said.map(([k, l]) => fact(k, h('span', { class: 'pv' }, l))),
          fact('Place', a.location),
          fact('Rate', a.rate),
          fact('Client', a.client),
          fact('Contract note', a.contract_note),
          fact('Sent through', a.via),
          fact('Posting', link && out(link, 'Open the posting')),
          a.siblings.length
            ? fact(
                'Also applied here',
                a.siblings
                  .slice(0, 8)
                  .map((s) =>
                    h(
                      'div',
                      null,
                      h('button', { class: 'link', onclick: () => openApp(s.num) }, s.role),
                      ` ${STAGE[s.stage].toLowerCase()}, ${fmt(s.date)}`,
                    ),
                  ),
              )
            : null,
          a.outreach.length
            ? fact(
                'People',
                a.outreach.map((o) => h('div', { class: 'pv' }, `${o.person} (${o.status})`)),
              )
            : null,
        ),
      ),
      h(
        'section',
        { class: 'sheet-part' },
        h(
          'div',
          { class: 'row-h' },
          h('h3', null, 'Interviews'),
          h('button', { class: 'btn setup-only', onclick: () => addInterview(num) }, 'Add an interview'),
        ),
        a.interviews.length
          ? h(
              'ul',
              { class: 'list' },
              a.interviews.map((i) =>
                h(
                  'li',
                  null,
                  h(
                    'div',
                    { class: 'grow' },
                    h(
                      'div',
                      { class: 'strong' },
                      `${i.kind}, ${fmt(i.on_date, { weekday: 'short', month: 'short', day: 'numeric' })}${i.at_time ? `, ${time(i.at_time)}` : ''}`,
                    ),
                    h(
                      'div',
                      { class: 'small soft pv' },
                      [i.who, i.place && placeLink(i.place)]
                        .filter(Boolean)
                        .flatMap((x, n) => (n ? [', ', x] : [x])),
                    ),
                    i.note && h('div', { class: 'small pv' }, i.note),
                  ),
                  h(
                    'div',
                    { class: 'acts' },
                    h(
                      'button',
                      { class: 'btn small-btn', onclick: () => downloadIcs(i, a) },
                      'Add to calendar',
                    ),
                    h(
                      'button',
                      { class: 'btn small-btn setup-only', onclick: () => addInterview(num, i) },
                      'Change',
                    ),
                  ),
                ),
              ),
            )
          : h('p', { class: 'soft small' }, 'None yet.'),
      ),
      h(
        'div',
        { class: 'edit setup-only' },
        field('Status', st),
        field('Detail (optional)', detail),
        h('button', { class: 'btn main', onclick: save }, 'Save status'),
      ),
      bar,
      pane,
    ),
  );
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  d.querySelector('h2').focus({ preventScroll: true });
}
