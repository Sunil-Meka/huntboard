import { app, h, head, empty, icon, mono, pl, SHUT } from '../ui.js';
import { appNav } from './applications.js';

export function companies() {
  const { config, applications } = app.S,
    lower = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.toLowerCase(), v])),
    caps = lower(config.companyCaps),
    notes = lower(config.companyNotes);
  if (!applications.length)
    return [
      head('Companies'),
      empty(
        'No companies yet',
        'Add an application and its company shows up here, with how many you have open there.',
      ),
    ];
  const all = Object.entries(Object.groupBy(applications, (a) => a.company_key))
    .map(([k, xs]) => ({
      xs,
      name: xs[0].company.replace(/\s*\(.*\)/, ''),
      open: xs.filter((a) => !SHUT.includes(a.stage)).length,
      cap: caps[k] ?? config.companyCap,
      note: notes[k],
    }))
    .sort((a, b) => b.open / b.cap - a.open / a.cap || b.xs.length - a.xs.length);
  const full = all.filter((x) => x.open >= x.cap).length,
    body = h('tbody');
  const draw = (q = '') =>
    body.replaceChildren(
      ...all
        .filter((x) => x.name.toLowerCase().includes(q.toLowerCase()))
        .slice(0, 300)
        .map((x) =>
          h(
            'tr',
            null,
            h(
              'td',
              null,
              h(
                'div',
                { class: 'who' },
                mono(x.name),
                h(
                  'div',
                  null,
                  h(
                    'a',
                    { class: 'pv strong link plain', href: `#/applications?q=${encodeURIComponent(x.name)}` },
                    x.name,
                  ),
                  x.note && h('div', { class: 'soft small' }, x.note),
                ),
              ),
            ),
            h(
              'td',
              null,
              h(
                'div',
                { class: 'slots', role: 'img', 'aria-label': `${x.open} of ${x.cap} places used` },
                Array.from({ length: Math.min(Math.max(x.cap, x.open), 12) }, (_, i) =>
                  h('i', { class: i < x.open ? 'on' : '' }),
                ),
              ),
            ),
            h(
              'td',
              { class: 'nowrap' },
              `${x.open} of ${x.cap}`,
              x.open >= x.cap && h('strong', null, ' Full'),
            ),
            h('td', { class: 'num' }, x.xs.length),
            h('td', { class: 'num' }, x.xs.filter((a) => a.stage === 'rejected').length),
          ),
        ),
    );
  draw();
  return [
    head(
      full ? `${pl(full, 'company', 'companies')} at the limit` : pl(all.length, 'company', 'companies'),
      `Recruiters see everything you send to their company, so the limit is ${config.companyCap} open applications each. A rejection frees a place.`,
    ),
    appNav('companies'),
    h(
      'div',
      { class: 'filters' },
      h(
        'div',
        { class: 'finder' },
        icon('search'),
        h('input', {
          type: 'search',
          id: 'find',
          'aria-label': 'Find a company',
          placeholder: 'Find a company',
          oninput: (e) => draw(e.target.value),
        }),
      ),
    ),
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
            h('th', null, 'Company'),
            h('th', null, 'Open'),
            h('th', null, ''),
            h('th', { class: 'num' }, 'Sent'),
            h('th', { class: 'num' }, 'Rejected'),
          ),
        ),
        body,
      ),
    ),
  ];
}
