// Rules for job leads sent by another assistant. Runs both on this computer and in the online inbox, so it uses no files or database.
import { companyKey, roleKey, OPEN } from '../public/js/rules.js';

const text = (v, max) =>
  String(v ?? '')
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

// One spelling per job link, so the same job sent twice is recognised.
export function jobUrl(raw) {
  let u;
  try {
    u = new URL(String(raw ?? '').trim());
  } catch {
    return null;
  }
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.port ||
    !/\.[a-z]{2,}$/i.test(u.hostname) ||
    u.href.length > 600
  )
    return null;
  u.hash = '';
  for (const k of [...u.searchParams.keys()])
    if (
      /^(utm_|ref$|refid$|referrer$|src$|source$|gh_src$|lever-source|trk|trackingid$|fbclid|gclid)/i.test(k)
    )
      u.searchParams.delete(k);
  u.pathname = u.pathname.replace(/\/(application|apply)?\/*$/, '') || '/';
  return u.href;
}
export function cleanLead(x) {
  const url = jobUrl(x?.url);
  if (!url) throw new Error('needs a full https link to the job');
  return {
    url,
    company: text(x.company, 80),
    role: text(x.role, 140),
    location: text(x.location, 100),
    pay: text(x.pay, 60),
    posted: text(x.posted, 30),
    note: text(x.note, 300),
  };
}

// What the other assistant may know: what was applied to, company limits, and earlier leads. No contacts, notes or answers.
export function shareable(state, capFor, brief = '') {
  return {
    made: Date.now(),
    today: state.today,
    brief,
    apps: state.applications.map((a) => ({
      company: a.company,
      role: a.role,
      location: a.location,
      date: a.date,
      stage: a.stage,
    })),
    caps: Object.fromEntries(
      [...new Set(state.applications.map((a) => a.company_key))].map((k) => [k, capFor(k)]),
    ),
    leads: (state.leads ?? []).map(({ url, company, role, state: s, why }) => ({
      url,
      company,
      role,
      state: s,
      why,
    })),
  };
}

// Returns why a job should not be sent, or null if it is new.
export function problem(share, job) {
  const url = jobUrl(job.url),
    key = companyKey(job.company ?? ''),
    role = roleKey(job.role ?? '');
  const old = url && share.leads.find((l) => l.url === url);
  if (old) return `Already sent as a lead (${old.state}${old.why ? `: ${old.why}` : ''}).`;
  const byId =
    url &&
    share.apps.find((a) =>
      (a.role.match(/\(([\w-]{6,})\)/g) ?? []).some(
        (t) => /\d/.test(t) && url.toLowerCase().includes(t.slice(1, -1).toLowerCase()),
      ),
    );
  if (byId) return `Already applied on ${byId.date} (${byId.stage}).`;
  if (!key) return null;
  const mine = share.apps.filter((a) => {
    const k = companyKey(a.company);
    return k === key || ` ${k} `.includes(` ${key} `);
  });
  const same = role && mine.find((a) => roleKey(a.role) === role);
  if (same) return `Already applied to this role at ${same.company} on ${same.date} (${same.stage}).`;
  const active = mine.filter((a) => OPEN.has(a.stage)).length,
    cap = share.caps[key] ?? (mine[0] && share.caps[companyKey(mine[0].company)]);
  return cap !== undefined && active >= cap
    ? `${job.company} is at its limit: ${active} active applications.`
    : null;
}
