// The small windows for adding and fixing things. Each one works with the keyboard alone.
import { app, api, h, $, change, toast, field, select, icon, STAGE, pl, byNum, go, fmt } from './ui.js';
import { dayComesFirst, importDate, importStage } from './rules.js';
import { parseCsv, guessColumns, pickRows, FIELDS } from './csv.js';
import { openApp } from './sheet.js';

export function modal(title, body, { wide = false } = {}) {
  const d = $('#modal');
  d.className = wide ? 'wide' : '';
  d.replaceChildren(
    h(
      'div',
      { class: 'modal-head' },
      h('h2', { id: 'modal-title' }, title),
      h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => d.close() }, icon('close')),
    ),
    body,
  );
  if (!d.open) d.showModal();
  d.querySelector('[data-first]')?.focus();
  return d;
}
const close = () => $('#modal').close();

// Builds a form. "send" gets the typed values and returns false to keep the window open.
function form(fields, submit, send, more = []) {
  const error = h('p', { class: 'bad', role: 'alert', hidden: true });
  const button = h('button', { class: 'btn main' }, submit);
  const f = h(
    'form',
    {
      class: 'form',
      onsubmit: async (e) => {
        e.preventDefault();
        button.disabled = true;
        error.hidden = true;
        try {
          await send(Object.fromEntries(new FormData(f)), f);
        } catch (x) {
          error.replaceChildren(
            x.message,
            x.allow
              ? h(
                  'button',
                  {
                    class: 'link',
                    type: 'button',
                    onclick: () => {
                      f.append(h('input', { type: 'hidden', name: x.allow, value: 'yes' }));
                      f.requestSubmit();
                    },
                  },
                  ' Add it anyway',
                )
              : '',
          );
          error.hidden = false;
        }
        button.disabled = false;
      },
    },
    fields,
    error,
    h('div', { class: 'form-end' }, more, button),
  );
  return f;
}
const input = (name, props = {}) => h('input', { type: 'text', name, autocomplete: 'off', ...props });
const known = (id, key) =>
  h(
    'datalist',
    { id },
    [...new Set(app.S.applications.map((a) => a[key]))].slice(0, 400).map((v) => h('option', { value: v })),
  );
const readFile = (file) =>
  new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result.split(',')[1]);
    r.onerror = () => no(new Error('Could not read that file.'));
    r.readAsDataURL(file);
  });

// Reads the posting behind a link and fills in what it finds. Works without any AI.
function paste(start) {
  const link = h('input', {
      type: 'url',
      name: 'url',
      id: 'job-link',
      placeholder: 'https://',
      value: start.url ?? '',
      'data-first': true,
    }),
    said = h('p', { class: 'soft', role: 'status', hidden: true }),
    button = h('button', { class: 'btn', type: 'button' }, 'Fill it in');
  const read = async () => {
    const f = link.form;
    if (!link.value.trim() || !link.reportValidity()) return link.focus();
    button.disabled = true;
    said.hidden = false;
    said.className = 'soft';
    said.textContent = 'Reading the posting…';
    try {
      const p = await api('/api/posting', { url: link.value });
      const put = (name, v) => {
        const i = f.elements[name];
        if (i && v) i.value = v;
        return !!(i && v);
      };
      const got = [
        put('company', p.company) && 'company',
        put('role', p.role) && 'job title',
        put('location', p.location) && 'place',
        put('pay', p.pay) && 'pay',
        put('job_description', p.text) && 'job description',
      ].filter(Boolean);
      put('via', p.via);
      said.textContent = `Found the ${new Intl.ListFormat('en').format(got)}. Check it before you save.${!f.elements.pay && p.pay ? ` Pay: ${p.pay}.` : ''}`;
      (f.elements.company.value
        ? f.elements.role.value
          ? f.elements.location
          : f.elements.role
        : f.elements.company
      ).focus();
    } catch (e) {
      said.className = 'bad';
      said.textContent = e.message;
    }
    button.disabled = false;
  };
  button.addEventListener('click', read);
  link.addEventListener('paste', () => setTimeout(read));
  link.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      read();
    }
  });
  return h('div', { class: 'paste' }, field('Paste the link to the job', link), button, said);
}

export function addApplication(start = {}) {
  const stages = Object.entries(STAGE).filter(([k]) => k !== 'duplicate');
  modal(
    'Add an application',
    form(
      [
        paste(start),
        h(
          'div',
          { class: 'pair' },
          field(
            'Company',
            input('company', {
              required: true,
              list: 'known-companies',
              value: start.company ?? '',
            }),
          ),
          field('Job title', input('role', { required: true, value: start.role ?? '' })),
        ),
        h(
          'div',
          { class: 'pair' },
          field(
            'Place',
            input('location', {
              required: true,
              placeholder: 'Chicago, IL (hybrid)',
              value: start.location ?? '',
            }),
          ),
          field(
            'Sent through',
            input('via', {
              required: true,
              list: 'known-via',
              placeholder: 'Company site, LinkedIn, a friend',
              value: start.via ?? '',
            }),
          ),
        ),
        h(
          'div',
          { class: 'pair' },
          field(
            'Date sent',
            h('input', {
              type: 'date',
              name: 'date',
              value: app.S.today,
              min: '2000-01-01',
              max: app.S.today,
              required: true,
            }),
          ),
          field('Status', select(stages, 'submitted', { name: 'stage' })),
        ),
        h(
          'details',
          { class: 'more' },
          h('summary', null, 'Save what you sent, so you are ready when they call'),
          field(
            'Job description',
            h('textarea', {
              name: 'job_description',
              rows: 5,
              placeholder: 'Paste it now. Postings often disappear.',
            }),
          ),
          field(
            'Your answers',
            h('textarea', {
              name: 'answers',
              rows: 4,
              placeholder: 'Pay: $140,000\nStart date: two weeks after an offer',
            }),
          ),
          field(
            'Resume you sent (PDF)',
            h('input', { type: 'file', name: 'file', accept: 'application/pdf' }),
          ),
        ),
        known('known-companies', 'company'),
        known('known-via', 'via'),
      ],
      'Add application',
      async ({ file, ...x }) => {
        if (file?.size) x.resume = await readFile(file);
        const r = await api('/api/application', x);
        if (start.lead)
          await api(`/api/lead/${start.lead}`, { state: 'applied', why: 'You applied.' }).catch(() => {});
        close();
        toast(`${x.company} is on the board`);
        await app.load(true);
        if (location.hash.length < 3)
          document.querySelector(`.win[data-num="${r.num}"]`)?.classList.add('fresh');
      },
      start.lead
        ? []
        : [
            h(
              'button',
              { class: 'link', type: 'button', onclick: importSheet },
              'Import a spreadsheet instead',
            ),
          ],
    ),
  );
}

export function editApplication(a) {
  modal(
    'Fix the details',
    form(
      [
        h(
          'div',
          { class: 'pair' },
          field('Company', input('company', { required: true, value: a.company, 'data-first': true })),
          field('Job title', input('role', { required: true, value: a.role })),
        ),
        h(
          'div',
          { class: 'pair' },
          field('Place', input('location', { required: true, value: a.location })),
          field('Sent through', input('via', { required: true, value: a.via })),
        ),
        field(
          'Date sent',
          h('input', {
            type: 'date',
            name: 'date',
            value: a.date,
            min: '2000-01-01',
            max: app.S.today,
            required: true,
          }),
        ),
        field(
          'Resume you sent (PDF)',
          h('input', { type: 'file', name: 'file', accept: 'application/pdf' }),
          a.hasResume ? 'Choosing a file replaces the saved one.' : null,
        ),
      ],
      'Save details',
      async ({ file, ...edit }) => {
        await api(`/api/application/${a.num}`, { edit, ...(file?.size && { resume: await readFile(file) }) });
        close();
        toast('Details saved');
        await app.load(true);
        openApp(a.num);
      },
      [
        h(
          'button',
          { class: 'link bad', type: 'button', onclick: () => confirmRemove(a) },
          'Remove from the board',
        ),
      ],
    ),
  );
}
function confirmRemove(a) {
  modal(
    `Remove ${a.company}?`,
    h(
      'div',
      { class: 'form' },
      h(
        'p',
        null,
        `This takes "${a.role}" off the board with its notes and interview dates. The saved folder stays on your computer.`,
      ),
      h(
        'div',
        { class: 'form-end' },
        h('button', { class: 'btn', 'data-first': true, onclick: close }, 'Keep it'),
        h(
          'button',
          {
            class: 'btn danger',
            onclick: async () => {
              if (await change(`/api/application/${a.num}`, { remove: true }, `${a.company} removed`)) {
                close();
                $('#sheet').close();
              }
            },
          },
          'Remove',
        ),
      ),
    ),
  );
}

const KINDS = [
  'Recruiter call',
  'Phone screen',
  'Technical interview',
  'System design',
  'Hiring manager',
  'Final round',
];
export function addInterview(num = null, i = null) {
  const active = app.S.applications.filter((a) => !['rejected', 'closed', 'duplicate'].includes(a.stage));
  const rank = (a) => ['interview', 'moving', 'assessment', 'offer'].indexOf(a.stage);
  const choices = active
    .sort((a, b) => (rank(b) >= 0) - (rank(a) >= 0) || b.num - a.num)
    .map((a) => [String(a.num), `${a.company}: ${a.role}`]);
  if (!num && !choices.length) return toast('Add the application first, then its interview.');
  const a = num && byNum(num);
  modal(
    i ? 'Change the interview' : 'Add an interview',
    form(
      [
        a
          ? h('p', { class: 'soft pv' }, `${a.company}, ${a.role}`)
          : field('Application', select(choices, null, { name: 'num', 'data-first': true })),
        h(
          'div',
          { class: 'trio' },
          field(
            'Date',
            h('input', {
              type: 'date',
              name: 'on_date',
              required: true,
              value: i?.on_date ?? '',
              'data-first': !!a,
            }),
          ),
          field('Time', h('input', { type: 'time', name: 'at_time', value: i?.at_time ?? '' })),
          field(
            'Minutes',
            h('input', { type: 'number', name: 'minutes', min: 5, max: 600, value: i?.minutes ?? 45 }),
          ),
        ),
        h(
          'div',
          { class: 'pair' },
          field('Kind', input('kind', { list: 'kinds', value: i?.kind ?? '', placeholder: 'Phone screen' })),
          field('Who you will talk to', input('who', { value: i?.who ?? '' })),
        ),
        field('Video link, phone number or address', input('place', { value: i?.place ?? '' })),
        field('Notes', h('textarea', { name: 'note', rows: 3, value: i?.note ?? '' })),
        h(
          'datalist',
          { id: 'kinds' },
          KINDS.map((k) => h('option', { value: k })),
        ),
      ],
      i ? 'Save interview' : 'Add interview',
      async (x) => {
        await api(`/api/interview${i ? `/${i.id}` : ''}`, {
          ...x,
          num: Number(num ?? x.num),
          minutes: Number(x.minutes) || 45,
          kind: x.kind || 'Interview',
        });
        close();
        toast(i ? 'Interview saved' : 'Interview added');
        await app.load(true);
        if ($('#sheet').open) openApp(Number(num ?? x.num));
      },
      i
        ? [
            h(
              'button',
              {
                class: 'link bad',
                type: 'button',
                onclick: async () => {
                  if (await change(`/api/interview/${i.id}`, { remove: true }, 'Interview removed')) {
                    close();
                    if ($('#sheet').open) openApp(i.num);
                  }
                },
              },
              'Remove interview',
            ),
          ]
        : [],
    ),
  );
}

export function saveJob() {
  modal(
    'Save a job for later',
    form(
      [
        paste({}),
        h(
          'div',
          { class: 'pair' },
          field('Company', input('company', { required: true })),
          field('Job title', input('role', { required: true })),
        ),
        h(
          'div',
          { class: 'pair' },
          field('Place', input('location')),
          field('Pay', input('pay', { placeholder: '$130,000 - $150,000' })),
        ),
        field('Why it is worth a look', input('note')),
      ],
      'Save job',
      async (x) => {
        await api('/api/lead', x).catch((e) => {
          throw new Error(e.message.replace(/^needs/, 'The link needs to be'));
        });
        close();
        toast('Job saved');
        await app.load(true);
      },
    ),
  );
}
export function addTask() {
  modal(
    'Add a task',
    form(
      [
        field('What to do', input('title', { required: true, 'data-first': true })),
        h(
          'div',
          { class: 'pair' },
          field('Due', h('input', { type: 'date', name: 'due' })),
          field('Link', h('input', { type: 'url', name: 'url', placeholder: 'https://' })),
        ),
        field('Details', h('textarea', { name: 'detail', rows: 3 })),
      ],
      'Add task',
      async (x) => {
        await api('/api/task', { ...x, due: x.due || null });
        close();
        toast('Task added');
        await app.load(true);
      },
    ),
  );
}
export function addPerson() {
  modal(
    'Add a person you contacted',
    form(
      [
        h(
          'div',
          { class: 'pair' },
          field(
            'Name and job',
            input('person', { required: true, placeholder: 'Alex Rivera, recruiter', 'data-first': true }),
          ),
          field('Company', input('org', { required: true, list: 'known-companies' })),
        ),
        h(
          'div',
          { class: 'trio' },
          field(
            'Channel',
            select(
              [
                ['LinkedIn', 'LinkedIn'],
                ['Email', 'Email'],
                ['Phone', 'Phone'],
                ['In person', 'In person'],
              ],
              'LinkedIn',
              { name: 'channel' },
            ),
          ),
          field(
            'Status',
            select(
              [
                ['sent', 'Sent'],
                ['draft', 'Draft'],
                ['scheduled', 'Going out'],
                ['replied', 'They answered'],
              ],
              'sent',
              { name: 'status' },
            ),
          ),
          field('Date', h('input', { type: 'date', name: 'on_date', value: app.S.today })),
        ),
        field('Email address or profile link', input('contact')),
        field('Message', h('textarea', { name: 'message', rows: 4 })),
        known('known-companies', 'company'),
      ],
      'Add person',
      async (x) => {
        const key = x.org.trim().toLowerCase(),
          a = app.S.applications.find((y) => y.company.toLowerCase() === key);
        await api('/api/outreach', { ...x, on_date: x.on_date || null, num: a?.num ?? null });
        close();
        toast('Saved');
        await app.load(true);
      },
    ),
  );
}

export function importSheet() {
  const body = h('div', { class: 'form' });
  const file = h('input', {
    type: 'file',
    accept: '.csv,.tsv,text/csv',
    'data-first': true,
    onchange: async (e) => {
      const f = e.target.files[0];
      if (f) columns(parseCsv(await f.text()));
    },
  });
  body.append(
    h('p', null, 'In Excel or Google Sheets, download your sheet as CSV. Then choose the file here.'),
    field('CSV file', file),
    h(
      'p',
      { class: 'soft small' },
      'Rows that are already on the board are left out. Nothing is changed until you press Import.',
    ),
  );
  modal('Import a spreadsheet', body, { wide: true });

  function columns({ headers, rows }) {
    if (!rows.length) return toast('That file has no rows under its first line.');
    const map = guessColumns(headers),
      preview = h('div', { class: 'scroll' }),
      button = h('button', { class: 'btn main' });
    let dayFirst = null; // null until the person says otherwise
    const reading = h('div');
    const isDayFirst = () => dayFirst ?? dayComesFirst(pickRows(rows, map).map((r) => r.date));
    // Shown as the board will understand it, not as it was typed, so a wrong guess is visible before anything is saved.
    const seen = (k, v) => {
      if (k === 'date') {
        const d = importDate(v, isDayFirst());
        return d
          ? fmt(d, { year: 'numeric', month: 'short', day: 'numeric' })
          : v
            ? `Cannot read "${v}"`
            : 'Today';
      }
      return k === 'status' ? (STAGE[importStage(v)] ?? 'Left out') : v;
    };
    const words = (picked) => {
      const kinds = Object.entries(
        Object.groupBy(
          picked.filter((r) => r.status),
          (r) => r.status.trim(),
        ),
      );
      return (
        kinds.length > 0 &&
        h(
          'details',
          { class: 'more' },
          h('summary', null, 'See how your status words are read'),
          h(
            'ul',
            null,
            kinds
              .slice(0, 40)
              .map(([t, xs]) =>
                h(
                  'li',
                  null,
                  `"${t}" becomes `,
                  h('strong', null, STAGE[importStage(t)] ?? 'left out, not applied yet'),
                  h('span', { class: 'soft' }, `, ${pl(xs.length, 'row')}`),
                ),
              ),
          ),
        )
      );
    };
    const draw = () => {
      const picked = pickRows(rows, map),
        used = FIELDS.filter(([k]) => map[k] >= 0);
      preview.replaceChildren(
        h(
          'table',
          null,
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              used.map(([, t]) => h('th', null, t)),
            ),
          ),
          h(
            'tbody',
            null,
            picked.slice(0, 4).map((r) =>
              h(
                'tr',
                null,
                used.map(([k]) => h('td', { class: 'clip' }, seen(k, r[k]))),
              ),
            ),
          ),
        ),
      );
      reading.replaceChildren(
        ...[
          map.date >= 0 &&
            h(
              'label',
              { class: 'check' },
              h('input', {
                type: 'checkbox',
                checked: isDayFirst(),
                onchange: (e) => {
                  dayFirst = e.target.checked;
                  draw();
                },
              }),
              h('span', null, 'In my dates, the day comes before the month'),
            ),
          words(picked),
        ].filter(Boolean),
      );
      button.disabled = map.company < 0 || map.role < 0;
      button.textContent = button.disabled
        ? 'Choose company and job title'
        : `Import ${pl(rows.length, 'row')}`;
    };
    button.onclick = async () => {
      button.disabled = true;
      try {
        const r = await api('/api/import', { rows: pickRows(rows, map), dayFirst: isDayFirst() });
        await app.load(true);
        const why = Object.entries(Object.groupBy(r.skipped, (x) => x.why));
        body.replaceChildren(
          h('p', { class: 'strong' }, `${pl(r.added, 'application')} added.`),
          why.length
            ? h(
                'div',
                null,
                h('p', null, `${pl(r.skipped.length, 'row')} left out:`),
                h(
                  'ul',
                  null,
                  why.map(([t, xs]) =>
                    h(
                      'li',
                      null,
                      `${t} `,
                      h(
                        'span',
                        { class: 'soft' },
                        `Row ${xs
                          .slice(0, 12)
                          .map((x) => x.row)
                          .join(', ')}${xs.length > 12 ? ' and more' : ''}`,
                      ),
                    ),
                  ),
                ),
              )
            : null,
          h(
            'div',
            { class: 'form-end' },
            h(
              'button',
              {
                class: 'btn main',
                onclick: () => {
                  close();
                  go('/today');
                },
              },
              'See the board',
            ),
          ),
        );
      } catch (e) {
        toast(e.message);
        draw();
      }
    };
    body.replaceChildren(
      h('p', null, 'Check that each column landed in the right place.'),
      h(
        'div',
        { class: 'map' },
        FIELDS.map(([k, t]) =>
          field(
            t,
            select(
              [['-1', 'Not in my sheet'], ...headers.map((x, i) => [String(i), x || `Column ${i + 1}`])],
              String(map[k]),
              {
                onchange: (e) => {
                  map[k] = Number(e.target.value);
                  draw();
                },
              },
            ),
          ),
        ),
      ),
      preview,
      reading,
      h('div', { class: 'form-end' }, button),
    );
    draw();
  }
}
