// The public demo has no server. It reads plain files once, then keeps every change in this page until you reload.
import {
  companyKey,
  roleKey,
  levelOf,
  placeOf,
  importDate,
  importStage,
  realDate,
  dayComesFirst,
  OPEN,
} from './rules.js';

let state = null,
  nextId = 9000;
const extra = new Map(); // details that belong to one application
const file = async (name) => (await fetch(`data/${name}.json`)).json();
const need = (ok, message) => {
  if (!ok) throw new Error(message);
};
const clean = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const WORD = {
  submitted: 'Submitted',
  assessment: 'Assessment',
  moving: 'Moving forward',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
  closed: 'Closed',
  duplicate: 'Duplicate',
};

function log(kind, text, num = null) {
  state.events.unshift({ id: nextId++, at: Date.now(), kind, text, num, actor: 'you' });
}
function setStage(num, stage, detail) {
  const a = state.applications.find((x) => x.num === num);
  need(a, `There is no application #${num}.`);
  a.stage = stage;
  a.status = `${WORD[stage]}${stage === 'submitted' ? '' : ` ${state.today}`}${detail ? `: ${clean(detail)}` : ''}`;
  a.decided_on = ['rejected', 'closed'].includes(stage) ? state.today : null;
  if (['assessment', 'moving', 'interview', 'offer'].includes(stage)) state.reached.push({ num, stage });
  log('status', `${a.company}: ${a.status}`, num);
}
const derived = (a) => ({
  company_key: companyKey(a.company),
  place: placeOf(a.location, state.config.homePlaces),
  level: levelOf(a.role),
  source: a.via,
});
function addApplication(x, record = true) {
  for (const k of ['company', 'role', 'location', 'via']) need(clean(x[k]), `Missing ${k}.`);
  need(!x.date || (realDate(x.date) && x.date <= state.today), 'The date must be today or earlier.');
  const key = companyKey(clean(x.company)),
    mine = state.applications.filter((a) => a.company_key === key);
  const same = mine.find((a) => roleKey(a.role) === roleKey(clean(x.role)));
  if (same && !x.allow_duplicate)
    throw Object.assign(new Error(`You already applied to this role at ${same.company}: #${same.num}.`), {
      allow: 'allow_duplicate',
    });
  const active = mine.filter((a) => OPEN.has(a.stage)).length,
    cap = state.config.companyCap;
  if (active >= cap && !x.allow_over_cap)
    throw Object.assign(
      new Error(`${clean(x.company)} already has ${active} active applications. Your limit is ${cap}.`),
      { allow: 'allow_over_cap' },
    );
  const num = Math.max(0, ...state.applications.map((a) => a.num)) + 1;
  const row = {
    num,
    date: x.date || state.today,
    ...Object.fromEntries(['company', 'role', 'location', 'via'].map((k) => [k, clean(x[k])])),
    stage: 'submitted',
    status: 'Submitted',
    decided_on: null,
    track: 'fulltime',
    note: x.note || null,
  };
  state.applications.push({ ...row, ...derived(row) });
  state.applications.sort((a, b) => b.date.localeCompare(a.date) || b.num - a.num);
  extra.set(num, {
    sent: `## Answers\n${x.answers || 'Not recorded.'}\n${x.url ?? ''}`,
    jd: x.job_description ?? '',
    cover: '',
    prep: '',
  });
  if (record) log('applied', `Applied to ${clean(x.company)}: ${clean(x.role)}`, num);
  if (x.stage && x.stage !== 'submitted') setStage(num, x.stage);
  return { num };
}

async function detail(num) {
  const a = state.applications.find((x) => x.num === num);
  need(a, `There is no application #${num}.`);
  if (!extra.has(num)) {
    const { sent, jd, cover, prep } = await file(`application/${num}`);
    extra.set(num, { sent, jd, cover, prep });
  }
  return {
    ...a,
    ...extra.get(num),
    hasResume: false,
    interviews: state.interviews.filter((i) => i.num === num),
    outreach: state.outreach.filter((o) => o.num === num),
    siblings: state.applications.filter((x) => x.company_key === a.company_key && x.num !== num),
  };
}

export async function answer(path, x) {
  state ??= await file('state');
  const [, kind, id] = path.match(/^\/api\/(\w+)(?:\/(\w+))?$/) ?? [],
    n = Number(id);
  const find = (list) => {
    const r = list.find((i) => i.id === n);
    need(r, 'That is no longer here.');
    return r;
  };
  if (!x) {
    if (kind === 'state') return structuredClone(state);
    if (kind === 'application') return detail(n);
    if (kind === 'profile') return file('profile');
  }
  need(
    kind !== 'posting',
    'The online demo cannot open other websites. On your own board, this fills in the form.',
  );
  if (kind === 'application' && !id) return addApplication(x);
  if (kind === 'application') {
    const a = state.applications.find((i) => i.num === n);
    if (x.remove) {
      state.applications = state.applications.filter((i) => i !== a);
      state.interviews = state.interviews.filter((i) => i.num !== n);
      state.reached = state.reached.filter((i) => i.num !== n);
      for (const t of [...state.tasks, ...state.outreach]) if (t.num === n) t.num = null;
    }
    if (x.edit) {
      need(
        !x.edit.date || (realDate(x.edit.date) && x.edit.date <= state.today),
        'The date must be today or earlier.',
      );
      Object.assign(a, x.edit);
      Object.assign(a, derived(a));
    }
    if (x.stage) setStage(n, x.stage, x.detail);
    if (x.note !== undefined) a.note = x.note;
    if (x.prep !== undefined) {
      await detail(n);
      extra.get(n).prep = x.prep;
    }
    need(!x.resume, 'Files are not kept in the demo.');
    return a;
  }
  if (kind === 'task') {
    if (id) Object.assign(find(state.tasks), { state: x.state });
    else {
      need(clean(x.title), 'A task needs a title.');
      state.tasks.unshift({ id: nextId++, detail: '', url: '', due: null, num: null, ...x, state: 'open' });
    }
    return {};
  }
  if (kind === 'lead') {
    if (id) return Object.assign(find(state.leads), { state: x.state, why: x.why ?? '' });
    need(/^https:\/\/[^/]+\.[a-z]{2,}/i.test(x.url ?? ''), 'needs a full https link to the job');
    state.leads.unshift({
      id: nextId++,
      why: '',
      pay: '',
      posted: '',
      note: '',
      location: '',
      ...x,
      source: 'you',
      received: Date.now(),
      state: 'new',
    });
    return {};
  }
  if (kind === 'outreach') {
    if (id)
      return Object.assign(find(state.outreach), {
        status: x.status,
        ...(x.reply !== undefined && { reply: x.reply }),
      });
    need(clean(x.person) && clean(x.org), 'Outreach needs a person and a company.');
    state.outreach.unshift({
      id: nextId++,
      role: '',
      contact: '',
      message: '',
      reply: '',
      num: null,
      on_date: state.today,
      ...x,
    });
    return {};
  }
  if (kind === 'interview') {
    if (x.remove) {
      state.interviews = state.interviews.filter((i) => i.id !== n);
      return {};
    }
    need(x.on_date, 'Choose the date of the interview.');
    if (id) return Object.assign(find(state.interviews), x);
    const a = state.applications.find((i) => i.num === x.num);
    state.interviews.push({
      id: nextId++,
      minutes: 45,
      kind: 'Interview',
      who: '',
      place: '',
      note: '',
      at_time: '',
      ...x,
    });
    state.interviews.sort((p, q) => `${p.on_date}${p.at_time}`.localeCompare(`${q.on_date}${q.at_time}`));
    if (['submitted', 'assessment', 'moving'].includes(a.stage))
      setStage(a.num, 'interview', `${x.kind || 'Interview'} ${x.on_date}`);
    return {};
  }
  if (kind === 'move') {
    state.hiddenMoves.push(x.key);
    return {};
  }
  if (kind === 'settings') {
    Object.assign(state.config, x);
    for (const a of state.applications) a.place = placeOf(a.location, state.config.homePlaces);
    return state.config;
  }
  if (kind === 'import') {
    let added = 0;
    const skipped = [],
      dayFirst = x.dayFirst ?? dayComesFirst(x.rows.map((r) => r.date));
    x.rows.forEach((r, i) => {
      const skip = (why) => skipped.push({ row: i + 2, company: r.company, why });
      if (!clean(r.company) || !clean(r.role)) return skip('No company or job title.');
      const stage = importStage(r.status),
        date = importDate(r.date, dayFirst);
      if (!stage) return skip('Not applied to yet.');
      if (r.date && !date) return skip(`Could not read the date "${r.date}".`);
      if (date > state.today) return skip('The date is in the future.');
      try {
        const { num } = addApplication(
          {
            ...r,
            location: r.location || 'Not recorded',
            via: r.via || 'Not recorded',
            date: date ?? state.today,
            allow_over_cap: true,
          },
          false,
        );
        const a = state.applications.find((y) => y.num === num);
        Object.assign(a, { stage, status: WORD[stage] });
        if (['assessment', 'moving', 'interview', 'offer'].includes(stage))
          state.reached.push({ num, stage });
        added++;
      } catch {
        skip('Already on the board.');
      }
    });
    if (added) log('import', `Imported ${added} applications`);
    return { added, skipped };
  }
  throw new Error('This part works on your own board, not in the demo.');
}
