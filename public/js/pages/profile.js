import { app, api, h, head, empty, field, toast, settled, subnav, STATIC } from '../ui.js';

const HINT = {
  'Work authorization, and whether I need sponsorship': 'Forms ask this every time. Write it exactly.',
  'Lowest pay I accept': 'Only your assistant sees this. It is never sent on its own.',
  'Jobs I want': 'For example: backend engineer, 2 to 5 years, small companies.',
  'Resume file': 'Path to your PDF on this computer.',
};
const LONG = /jobs i want|where i want|skip|authorization/i;

function settings() {
  const c = app.S.config,
    number = (name, value, props) => h('input', { type: 'number', name, value: value ?? '', ...props }),
    button = h('button', { class: 'btn main' }, 'Save settings');
  return h(
    'form',
    {
      class: 'form panel',
      onsubmit: async (e) => {
        e.preventDefault();
        const x = Object.fromEntries(new FormData(e.target)),
          num = (v) => (v === '' ? null : Number(v));
        try {
          await api('/api/settings', {
            title: x.title,
            homeLabel: x.homeLabel,
            homePlaces: x.homePlaces
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            weeklyGoal: num(x.weeklyGoal),
            companyCap: num(x.companyCap),
            quietAfterDays: num(x.quietAfterDays),
            leadBrief: x.leadBrief,
          });
          toast('Settings saved');
          settled(e.target);
          await app.load(true);
        } catch (er) {
          toast(er.message);
        }
      },
    },
    h('h2', null, 'Board settings'),
    h(
      'div',
      { class: 'pair' },
      field('Name of this search', h('input', { type: 'text', name: 'title', value: c.title })),
      field(
        'Weekly goal',
        number('weeklyGoal', c.weeklyGoal, { min: 1, max: 500 }),
        'Leave empty for no goal.',
      ),
    ),
    h(
      'div',
      { class: 'pair' },
      field(
        'Cities near you',
        h('input', {
          type: 'text',
          name: 'homePlaces',
          value: c.homePlaces.join(', '),
          placeholder: 'Chicago, Evanston',
        }),
        'Separate them with commas.',
      ),
      field('Call this area', h('input', { type: 'text', name: 'homeLabel', value: c.homeLabel })),
    ),
    h(
      'div',
      { class: 'pair' },
      field(
        'Open applications allowed per company',
        number('companyCap', c.companyCap, { min: 1, max: 99, required: true }),
      ),
      field(
        'Call it quiet after (days)',
        number('quietAfterDays', c.quietAfterDays, { min: 1, max: 120, required: true }),
      ),
    ),
    field(
      'What another assistant should look for',
      h('textarea', {
        name: 'leadBrief',
        rows: 4,
        value: c.leadBrief ?? '',
        placeholder: 'Titles, places, lowest pay, and what to skip.',
      }),
    ),
    h('div', { class: 'form-end' }, button),
  );
}

export const setNav = (now) =>
  subnav(
    'Settings',
    [
      ['profile', 'Profile and rules'],
      ['setup', 'Connect AI'],
      ['schedule', 'Scheduled runs'],
    ],
    now,
  );

export function profile() {
  const box = h('div', null, h('p', { class: 'soft' }, 'Opening your profile…'));
  (async () => {
    let p;
    try {
      p = await api('/api/profile');
    } catch (e) {
      return box.replaceChildren(h('p', { class: 'bad' }, e.message));
    }
    if (!p.exists) {
      return box.replaceChildren(
        empty(
          'This folder has no profile yet',
          'It is a plain text file, PROFILE.md, that you can also edit by hand.',
          h(
            'button',
            {
              class: 'btn main',
              onclick: async () => {
                try {
                  await api('/api/profile', {});
                  toast('Profile created');
                  await app.load(true);
                } catch (e) {
                  toast(e.message);
                }
              },
            },
            'Create a profile',
          ),
        ),
      );
    }
    const form = h(
      'form',
      {
        class: 'form panel',
        onsubmit: async (e) => {
          e.preventDefault();
          const x = { fields: {}, sections: {} };
          for (const el of form.elements)
            if (el.dataset.kind) x[el.dataset.kind][el.dataset.label] = el.value;
          try {
            await api('/api/profile', x);
            toast('Profile saved');
            settled(form);
            await app.load(true);
          } catch (er) {
            toast(er.message);
          }
        },
      },
      h('h2', null, 'About you'),
      h(
        'div',
        { class: 'fields' },
        p.fields.map((f) =>
          h(
            'div',
            { class: LONG.test(f.label) ? 'span' : '' },
            field(
              f.label,
              h('input', { type: 'text', value: f.value, 'data-kind': 'fields', 'data-label': f.label }),
              HINT[f.label],
            ),
          ),
        ),
      ),
      p.sections.map((s) =>
        field(
          s.title,
          h('textarea', { rows: 8, value: s.text, 'data-kind': 'sections', 'data-label': s.title }),
        ),
      ),
      h('div', { class: 'form-end' }, h('button', { class: 'btn main' }, 'Save profile')),
    );
    box.replaceChildren(form);
  })();
  return [
    head('Settings', 'Your assistant may only use facts written here. It must never make one up.'),
    setNav('profile'),
    STATIC &&
      h(
        'p',
        { class: 'soft', style: 'margin-bottom:16px' },
        'In the demo, this profile belongs to an invented person and cannot be saved.',
      ),
    h('div', { class: 'stack' }, box, settings()),
  ];
}
