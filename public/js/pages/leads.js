import { app, h, head, empty, pl, clock, out, act, toast, copyButton, change, mono } from '../ui.js';
import { addApplication, saveJob } from '../forms.js';

const GPT_TASK = (link) => `Find new jobs for me and send them to my board.

1. Use my Huntboard leads tools. Call get_search_brief, then list_applications.
2. Search the web for jobs that fit the brief and were posted in the last 3 days. Open each posting to make sure it is still open.
3. Prefer the link on the company's own site (Greenhouse, Ashby, Lever, Workday and similar), not LinkedIn or Indeed.
4. Call check_jobs, then call add_leads with only the new ones. Send at most 15, best first.
5. Tell me what you sent, in one line per job.

If the Huntboard tools are not available, read ${link}?view=jobs instead, and list the new jobs with their links so I can forward them.`;

function row(l) {
  const name = [l.company, l.role].filter(Boolean).join(': ') || new URL(l.url).hostname;
  return h(
    'li',
    null,
    mono(l.company || name),
    h(
      'div',
      { class: 'grow' },
      h('div', { class: 'strong pv' }, name),
      h(
        'div',
        { class: 'small' },
        [l.location, l.pay, l.posted && `posted ${l.posted}`].filter(Boolean).join(', '),
      ),
      (l.why || l.note) && h('div', { class: 'small' }, l.why || l.note),
      h(
        'div',
        { class: 'small links' },
        out(l.url, 'Open the posting'),
        h(
          'span',
          { class: 'soft' },
          `${l.source === 'you' ? 'Saved by you' : `From ${l.source}`}, ${clock(l.received)}`,
        ),
      ),
    ),
    h(
      'div',
      { class: 'acts setup-only' },
      l.state === 'new'
        ? [
            h(
              'button',
              {
                class: 'btn',
                onclick: act(`/api/lead/${l.id}`, { state: 'skipped', why: 'You skipped it.' }, 'Skipped'),
              },
              'Skip',
            ),
            h(
              'button',
              {
                class: 'btn main',
                onclick: () =>
                  addApplication({
                    lead: l.id,
                    company: l.company,
                    role: l.role,
                    location: l.location,
                    url: l.url,
                  }),
              },
              'I applied',
            ),
          ]
        : l.state === 'skipped'
          ? h(
              'button',
              { class: 'btn', onclick: act(`/api/lead/${l.id}`, { state: 'new' }, 'Moved back') },
              'Move back',
            )
          : null,
    ),
  );
}

function chatgpt() {
  const i = app.S.inbox;
  if (!i) return null;
  const check = async () => {
    const r = await change('/api/leads/check', {});
    if (r) toast(r.problems.length ? r.problems.join(' ') : pl(r.added, 'new job'));
  };
  return h(
    'details',
    { class: 'panel setup-only' },
    h('summary', null, 'Let ChatGPT find jobs for you'),
    i.link
      ? [
          h(
            'p',
            null,
            'In ChatGPT on the web, open Plugins, select the plus button, then Add custom MCP server. Paste this link and choose No authentication.',
          ),
          copyButton('Copy private link', i.link),
          h(
            'p',
            { class: 'soft small' },
            'Anyone with this link can see which jobs you applied to and add jobs. They cannot see your answers, notes, contacts or resume, and cannot change anything else.',
          ),
          h('p', null, 'Then make a scheduled task in ChatGPT with this text:'),
          h('pre', null, GPT_TASK('(your private link)')),
          copyButton('Copy task text', GPT_TASK(i.link)),
          h('p', null, h('button', { class: 'btn', onclick: check }, 'Check for new jobs now')),
          h(
            'p',
            { class: 'soft small' },
            i.error
              ? `The last check had a problem. ${i.error}`
              : i.at
                ? `Last checked ${clock(i.at)}. It checks every hour.`
                : 'Not checked yet.',
          ),
        ]
      : h(
          'p',
          null,
          'First set up the online copy, then run "huntboard leads setup" and "huntboard online publish" in your job search folder. The README explains each step.',
        ),
  );
}

export function leads() {
  const S = app.S,
    xs = S.leads ?? [],
    of = (s) => xs.filter((l) => l.state === s),
    fresh = of('new');
  const add = h('button', { class: 'btn main setup-only', onclick: saveJob }, 'Save a job');
  return [
    head(
      fresh.length ? `${pl(fresh.length, 'job')} to look at` : 'Saved jobs',
      'Jobs you want to come back to, and jobs an assistant found for you.',
      xs.length ? add : null,
    ),
    fresh.length
      ? h('section', null, h('ul', { class: 'list sheetlist' }, fresh.map(row)))
      : empty(
          xs.length ? 'You looked at everything' : 'Nothing saved yet',
          'Found a job but not ready to apply? Save the link here so it does not get lost.',
          xs.length ? null : add,
        ),
    [
      ['applied', 'Applied'],
      ['skipped', 'Skipped'],
    ].map(([s, t]) =>
      of(s).length
        ? h(
            'details',
            { class: 'group' },
            h('summary', null, `${t}: ${of(s).length}`),
            h('ul', { class: 'list' }, of(s).map(row)),
          )
        : null,
    ),
    chatgpt(),
    S.telegram?.connected &&
      h(
        'p',
        { class: 'soft' },
        `You can also send a job link to @${S.telegram.bot} on Telegram. It is added here.`,
      ),
  ];
}
