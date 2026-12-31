import { app, h, head, fmt, pl, stage } from '../ui.js';
import { openApp } from '../sheet.js';
import { appNav } from './applications.js';

export function contracts() {
  const xs = app.S.applications.filter((a) => a.track === 'contract'),
    soft = (t) => h('span', { class: 'soft' }, t);
  return [
    head(
      `${pl(xs.length, 'contract')} applied to`,
      'Check this list before an agency sends you to a client. Two agencies sending you to the same client can lose you the job.',
    ),
    appNav('contracts'),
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
            ['Agency and job', 'Client, or what is known', 'Rate', 'Sent', 'Status'].map((t) =>
              h('th', null, t),
            ),
          ),
        ),
        h(
          'tbody',
          null,
          xs.map((a) =>
            h(
              'tr',
              {
                class: 'tap',
                onclick: (e) => {
                  if (!e.target.closest('button')) openApp(a.num);
                },
              },
              h(
                'td',
                null,
                h('button', { class: 'link plain strong pv', onclick: () => openApp(a.num) }, a.company),
                h('div', { class: 'small' }, a.role),
              ),
              h('td', { class: 'pv' }, a.client || soft('Not named')),
              h('td', null, a.rate && !/^DOE$/.test(a.rate) ? a.rate : soft('Not posted')),
              h('td', { class: 'nowrap' }, fmt(a.date)),
              h('td', null, stage(a.stage)),
            ),
          ),
        ),
      ),
    ),
  ];
}
