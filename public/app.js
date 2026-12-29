const $ = (s) => document.querySelector(s);
// Builds elements from data. Text always goes in as text, so nothing in a job posting or email can run as code.
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && !k.includes('-') && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return e;
}
const STAGE = { submitted: 'Waiting', assessment: 'Test to take', moving: 'Moving forward', interview: 'Interview', offer: 'Offer', rejected: 'Rejected', closed: 'Closed', duplicate: 'Duplicate' };
const GO = ['assessment', 'moving', 'interview', 'offer'], SHUT = ['rejected', 'closed', 'duplicate'];
const look = (s) => (GO.includes(s) ? 'go' : SHUT.includes(s) ? 'shut' : 'open');
const pl = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const day = (iso) => new Date(iso + 'T12:00');
const fmt = (iso, o = { month: 'short', day: 'numeric' }) => (iso ? day(iso).toLocaleDateString(undefined, o) : '');
const diff = (a, b) => Math.round((day(a) - day(b)) / 864e5);
const clock = (ms) => new Date(ms).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const pv = (t) => h('span', { class: 'pv' }, t);
const safeUrl = (u) => (/^https?:\/\//.test(u ?? '') ? u : null);
const out = (u, t) => safeUrl(u) && h('a', { href: u, target: '_blank', rel: 'noreferrer' }, t);
let S, draft = null;

// The online demo is plain files with no server behind it, so it can be read but not changed.
const STATIC = !!document.querySelector('meta[name=board][content=static]');
const LOCKED = !!document.querySelector('meta[name=board][content=locked]');
const box = LOCKED && await import('./unlock.js');
if (LOCKED) document.documentElement.classList.add('ro');
async function api(path, data) {
  if (LOCKED) {
    if (data) throw new Error('This online copy is for reading. Make changes on your Mac.');
    if (path === '/api/state') return box.open('state');
    const n = path.split('/').pop(); return (await box.open(`apps-${Math.floor(n / 50)}`))[n];
  }
  if (STATIC && data) throw new Error('This is a read-only demo. Changes work on your own board.');
  if (STATIC) path = path.replace('/api/', 'data/') + '.json';
  const r = await fetch(path, data && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}
let tt;
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 4500); };
const act = (path, data, msg) => async () => { try { await api(path, data); toast(msg); await load(); } catch (e) { toast(e.message); } };

const stage = (s, text) => h('span', { class: 'stage' }, h('i', { class: `m ${look(s)}` }), text ?? STAGE[s]);
const dueText = (d) => { const n = diff(d, S.today); return n < 0 ? `${pl(-n, 'day')} late` : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : fmt(d, { weekday: 'short', month: 'short', day: 'numeric' }); };
const goto = (hash) => { location.hash = hash; };
const appLink = (a, text) => h('button', { class: 'link pv', onclick: () => openApp(a.num) }, text ?? a.company);
const openTasks = () => S.tasks.filter((t) => t.state === 'open');

// Small, safe markdown reader for the saved files.
function doc(text) {
  const box = h('div', { class: 'doc' }); let ul = null;
  const inline = (s) => s.split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)>\]]+)/).map((p) => (p.startsWith('**') ? h('strong', null, p.slice(2, -2)) : /^https?:/.test(p) ? out(p, p) : p));
  for (const l of text.split('\n')) {
    const li = l.match(/^\s*[-*•] (.*)/);
    if (li) { if (!ul) box.append(ul = h('ul')); ul.append(h('li', null, inline(li[1]))); continue; }
    ul = null;
    if (!l.trim()) continue;
    const hd = l.match(/^#+ (.*)/);
    box.append(hd ? h('h3', null, inline(hd[1])) : h('p', null, inline(l.replace(/^> ?/, ''))));
  }
  return box;
}

const PAGES = { today: ['Today', today], applications: ['Applications', applications], needs: ['Needs you', needs], leads: ['Leads', leads], outreach: ['Outreach', outreach], contracts: ['Contracts', contracts], companies: ['Companies', companies], insights: ['Insights', insights], schedule: ['Schedule', schedule], setup: ['AI setup', setup] };
const route = () => { const [p, q] = location.hash.replace(/^#\/?/, '').split('?'); return { page: PAGES[p] ? p : 'today', q: new URLSearchParams(q) }; };

function side() {
  const cur = route().page, counts = { needs: openTasks().length, leads: (S.leads ?? []).filter((l) => l.state === 'new').length, applications: S.applications.length };
  const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const priv = document.documentElement.classList.contains('private');
  $('#side').replaceChildren(h('div', { class: 'brand' }, 'Huntboard'),
    h('nav', { 'aria-label': 'Pages' }, Object.entries(PAGES).filter(([k]) => !(LOCKED && k === 'setup')).filter(([k]) => k !== 'contracts' || S.applications.some((a) => a.track === 'contract')).map(([k, [t]]) => h('a', { href: `#/${k}`, 'aria-current': k === cur ? 'page' : null }, t, counts[k] ? h('b', null, counts[k]) : null))),
    h('div', { class: 'foot' },
      h('button', { onclick: () => { document.documentElement.classList.toggle('private'); localStorage.setItem('private', priv ? '0' : '1'); side(); } }, priv ? 'Show names' : 'Hide names'),
      LOCKED && h('button', { onclick: async () => { await box.forget(); location.reload(); } }, 'Lock'),
      h('button', { onclick: () => { document.documentElement.dataset.theme = dark ? 'light' : 'dark'; localStorage.setItem('theme', dark ? 'light' : 'dark'); side(); } }, dark ? 'Light colors' : 'Dark colors')));
}
function head(title, text, search = true) {
  return h('div', { class: 'top' }, h('div', null, h('h1', null, title), text && h('p', null, text)),
    search && h('form', { class: 'find', onsubmit: (e) => { e.preventDefault(); goto(`/applications?q=${encodeURIComponent(e.target.q.value)}`); } }, h('input', { type: 'search', name: 'q', id: 'find', placeholder: 'Who is calling? Type a company', 'aria-label': 'Find an application by company, role or place' })));
}

function field() {
  const byDay = new Map();
  for (const a of [...S.applications].reverse()) byDay.set(a.date, [...(byDay.get(a.date) ?? []), a]);
  const tip = $('#tip'); let only = null;
  const box = h('div', { class: 'field', tabindex: 0, role: 'group', 'aria-label': 'Every application, one square each, by day' }, h('div', { class: 'days' }, [...byDay].map(([d, apps], i, all) => h('div', { class: 'day' },
    h('div', { class: 'sq' }, apps.map((a) => h('button', { class: `m ${look(a.stage)}`, tabindex: -1, 'data-num': a.num, 'aria-label': `${a.company}, ${a.role}, ${STAGE[a.stage]}` }))),
    h('time', null, i === 0 || d.slice(0, 7) !== all[i - 1][0].slice(0, 7) ? fmt(d) : String(day(d).getDate()))))));
  box.onclick = (e) => { const n = e.target.dataset?.num; if (n) openApp(Number(n)); };
  box.onmousemove = (e) => {
    const a = e.target.dataset?.num && S.applications.find((x) => x.num === Number(e.target.dataset.num));
    if (!a) { tip.style.display = 'none'; return; }
    tip.replaceChildren(h('div', { class: 'strong pv' }, a.company), h('div', null, a.role), h('div', null, `${STAGE[a.stage]}, sent ${fmt(a.date)}`));
    tip.style.display = 'block'; tip.style.left = `${Math.min(e.clientX + 14, innerWidth - 310)}px`; tip.style.top = `${Math.min(e.clientY + 14, innerHeight - 90)}px`;
  };
  box.onmouseleave = () => { tip.style.display = 'none'; };
  const count = (k) => S.applications.filter((a) => look(a.stage) === k).length;
  const key = [['open', 'Waiting for an answer'], ['go', 'Moving forward'], ['shut', 'Rejected or closed']].map(([k, t]) => h('button', { 'aria-pressed': 'false', onclick: (e) => {
    only = only === k ? null : k;
    for (const b of key) b.setAttribute('aria-pressed', String(b === e.currentTarget && !!only));
    for (const m of box.querySelectorAll('.m')) m.classList.toggle('dim', !!only && !m.classList.contains(only));
  } }, h('i', { class: `m ${k}` }), `${t}: ${count(k)}`));
  requestAnimationFrame(() => { box.scrollLeft = box.scrollWidth; });
  return h('div', null, box, h('div', { class: 'legend' }, key));
}

function taskItem(t) {
  const a = t.num && S.applications.find((x) => x.num === t.num);
  return h('li', null, h('div', null, h('div', { class: 'strong' }, pv(t.title)), t.detail && h('div', { class: 'soft small pv' }, t.detail),
    h('div', { class: 'small' }, t.due && h('span', { class: `due${t.due < S.today ? ' late' : ''}` }, dueText(t.due), '  '), out(t.url, 'Open link'), t.url && a ? '  ' : null, a && appLink(a, `See what was sent to ${a.company}`))),
    h('div', { class: 'acts' }, t.state === 'open' ? [h('button', { class: 'btn', onclick: act(`/api/task/${t.id}`, { state: 'done' }, 'Marked done') }, 'Done'), h('button', { class: 'btn', onclick: act(`/api/task/${t.id}`, { state: 'dismissed' }, 'Dismissed') }, 'Dismiss')]
      : h('button', { class: 'btn', onclick: act(`/api/task/${t.id}`, { state: 'open' }, 'Reopened') }, 'Reopen')));
}

function today() {
  const n = (f) => S.applications.filter(f).length, tasks = openTasks();
  const iv = n((a) => a.stage === 'interview'), offers = n((a) => a.stage === 'offer'), wait = n((a) => a.stage === 'submitted'), sent = n((a) => a.date === S.today);
  const first = offers ? `You have ${pl(offers, 'offer')}.` : iv ? `You have ${pl(iv, 'interview')}.` : 'No interviews yet.';
  const soon = [...tasks.filter((t) => t.due).map((t) => ({ d: t.due, t: t.title, s: null })),
    ...S.outreach.filter((o) => o.status === 'scheduled' && o.on_date >= S.today).map((o) => ({ d: o.on_date, t: `Email goes out to ${o.org}`, s: o.role }))]
    .sort((a, b) => a.d.localeCompare(b.d));
  const grouped = Object.values(Object.groupBy(soon, (x) => (x.s !== null ? `${x.d}mail` : `${x.d}${x.t}`))).map((g) => (g.length > 1 ? { d: g[0].d, t: `${g.length} emails go out`, s: g.map((x) => x.t.replace('Email goes out to ', '')).join(', ') } : g[0]));
  const r = S.replies.at(-1), sc = S.schedule, running = sc?.history.find((x) => x.state === 'running');
  return [head(`${first} ${pl(wait, 'application')} still waiting, ${pl(tasks.length, 'thing')} ${tasks.length === 1 ? 'needs' : 'need'} you.`,
    `${fmt(S.today, { weekday: 'long', month: 'long', day: 'numeric' })}. ${pl(sent, 'application')} sent today, ${S.applications.length} in total.${sc?.next ? ` Next run: ${sc.next.name}, ${clock(sc.next.at)}.` : ''}`),
    running && h('div', { class: 'banner' }, `${running.name} run is going since ${clock(running.started)}. Up to ${running.target} applications.`, h('a', { href: '#/schedule' }, 'See the run')),
    S.publishedAt && h('p', { class: 'soft small', style: 'margin:-14px 0 18px' }, `Copied from your Mac ${clock(S.publishedAt)}.`),
    S.progress.length ? h('div', { class: 'banner' }, h('span', null, 'In progress: ', pv(S.progress.map((p) => `${p.company} (${p.step}, ${p.agent})`).join('; ')))) : null,
    h('section', null, field()),
    (() => { const last = sc?.history.find((x) => x.state !== 'running'); if (!last) return sc && h('section', { class: 'panel' }, h('h2', null, 'Latest report'), h('p', { class: 'soft' }, running ? `The first run started ${clock(running.started)} and is still going. Its report will appear here when it ends.` : 'No run has finished yet. The report from each run will appear here.')); return h('section', { class: 'panel' }, h('h2', null, 'Latest report'), h('p', null, runTitle(last)), last.summary && h('p', { class: 'strong' }, `${pl(last.summary.rejected.length, 'new rejection')}, ${last.summary.progress.length} moved forward, ${pl(last.summary.followUps.length, 'follow-up')} due, ${pl(last.summary.tasks.length, 'thing')} for you.`), h('details', null, h('summary', null, 'Read the report'), runReport(last))); })(),
    h('div', { class: 'two' },
      h('section', null, h('div', { class: 'row-h' }, h('h2', null, 'Needs you'), h('a', { href: '#/needs' }, 'See all')), tasks.length ? h('ul', { class: 'list' }, tasks.slice(0, 6).map(taskItem)) : h('p', { class: 'empty' }, 'Nothing needs you right now.')),
      h('div', null,
        h('section', null, h('h2', null, 'Coming up'), grouped.length ? h('ul', { class: 'list' }, grouped.slice(0, 8).map((x) => h('li', null, h('div', { class: 'when' }, dueText(x.d)), h('div', { class: 'grow pv' }, x.t, x.s && h('div', { class: 'soft small' }, x.s))))) : h('p', { class: 'empty' }, 'No dates ahead. Tasks with a due date and scheduled emails show up here.')),
        r && h('section', null, h('h2', null, `Last reply check, ${fmt(r.date)}`), h('div', { class: 'small pv' }, doc(r.text))),
        S.events.length ? h('section', null, h('h2', null, 'Latest changes'), h('ul', { class: 'list' }, S.events.filter((e) => e.actor !== 'import').slice(0, 6).map((e) => h('li', null, h('div', { class: 'grow small' }, pv(e.text), h('div', { class: 'soft' }, `${clock(e.at)}, ${e.actor}`)))))) : null))];
}

const sel = (name, label, opts, cur, on) => h('label', null, label, h('select', { name, onchange: (e) => on(e.target.value) }, h('option', { value: '' }, 'All'), opts.map(([v, t]) => h('option', { value: v, selected: v === cur }, t))));
const quiet = (a) => a.stage === 'submitted' && diff(S.today, a.date) >= S.config.quietAfterDays;
function applications() {
  const { q } = route(); const f = Object.fromEntries(q); const place = { home: S.config.homeLabel, remote: 'Remote', relocate: 'Needs a move' };
  const set = (k, v) => { v ? q.set(k, v) : q.delete(k); history.replaceState(null, '', `#/applications?${q}`); f[k] = v; rows(); };
  const tb = h('tbody'), count = h('span', { class: 'count', role: 'status' }); let shown = [];
  const VAL = { sent: (a) => a.num, company: (a) => a.company.toLowerCase(), place: (a) => a.location.toLowerCase(), status: (a) => Object.keys(STAGE).indexOf(a.stage) };
  function rows() {
    const words = (f.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    shown = S.applications.filter((a) => words.every((w) => `#${a.num} ${a.company} ${a.role} ${a.location} ${a.via} ${a.status} ${a.note ?? ''}`.toLowerCase().includes(w))
      && (!f.stage || (f.stage === 'quiet' ? quiet(a) : f.stage === 'go' ? GO.includes(a.stage) : a.stage === f.stage)) && ['place', 'source', 'track', 'level'].every((k) => !f[k] || a[k] === f[k]));
    const [key, dir] = (f.sort || 'sent-').match(/([a-z]+)(-?)/).slice(1); const v = VAL[key] ?? VAL.sent;
    shown.sort((a, b) => (v(a) < v(b) ? -1 : v(a) > v(b) ? 1 : b.num - a.num) * (dir ? -1 : 1));
    count.textContent = `${shown.length} of ${S.applications.length}`;
    tb.replaceChildren(...shown.map((a) => h('tr', { class: 'tap', onclick: (e) => { if (!e.target.closest('button')) openApp(a.num); } }, h('td', null, appLink(a), h('div', { class: 'small' }, a.role)), h('td', { class: 'hide-s' }, a.location), h('td', { class: 'hide-s nowrap' }, a.source), h('td', { class: 'nowrap' }, fmt(a.date), h('div', { class: 'soft small' }, `#${a.num}`)), h('td', null, stage(a.stage, a.stage === 'submitted' ? (quiet(a) ? `Quiet for ${diff(S.today, a.date)} days` : 'Waiting') : null), GO.includes(a.stage) || SHUT.includes(a.stage) ? h('div', { class: 'soft small' }, a.decided_on ? fmt(a.decided_on) : a.status) : null))));
    if (!shown.length) tb.append(h('tr', null, h('td', { colSpan: 5, class: 'soft' }, 'No application matches. Clear a filter or try a shorter word.')));
  }
  const th = (k, t, c) => h('th', { class: c }, h('button', { onclick: () => set('sort', f.sort === k ? `${k}-` : k) }, t));
  const csv = () => { const c = (v) => { let t = String(v ?? ''); if (/^[=+@-]/.test(t)) t = `'${t}`; return `"${t.replace(/"/g, '""')}"`; }; const keys = ['num', 'date', 'company', 'role', 'location', 'source', 'status'];
    const a = h('a', { href: URL.createObjectURL(new Blob([[keys.join(','), ...shown.map((r) => keys.map((k) => c(r[k])).join(','))].join('\n')], { type: 'text/csv' })), download: `applications-${S.today}.csv` }); a.click(); URL.revokeObjectURL(a.href); };
  const src = [...new Set(S.applications.map((a) => a.source))].sort().map((x) => [x, x]);
  rows();
  return [head('Applications', 'Open one to see the exact answers, resume and job description that went with it.', false),
    h('div', { class: 'filters' }, h('label', { class: 'q' }, 'Search', h('input', { type: 'search', id: 'find', value: f.q ?? '', oninput: (e) => set('q', e.target.value) })),
      sel('stage', 'Status', [['go', 'Any progress'], ['quiet', `Quiet ${S.config.quietAfterDays}+ days`], ...Object.entries(STAGE)], f.stage, (v) => set('stage', v)), sel('place', 'Place', Object.entries(place), f.place, (v) => set('place', v)),
      sel('track', 'Type', [['fulltime', 'Full-time'], ['contract', 'Contract']], f.track, (v) => set('track', v)), sel('level', 'Level', [['Mid-level', 'Mid-level'], ['Senior', 'Senior']], f.level, (v) => set('level', v)), sel('source', 'Sent through', src, f.source, (v) => set('source', v)),
      count, h('button', { class: 'btn', onclick: csv }, 'Download list')),
    h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, th('company', 'Company and role'), th('place', 'Place', 'hide-s'), h('th', { class: 'hide-s' }, 'Sent through'), th('sent', 'Sent'), th('status', 'Status'))), tb))];
}

async function openApp(num) {
  let a; try { a = await api(`/api/application/${num}`); } catch (e) { return toast(e.message); }
  $('#tip').style.display = 'none';
  const pay = [...new Set((a.jd.match(/\$\s?\d{2,3}(?:,\d{3}|(?:\.\d+)?\s?[kK])?(?:\.\d\d)?(?:\s*(?:-|–|—|to)\s*\$?\s?\d{2,3}(?:,\d{3}|(?:\.\d+)?\s?[kK])?(?:\.\d\d)?)?/g) ?? []).filter((x) => /[,kK]|-|–|—|to/.test(x)))].slice(0, 3).join('; ');
  const link = a.sent.match(/https?:\/\/[^\s)>\]]+/)?.[0]; const d = $('#sheet'); const pane = h('div');
  const fact = (k, v) => v && [h('dt', null, k), h('dd', null, v)];
  const tabs = { Answers: () => (a.sent ? doc(a.sent) : h('p', { class: 'empty' }, 'The answers for this one were not saved.')), 'Job description': () => (a.jd ? doc(a.jd) : h('p', { class: 'empty' }, 'The job description was not saved.')),
    'Resume sent': () => (a.hasResume ? h('iframe', { src: `/resume/${num}.pdf`, title: 'Resume that was sent' }) : h('p', { class: 'empty' }, LOCKED ? 'Resume files stay on your Mac.' : 'No resume file was saved.')), ...(a.cover && { 'Cover letter': () => doc(a.cover) }),
    Notes: () => { const t = h('textarea', { value: a.note ?? '', 'aria-label': 'Your notes', placeholder: 'What the recruiter said, questions to ask, pay discussed' }); return h('div', null, t, h('p', { style: 'margin-top:8px' }, h('button', { class: 'btn main', onclick: async () => { try { await api(`/api/application/${num}`, { note: t.value }); a.note = t.value; toast('Note saved'); load(); } catch (e) { toast(e.message); } } }, 'Save note'))); } };
  const bar = h('div', { class: 'tabs', role: 'tablist' }, Object.keys(tabs).map((k) => h('button', { role: 'tab', onclick: () => show(k) }, k)));
  const show = (k) => { for (const b of bar.children) b.setAttribute('aria-selected', String(b.textContent === k)); pane.replaceChildren(tabs[k]()); };
  show('Answers');
  const st = h('select', { name: 'stage' }, Object.entries(STAGE).map(([v, t]) => h('option', { value: v, selected: v === a.stage }, t)));
  const dt = h('input', { type: 'text', placeholder: 'Phone screen Tuesday 2 PM' });
  const save = async () => { try { await api(`/api/application/${num}`, { stage: st.value, detail: dt.value }); toast('Status saved'); await load(); openApp(num); } catch (e) { toast(e.message); } };
  const age = diff(S.today, a.date);
  d.replaceChildren(h('div', { class: 'sh' }, h('div', { class: 'row-h' }, h('div', null, h('h2', { class: 'pv' }, a.company), h('p', null, a.role)), h('button', { class: 'btn', onclick: () => d.close() }, 'Close')),
    h('dl', { class: 'facts' }, fact('Status', stage(a.stage, a.status)), fact('Sent', `${fmt(a.date, { weekday: 'long', month: 'long', day: 'numeric' })}, ${age === 0 ? 'today' : `${pl(age, 'day')} ago`}`), fact('Place', a.location), fact('Pay in the posting', pay), fact('Rate', a.rate), fact('Client, or what is known', a.client), fact('Contract note', a.contract_note), fact('Sent through', a.via), fact('Posting', link && out(link, 'Open the posting')),
      a.siblings.length ? fact('Also applied here', a.siblings.slice(0, 8).map((s) => h('div', null, appLink(s, s.role), ` ${STAGE[s.stage].toLowerCase()}, ${fmt(s.date)}`))) : null, a.outreach.length ? fact('People contacted', a.outreach.map((o) => h('div', { class: 'pv' }, `${o.person} (${o.status})`))) : null),
    h('div', { class: 'edit' }, h('label', null, 'Change status', st), h('label', null, 'Detail (optional)', dt), h('button', { class: 'btn main', onclick: save }, 'Save status')), bar, pane));
  if (!d.open) d.showModal(); d.scrollTop = 0;
}

function needs() {
  const kinds = { waiting: ['Stopped, waiting for you', 'Filled in part way, then stopped at a password, a CAPTCHA, an essay or a legal question. Older postings may have closed, so check before finishing one.'], held: ['Held on purpose', 'Ready but not sent, usually because of a company limit.'], prepared: ['Prepared, no reason recorded', 'A folder exists but there is no record that it was sent.'], skipped: ['Skipped', 'Looked at and turned down.'] };
  const done = S.tasks.filter((t) => t.state !== 'open'), tasks = openTasks();
  return [head(tasks.length ? `${pl(tasks.length, 'thing')} only you can do` : 'Nothing needs you right now', 'Tests, calls, sign-ins and answers your assistant cannot give for you.'),
    h('section', null, h('ul', { class: 'list' }, tasks.map(taskItem))),
    h('section', null, h('h2', null, 'Applications that were never sent'), Object.entries(kinds).map(([k, [t, why]]) => { const xs = S.setAside.filter((x) => x.kind === k); return xs.length ? h('details', { style: 'margin:10px 0' }, h('summary', null, h('strong', null, `${t}: ${xs.length}`), h('span', { class: 'soft' }, ` ${why}`)), h('ul', { class: 'list', style: 'margin-top:8px' }, xs.map((x) => h('li', null, h('div', { class: 'when' }, fmt(x.date)), h('div', { class: 'grow' }, h('div', { class: 'strong pv', style: 'text-transform:capitalize' }, `${x.company.replace(/-/g, ' ')}: ${x.role}`), x.text ? h('details', { class: 'small' }, h('summary', null, 'Why it stopped'), h('div', { class: 'pv' }, doc(x.text))) : h('div', { class: 'soft small' }, x.title), out(x.url, 'Open link')))))) : null; })),
    done.length ? h('section', null, h('h2', null, 'Finished'), h('ul', { class: 'list' }, done.map(taskItem))) : null];
}

const GPT_TASK = (link) => `Find new jobs for me and send them to my board.

1. Use my Huntboard leads tools. Call get_search_brief, then list_applications.
2. Search the web for jobs that fit the brief and were posted in the last 3 days. Open each posting to make sure it is still open.
3. Prefer the link on the company's own site (Greenhouse, Ashby, Lever, Workday and similar), not LinkedIn or Indeed.
4. Call check_jobs, then call add_leads with only the new ones. Send at most 15, best first.
5. Tell me what you sent, in one line per job.

If the Huntboard tools are not available, read ${link}?view=jobs instead, and list the new jobs with their links so I can forward them.`;
function leads() {
  const xs = S.leads ?? [], G = [['new', 'Waiting to be reviewed'], ['applied', 'Applied'], ['skipped', 'Skipped']], n = xs.filter((l) => l.state === 'new').length, i = S.inbox;
  const copy = (label, t) => h('button', { class: 'btn', onclick: () => navigator.clipboard.writeText(t).then(() => toast('Copied'), () => toast('Could not copy. Select the text instead.')) }, label);
  return [head(n ? `${pl(n, 'job')} waiting to be reviewed` : 'No new leads', 'Jobs found by another assistant, such as ChatGPT. Your next run looks at these first and applies to the good ones.', false),
    G.map(([s, t]) => { const g = xs.filter((l) => l.state === s); const list = () => h('ul', { class: 'list' }, g.map((l) => h('li', null, h('div', { class: 'grow' }, h('div', { class: 'strong pv' }, [l.company, l.role].filter(Boolean).join(': ') || new URL(l.url).hostname), h('div', { class: 'small' }, [l.location, l.pay, l.posted && `posted ${l.posted}`].filter(Boolean).join(', ')), (l.why || l.note) && h('div', { class: 'small' }, l.why || l.note), h('div', { class: 'soft small' }, `From ${l.source}, ${clock(l.received)}. `, out(l.url, 'Open the job'))),
      h('div', { class: 'acts' }, s === 'new' ? h('button', { class: 'btn', onclick: act(`/api/lead/${l.id}`, { state: 'skipped', why: 'You skipped it.' }, 'Skipped') }, 'Skip') : s === 'skipped' ? h('button', { class: 'btn', onclick: act(`/api/lead/${l.id}`, { state: 'new' }, 'Moved back') }, 'Review it') : null))));
      return g.length ? h('section', null, s === 'new' ? [h('h2', null, `${t}: ${g.length}`), list()] : h('details', null, h('summary', null, h('strong', null, `${t}: ${g.length}`)), list())) : null; }),
    i && h('section', { class: 'setup-only' }, h('h2', null, 'Connect ChatGPT'), i.link ? [
      h('p', null, 'In ChatGPT on the web, open Plugins, select the plus button, then Add custom MCP server. Paste this link and choose No authentication.'),
      h('p', { style: 'margin:10px 0' }, copy('Copy private link', i.link)),
      h('p', { class: 'soft small' }, 'Anyone with this link can see which jobs you applied to and add leads. They cannot see your answers, notes, contacts or resume, and cannot change anything else.'),
      h('p', { style: 'margin-top:18px' }, 'Then make a scheduled task in ChatGPT with this text:'), h('pre', { style: 'white-space:pre-wrap' }, GPT_TASK('(your private link)')), copy('Copy task text', GPT_TASK(i.link)),
      h('p', { style: 'margin-top:18px' }, h('button', { class: 'btn main', onclick: async () => { try { const r = await api('/api/leads/check', {}); toast(r.problems.length ? r.problems.join(' ') : `${pl(r.added, 'new lead')}`); await load(); } catch (e) { toast(e.message); } } }, 'Check for new leads now')),
      h('p', { class: 'soft small' }, i.error ? `Last check had a problem. ${i.error}` : i.at ? `Last checked ${clock(i.at)}. It checks every hour.` : 'Not checked yet.')]
      : h('p', null, 'First set up the online copy, then run "huntboard leads setup" and "huntboard online publish" in your job search folder.')),
    S.telegram?.connected && h('p', { class: 'soft' }, `You can also send a job link to @${S.telegram.bot} on Telegram. It is added here.`)];
}

function outreach() {
  const G = [['replied', 'They answered'], ['scheduled', 'Going out'], ['sent', 'Sent, no answer yet'], ['draft', 'Drafts'], ['bounced', 'Did not arrive']]; const n = (s) => S.outreach.filter((o) => o.status === s).length;
  return [head(S.outreach.length ? `${pl(n('sent') + n('replied'), 'message')} sent, ${n('replied')} answered, ${n('scheduled')} going out` : 'No messages yet', 'People you wrote to directly: recruiters, managers and cold emails. This page records messages. It never sends them.'),
    G.map(([s, t]) => { const xs = S.outreach.filter((o) => o.status === s); if (s === 'scheduled') xs.reverse(); return xs.length ? h('section', null, h('h2', null, `${t}: ${xs.length}`), h('ul', { class: 'list' }, xs.map((o) => { const a = o.num && S.applications.find((x) => x.num === o.num); const old = s === 'sent' && o.on_date && diff(S.today, o.on_date) >= 7;
      return h('li', null, h('div', { class: 'when' }, fmt(o.on_date)), h('div', { class: 'grow' }, h('div', { class: 'strong pv' }, `${o.person}, ${o.org}`), h('div', { class: 'small pv' }, [o.role, o.channel, o.contact && !/^http/.test(o.contact) ? o.contact : null].filter(Boolean).join(', '), ' ', out(o.contact, 'Profile')), a && h('div', { class: 'small' }, appLink(a, 'See the application')), old && h('div', { class: 'small due' }, `No answer for ${diff(S.today, o.on_date)} days. One short follow-up is fair.`), o.message && h('details', { class: 'small' }, h('summary', null, 'Read the message'), h('div', { class: 'pv' }, doc(o.message))), o.reply && h('div', { class: 'small pv' }, h('strong', null, 'Answer: '), o.reply)),
        s === 'sent' || s === 'scheduled' ? h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: act(`/api/outreach/${o.id}`, { status: s === 'sent' ? 'replied' : 'sent' }, 'Saved') }, s === 'sent' ? 'They answered' : 'It was sent')) : null); }))) : null; })];
}

function contracts() {
  const xs = S.applications.filter((a) => a.track === 'contract');
  return [head(`${pl(xs.length, 'contract')} applied to`, 'Before an agency sends you to a client, check this list. Two agencies sending you to the same client can lose you the job.'),
    h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, ['Agency and role', 'Client, or what is known', 'Rate', 'Sent', 'Status'].map((t) => h('th', null, t)))), h('tbody', null, xs.map((a) => h('tr', { class: 'tap', onclick: (e) => { if (!e.target.closest('button')) openApp(a.num); } }, h('td', null, appLink(a), h('div', { class: 'small' }, a.role)), h('td', { class: 'pv' }, a.client || h('span', { class: 'soft' }, 'Not named')), h('td', null, a.rate && !/^DOE$/.test(a.rate) ? a.rate : h('span', { class: 'soft' }, 'Not posted')), h('td', { class: 'nowrap' }, fmt(a.date)), h('td', null, stage(a.stage)))))))];
}

function companies() {
  const caps = Object.fromEntries(Object.entries(S.config.companyCaps).map(([k, v]) => [k.toLowerCase(), v])), notes = Object.fromEntries(Object.entries(S.config.companyNotes).map(([k, v]) => [k.toLowerCase(), v]));
  const g = Object.entries(Object.groupBy(S.applications, (a) => a.company_key)).map(([k, xs]) => ({ k, xs, name: xs[0].company.replace(/\s*\(.*\)/, ''), open: xs.filter((a) => !SHUT.includes(a.stage)).length, cap: caps[k] ?? S.config.companyCap, note: notes[k] })).sort((a, b) => b.open / b.cap - a.open / a.cap || b.xs.length - a.xs.length);
  const full = g.filter((x) => x.open >= x.cap).length, tb = h('tbody');
  const draw = (q = '') => tb.replaceChildren(...g.filter((x) => x.name.toLowerCase().includes(q.toLowerCase())).map((x) => h('tr', null, h('td', null, h('a', { class: 'pv strong', href: `#/applications?q=${encodeURIComponent(x.name)}` }, x.name), x.note && h('div', { class: 'soft small' }, x.note)), h('td', { style: 'min-width:150px' }, h('div', { class: `meter${x.open >= x.cap ? ' full' : ''}` }, h('i', { style: `width:${Math.min(100, (x.open / x.cap) * 100)}%` }))), h('td', { class: 'nowrap' }, `${x.open} of ${x.cap}`, x.open >= x.cap ? h('strong', null, ' Full') : null), h('td', { class: 'num' }, x.xs.length), h('td', { class: 'num' }, x.xs.filter((a) => a.stage === 'rejected').length))));
  draw();
  return [head(`${pl(g.length, 'company', 'companies')}, ${full} at the limit`, `The limit is ${S.config.companyCap} active applications unless a company has its own. A rejection frees a place.`, false),
    h('div', { class: 'filters' }, h('label', { class: 'q' }, 'Find a company', h('input', { type: 'search', id: 'find', oninput: (e) => draw(e.target.value) }))),
    h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Company'), h('th', null, 'Active'), h('th'), h('th', { class: 'num' }, 'Sent'), h('th', { class: 'num' }, 'Rejected'))), tb))];
}

function insights() {
  const A = S.applications.filter((a) => a.stage !== 'duplicate'), old = A.filter((a) => diff(S.today, a.date) >= 7), place = { home: S.config.homeLabel, remote: 'Remote', relocate: 'Needs a move' };
  const days = A.filter((a) => a.stage === 'rejected' && a.decided_on).map((a) => diff(a.decided_on, a.date)).filter((x) => x >= 0).sort((a, b) => a - b), med = days[Math.floor(days.length / 2)];
  const group = (title, f) => { const g = Object.entries(Object.groupBy(old, f)).sort((a, b) => b[1].length - a[1].length), max = Math.max(1, ...g.map(([, x]) => x.length));
    return h('section', null, h('h2', null, title), h('div', { class: 'bars' }, g.map(([k, xs]) => { const c = { go: 0, open: 0, shut: 0 }; for (const a of xs) c[look(a.stage)]++; return h('div', { class: 'bar', title: `${k}: ${c.go} moving forward, ${c.open} waiting, ${c.shut} rejected or closed` }, h('span', null, k), h('div', { class: 'track' }, ['go', 'open', 'shut'].map((s) => c[s] ? h('i', { class: s, style: `width:${(c[s] / max) * 100}%` }) : null)), h('span', { class: 'small' }, `${c.go} forward, ${Math.round((c.shut / xs.length) * 100)}% no, of ${xs.length}`)); }))); };
  const wk = A.filter((a) => diff(S.today, a.date) < 7), mid = wk.length ? Math.round((wk.filter((a) => a.level === 'Mid-level').length / wk.length) * 100) : 0, prog = A.filter((a) => GO.includes(a.stage)).length, q = A.filter(quiet).length, t = S.config.midLevelTarget;
  return [head(`${prog} of ${pl(A.length, 'application')} moved forward`, prog < 10 ? `That is too few to say which kind of application works best. For now this page shows where the no's come from, and how fast.` : 'Compare where you move forward with where you do not.'),
    h('section', null, h('h2', null, 'What the numbers say'), h('ul', { class: 'list' }, [
      days.length ? `Half of the rejections with a known date came within ${pl(med, 'day')}.` : null,
      `${pl(q, 'application')} had no answer for ${S.config.quietAfterDays} days or more.`,
      `${mid}% of the last 7 days went to mid-level jobs${t ? `. Your target is about ${Math.round(t * 100)}%.` : '.'}`,
      `${wk.filter((a) => a.place === 'home').length} of the last ${wk.length} were in the ${S.config.homeLabel.replace(/^The /, '')}.`,
      `${pl(S.outreach.filter((o) => ['sent', 'replied'].includes(o.status)).length, 'direct message')} to people, against ${A.length} forms.`].filter(Boolean).map((x) => h('li', null, x)))),
    h('p', { class: 'soft', style: 'margin-bottom:14px' }, `The bars count applications at least a week old (${old.length}), so new ones do not hide the pattern.`), h('div', { class: 'legend', style: 'margin:0 0 24px' }, [['go', 'Moving forward'], ['open', 'Waiting'], ['shut', 'Rejected or closed']].map(([k, x]) => h('span', { class: 'stage' }, h('i', { class: 'm', style: `background:var(--${k});border:0;outline:0` }), x))),
    group('By place', (a) => place[a.place]), group('By level', (a) => a.level), group('By type', (a) => (a.track === 'contract' ? 'Contract' : 'Full-time')), group('By where it was sent', (a) => a.source)];
}

function runReport(r) {
  const s = r.summary, line = (a) => h('li', null, h('div', null, appLink(a), `: ${a.role}`, a.location && h('div', { class: 'soft small' }, a.location)));
  const part = (t, xs, f, none) => h('div', null, h('h3', null, `${t}: ${xs.length}`), xs.length ? h('ul', { class: 'list' }, xs.map(f)) : none && h('p', { class: 'soft small' }, none));
  if (!s) return r.report ? h('div', { class: 'pv' }, doc(r.report)) : null;
  return h('div', { class: 'report' },
    h('p', null, `So far: ${pl(s.totals.sent, 'application')}, ${s.totals.waiting} waiting, ${s.totals.rejected} rejected, ${s.totals.progress} moving forward, ${pl(s.totals.interviews, 'interview')}.`),
    part('Moved forward in this run', s.progress, (a) => h('li', null, h('div', null, appLink(a), `: ${a.status}`)), 'No interviews or other progress this time.'),
    part('Needs you', s.tasks, (t) => h('li', null, h('div', { class: 'pv' }, t.title), t.due && h('span', { class: 'due nowrap' }, dueText(t.due)))),
    part('Follow-ups due', s.followUps, (o) => h('li', null, h('div', { class: 'pv' }, `${o.person}, ${o.org}`), h('span', { class: 'soft nowrap' }, `Sent ${fmt(o.on_date)}`)), 'Nobody to follow up with yet.'),
    part('New rejections', s.rejected, line), part('Sent', s.sent, line),
    r.report && h('details', null, h('summary', null, "The assistant's own notes"), h('div', { class: 'pv' }, doc(r.report))));
}
const runTitle = (r) => `${r.name} run, ${clock(r.started)}: ${RUN[r.state].toLowerCase()}, ${r.submitted} sent${r.target ? ` of up to ${r.target}` : ''}`;
const DAYS = [['Mo', 1, 'Monday'], ['Tu', 2, 'Tuesday'], ['We', 3, 'Wednesday'], ['Th', 4, 'Thursday'], ['Fr', 5, 'Friday'], ['Sa', 6, 'Saturday'], ['Su', 0, 'Sunday']];
const RUN = { running: 'Going now', done: 'Finished', failed: 'Failed', stopped: 'Stopped', missed: 'Missed', skipped: 'Skipped' };
function schedule() {
  if (S.demo || !S.schedule) return [head('Scheduled runs', 'Runs are turned off in the demo. On your own board, you choose the times and how many applications each run may send.')];
  const s = S.schedule, d = (draft ??= structuredClone({ enabled: s.enabled, assistant: s.assistant, unattended: s.unattended, browser: s.browser, maxHours: s.maxHours, dailyLimit: s.dailyLimit, runs: s.runs })), run = s.history.find((x) => x.state === 'running');
  const redraw = () => render(), num = (v) => (v === '' ? NaN : Number(v)), box = (k, t) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: d[k], onchange: (e) => { d[k] = e.target.checked; redraw(); } }), h('span', null, t));
  const save = async (msg = 'Schedule saved') => { try { await api('/api/schedule', d); draft = null; toast(msg); await load(); } catch (e) { toast(e.message); } };
  const total = d.runs.filter((r) => r.on && r.mode !== 'replies').reduce((n, r) => n + (r.target || 0), 0), dirty = JSON.stringify(d) !== JSON.stringify({ enabled: s.enabled, assistant: s.assistant, unattended: s.unattended, browser: s.browser, maxHours: s.maxHours, dailyLimit: s.dailyLimit, runs: s.runs });
  const m = h('select', { 'aria-label': 'What to run' }, Object.entries(s.modes).map(([v, t]) => h('option', { value: v }, t))), n = h('input', { type: 'number', min: 1, max: 50, value: 5, 'aria-label': 'Most applications to send', style: 'width:80px' });
  return [head(s.enabled ? (s.next ? `Next run: ${s.next.name}, ${clock(s.next.at)}` : 'The schedule is on, but no run is active') : 'The schedule is off', s.enabled ? `${s.appliedToday} of ${s.dailyLimit} applications sent today.` : LOCKED ? 'Turn it on, or change the times, on your Mac.' : 'Set the times and targets below, then turn it on. Each run starts your assistant on this computer and sends real applications.', false),
    run && h('div', { class: 'banner' }, `${run.name} is going since ${clock(run.started)}, up to ${run.target} applications.`, h('button', { class: 'btn', onclick: act('/api/schedule/stop', {}, 'Stopping the run') }, 'Stop run')),
    LOCKED && h('section', null, h('h2', null, 'Runs'), h('ul', { class: 'list' }, s.runs.map((r) => h('li', null, h('div', null, h('div', { class: 'strong' }, `${r.name}, ${new Date(`2000-01-01T${r.time}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`), h('div', { class: 'small' }, `${s.modes[r.mode]}${r.mode === 'replies' ? '' : `, up to ${r.target} applications`}`), h('div', { class: 'soft small' }, r.days.length === 7 ? 'Every day' : DAYS.filter(([, v]) => r.days.includes(v)).map(([, , d]) => d).join(', '))), h('span', { class: 'soft' }, s.enabled && r.on ? 'On' : 'Off')))), h('p', { class: 'soft small', style: 'margin-top:10px' }, `Copied from your Mac ${clock(S.publishedAt)}. To change the times, use the board on your Mac.`)),
    h('section', { class: 'panel setup-only' }, h('div', { class: 'row-h' }, h('h2', null, 'Runs'), h('button', { class: `btn${s.enabled ? '' : ' main'}`, onclick: () => { d.enabled = !s.enabled; save(d.enabled ? 'Schedule turned on' : 'Schedule turned off'); } }, s.enabled ? 'Turn schedule off' : 'Turn schedule on')),
      d.runs.map((r, i) => h('div', { class: `run${r.on ? '' : ' off'}` }, h('label', { title: 'Use this run' }, h('input', { type: 'checkbox', checked: r.on, 'aria-label': `Use the ${r.name} run`, onchange: (e) => { r.on = e.target.checked; redraw(); } })),
        h('label', null, 'Name', h('input', { type: 'text', value: r.name, onchange: (e) => { r.name = e.target.value; redraw(); } })), h('label', null, 'Time', h('input', { type: 'time', value: r.time, onchange: (e) => { r.time = e.target.value; redraw(); } })),
        h('label', null, 'Target', h('input', { type: 'number', min: 1, max: 50, value: r.target, disabled: r.mode === 'replies', onchange: (e) => { r.target = num(e.target.value); redraw(); } })), h('label', null, 'What it does', h('select', { onchange: (e) => { r.mode = e.target.value; redraw(); } }, Object.entries(s.modes).map(([v, t]) => h('option', { value: v, selected: v === r.mode }, t)))),
        h('fieldset', { class: 'wk' }, h('legend', null, 'Days'), DAYS.map(([t, v, full]) => h('button', { type: 'button', 'aria-label': full, 'aria-pressed': String(r.days.includes(v)), onclick: () => { r.days = r.days.includes(v) ? r.days.filter((x) => x !== v) : [...r.days, v]; redraw(); } }, t))), h('button', { class: 'x', 'aria-label': `Remove ${r.name}`, onclick: () => { d.runs.splice(i, 1); redraw(); } }, '×'))),
      h('p', { style: 'margin:14px 0' }, h('button', { class: 'btn', onclick: () => { d.runs.push({ id: `run${Date.now()}`, name: 'New run', time: '10:00', days: [1, 2, 3, 4, 5], target: 5, mode: 'full', on: true }); redraw(); } }, 'Add a run')),
      h('div', { class: 'set' }, h('label', null, 'Assistant', h('select', { onchange: (e) => { d.assistant = e.target.value; redraw(); } }, [['claude', 'Claude Code'], ['codex', 'Codex (ChatGPT)']].map(([v, t]) => h('option', { value: v, selected: v === d.assistant }, `${t}${s.installed[v] ? '' : ', not installed'}`)))), h('label', null, 'Daily limit', h('input', { type: 'number', min: 1, max: 100, value: d.dailyLimit, onchange: (e) => { d.dailyLimit = num(e.target.value); redraw(); } })), h('label', null, 'Stop a run after (hours)', h('input', { type: 'number', min: 1, max: 12, value: d.maxHours, onchange: (e) => { d.maxHours = num(e.target.value); redraw(); } }))),
      h('div', { style: 'display:grid;gap:10px;margin-bottom:18px' }, d.assistant === 'claude' && box('browser', 'Let it use Chrome. Needed to fill in forms. Chrome must be open with the Claude extension signed in.'), box('unattended', 'Let it work without asking for permission. A scheduled run usually needs this, because nobody is there to approve steps. It can then use any file or command on this computer, so turn it on only for instructions you trust.')),
      total > d.dailyLimit ? h('p', { class: 'due', style: 'margin-bottom:12px' }, `The runs add up to ${total}, more than the daily limit of ${d.dailyLimit}. Later runs will send fewer.`) : h('p', { class: 'soft', style: 'margin-bottom:12px' }, `Up to ${total} applications on a day when every run happens. A target is the most it may send: it stops early when good jobs run out.`),
      h('div', { class: 'acts' }, h('button', { class: 'btn main', disabled: !dirty, onclick: () => save() }, 'Save schedule'), dirty && h('button', { class: 'btn', onclick: () => { draft = null; redraw(); } }, 'Discard changes'))),
    h('section', { class: 'setup-only' }, h('h2', null, 'Try it'), h('div', { class: 'set' }, h('button', { class: 'btn', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = 'Checking…'; try { await api('/api/schedule/check', {}); toast('It works: your assistant answered.'); } catch (x) { toast(x.message); } b.disabled = false; b.textContent = 'Check that it can start'; } }, 'Check that it can start'), h('label', null, 'Run now', m), h('label', null, 'Send at most', n), h('button', { class: 'btn', disabled: !!run, onclick: () => act('/api/schedule/start', { mode: m.value, target: Number(n.value) }, 'Run started')() }, 'Start this run'))),
    phone(),
    h('section', null, h('h2', null, 'Past runs'), s.history.length ? h('ul', { class: 'list' }, s.history.map((r) => h('li', null, h('div', { class: 'grow' }, h('div', null, h('strong', null, `${r.name}: ${RUN[r.state]}`), h('span', { class: 'soft' }, ` ${clock(r.started)}`)), h('div', { class: 'small' }, `${s.modes[r.mode]}. ${r.submitted} sent${r.target ? ` of ${r.target}` : ''}.`), r.report && h('details', { class: 'small' }, h('summary', null, 'Read the report'), runReport(r)))))) : h('p', { class: 'empty' }, 'No runs yet. Each one will leave its report here.'))];
}

function phone() {
  const t = S.telegram; if (!t) return null;
  const go = (path, body, msg) => async () => { try { await api(path, body()); toast(msg); document.activeElement?.blur(); await load(); } catch (e) { toast(e.message); } }, key = h('input', { type: 'password', autocomplete: 'off', placeholder: '123456789:AAE…' });
  return h('section', { class: 'setup-only' }, h('h2', null, 'Reports on your phone'),
    t.connected ? h('div', null, h('p', null, `Every run sends its report to you on Telegram, through @${t.bot}.`), t.error && h('p', { class: 'bad' }, `The last message did not arrive. ${t.error}`), h('p', { style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: go('/api/telegram/finish', () => ({}), 'Test message sent') }, 'Send a test message'), ' ', h('button', { class: 'btn', onclick: go('/api/telegram/off', () => ({}), 'Phone reports turned off') }, 'Turn off')))
    : t.waiting ? h('div', null, h('p', null, 'Open this link on your phone and tap Start: ', out(t.link, t.link)), h('p', { style: 'margin-top:10px' }, h('button', { class: 'btn main', onclick: go('/api/telegram/finish', () => ({}), 'Connected. Check your phone.') }, 'I tapped Start'), ' ', h('button', { class: 'btn', onclick: go('/api/telegram/off', () => ({}), 'Cleared') }, 'Start over')))
    : h('div', null, h('p', null, 'In Telegram, open ', out('https://t.me/BotFather', '@BotFather'), ', send /newbot and pick a name. It gives you a key. Paste it here.'), h('div', { class: 'set' }, h('label', { style: 'flex:0 1 380px' }, 'Bot key', key), h('button', { class: 'btn main', onclick: go('/api/telegram', () => ({ token: key.value }), 'Key accepted') }, 'Connect'))));
}
function setup() {
  const bin = `${S.appDir}/bin/huntboard.js`, seen = Object.entries(S.assistants), copy = (t) => [h('pre', null, t), h('button', { class: 'btn', onclick: () => navigator.clipboard.writeText(t).then(() => toast('Copied')) }, 'Copy')];
  return [head('One board, any assistant', 'The assistant does the work and reports here through the same set of tools, so you can switch between them without losing anything.', false),
    h('section', null, h('h2', null, 'Connected so far'), seen.length ? h('ul', { class: 'list' }, seen.map(([k, v]) => h('li', null, h('span', { class: 'strong' }, k), h('span', { class: 'soft' }, `Last used ${clock(v)}`)))) : h('p', { class: 'empty' }, 'No assistant has used the board yet. Set one up below.')),
    h('section', null, h('h2', null, 'Claude Code'), h('p', null, 'Uses your Claude subscription or API key. Run this once in your job search folder, then approve the huntboard server when Claude Code asks.'), copy(`cd "${S.workspace}" && node "${bin}" connect`)),
    h('section', null, h('h2', null, 'Codex (ChatGPT)'), h('p', null, 'Uses your ChatGPT plan or an OpenAI key.'), copy(`codex mcp add huntboard -- node "${bin}" mcp --workspace "${S.workspace}"`)),
    h('section', null, h('h2', null, 'Local models and other apps'), h('p', null, 'Any app that supports MCP servers can use the board. Add a server with this command. Small models often struggle with long forms, so check their work.'), copy(`node "${bin}" mcp --workspace "${S.workspace}"`)),
    h('section', null, h('h2', null, 'API key only'), h('p', { class: 'soft' }, 'Running straight from an API key, without one of the apps above, is not built yet.')),
    h('section', null, h('h2', null, 'Where your data is'), h('p', null, `Everything stays in ${S.workspace} on this computer. The app has no account and sends nothing anywhere. Your assistant does send what it reads to its own provider.`))];
}

function render() {
  const { page } = route(), active = document.activeElement?.id;
  side(); $('#main').replaceChildren(...PAGES[page][1]().flat().filter(Boolean));
  if (S.demo) $('#main').prepend(h('div', { class: 'banner' }, 'This is a demo. Every company and person here is invented.'));
  document.title = `${PAGES[page][0]} | Huntboard`;
  if (active === 'find') $('#find')?.focus();
}
async function load() {
  S = await api('/api/state');
  // A live update must not wipe what someone is typing or reading.
  const e = document.activeElement, busy = e && $('#main').contains(e) && /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) || $('#main').querySelector('details[open]');
  if (busy) side(); else { const y = scrollY; render(); scrollTo(0, y); }
}
addEventListener('hashchange', () => { draft = null; $('#sheet').close(); render(); scrollTo(0, 0); });
addEventListener('keydown', (e) => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && !$('#sheet').open) { const f = $('#find'); if (f) { e.preventDefault(); f.focus(); } } });
$('#sheet').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
function askPassword(message) {
  const pw = h('input', { type: 'password', id: 'pw', name: 'password', autocomplete: 'current-password', required: true, autocapitalize: 'none' }), keep = h('input', { type: 'checkbox', checked: true }), msg = h('p', { class: 'bad', role: 'alert' }, message ?? ''), go = h('button', { class: 'btn main' }, 'Open board');
  $('#side').hidden = true; document.body.style.display = 'block';
  $('#main').replaceChildren(h('form', { class: 'gate', onsubmit: async (e) => { e.preventDefault(); go.disabled = true; msg.textContent = '';
    try { await box.unlock(pw.value, keep.checked); $('#side').hidden = false; document.body.style.display = ''; await begin(); } catch (x) { msg.textContent = x.message; go.disabled = false; } } },
    h('h1', null, 'This board is locked'), h('input', { type: 'text', name: 'username', autocomplete: 'username', value: 'huntboard', hidden: true }), h('label', { for: 'pw' }, 'Password'), pw, h('label', { class: 'check' }, keep, h('span', null, 'Keep it open on this device')), go, msg));
  pw.focus();
}
async function begin() {
  try {
    if (LOCKED && !unlocked && !box.ready() && !(await box.savedKey())) return askPassword();
    S = await api('/api/state'); render();
    if (LOCKED) { if (!unlocked) document.addEventListener('visibilitychange', () => { if (!document.hidden && S) load().catch(() => {}); }); unlocked = true; }
    else if (!STATIC) new EventSource('/api/stream').onmessage = () => load().catch(() => {});
  } catch (e) { if (e.locked) { await box.forget(); return askPassword('The password was changed. Type the new one.'); } $('#main').replaceChildren(h('p', { class: 'empty' }, `The board could not open: ${e.message}`)); }
}
let unlocked = false;
await begin();
