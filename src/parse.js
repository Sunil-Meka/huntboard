// Pure functions that turn the workspace's markdown into records. No file or database access here.
export const STAGES = ['submitted', 'assessment', 'moving', 'interview', 'offer', 'rejected', 'closed', 'duplicate'];
export const OPEN = new Set(['submitted', 'assessment', 'moving', 'interview', 'offer']);
export const PROGRESS = new Set(['assessment', 'moving', 'interview', 'offer']);

export const today = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function stageOf(text) {
  const t = text.replace(/[*_]/g, '').trim().toLowerCase();
  if (/^(rejected|declined)/.test(t)) return 'rejected';
  if (/^(closed|withdrawn|withdrew)/.test(t)) return 'closed';
  if (/^duplicate/.test(t)) return 'duplicate';
  if (/^offer/.test(t)) return 'offer';
  if (/^interview/.test(t)) return 'interview';
  if (/^assessment/.test(t)) return 'assessment';
  if (/^moving forward/.test(t)) return 'moving';
  return 'submitted';
}

export const companyKey = (name) =>
  name.toLowerCase().replace(/\(.*?\)/g, '').replace(/\b(inc|llc|corp|ltd)\b\.?/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const SOURCES = [
  ['LinkedIn Easy Apply', /easy apply/i], ['Dice', /^dice/i], ['Greenhouse', /greenhouse/i], ['Ashby', /ashby/i],
  ['Lever', /\blever\b/i], ['Workday', /workday/i], ['Workable', /workable/i], ['SmartRecruiters', /smartrecruiters/i],
  ['Oracle', /oracle/i],
];
export const sourceOf = (via) => SOURCES.find(([, re]) => re.test(via))?.[0] ?? 'Company site';

export const levelOf = (role) =>
  /\b(senior|sr|staff|principal|lead|manager|architect)\b/i.test(role) ? 'Senior' : 'Mid-level';

export function placeOf(location, homePlaces = []) {
  const l = location.toLowerCase();
  if (homePlaces.some((p) => l.includes(p.toLowerCase()))) return 'home';
  return /remote/.test(l) ? 'remote' : 'relocate';
}

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function parseTracker(md, config = {}) {
  const apps = [];
  for (const line of md.split('\n')) {
    if (!/^\|\s*\d+\s*\|/.test(line)) continue;
    const c = cells(line);
    if (c.length < 8) continue;
    const [num, date, company, role, location, via, status, link] = c;
    const stage = stageOf(status);
    apps.push({
      num: Number(num), date, company, role, location, via, status: status.replace(/\*\*/g, ''), stage,
      decided_on: ['rejected', 'closed'].includes(stage) ? status.match(/\d{4}-\d\d-\d\d/)?.[0] ?? null : null,
      folder: link.match(/\]\(([^/)]+)\//)?.[1] ?? null,
      company_key: companyKey(company), source: sourceOf(via), level: levelOf(role),
      place: placeOf(location, config.homePlaces),
      track: /c2c|contract/i.test(via) || /\b(c2c|contract)\b/i.test(role) ? 'contract' : 'fulltime',
    });
  }
  return apps;
}

export function parseReplies(md) {
  const out = [];
  const lines = md.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^- \*\*Responses as of (\d{4}-\d\d-\d\d)\s*(?:\(([^)]*)\))?:?\*\*:?\s*(.*)/);
    if (!m) continue;
    const body = [m[3]];
    while (/^\s{2,}\S/.test(lines[i + 1] ?? '')) body.push(lines[++i].trim());
    out.push({ date: m[1], label: m[2] ?? '', text: body.filter(Boolean).join('\n') });
  }
  return out;
}

export function parseContracts(md) {
  const at = md.indexOf('## Submission log');
  if (at < 0) return [];
  const rows = [];
  for (const line of md.slice(at).split('\n').slice(1)) {
    if (line.startsWith('## ')) break;
    if (!line.startsWith('|')) continue;
    const [vendor, client, role, rate, rtr, status] = cells(line);
    const num = role?.match(/#(\d+)\)/)?.[1];
    if (!num) continue;
    rows.push({ num: Number(num), vendor, client: client.replace(/^\?\s*/, '').replace(/^\((.*)\)$/, '$1'), rate, rtr, note: (status ?? '').replace(/\*\*/g, '') });
  }
  return rows;
}

// Tables inside outreach.md: a "Sent" invite table and a scheduled cold-email table.
export function parseOutreach(md) {
  const out = [];
  let heading = '', headers = [];
  for (const line of md.split('\n')) {
    if (/^#+ /.test(line)) { heading = line; headers = []; continue; }
    if (!line.startsWith('|')) continue;
    if (/^\|[\s|:-]+\|$/.test(line)) continue;
    const c = cells(line);
    if (c.includes('Person') || c.includes('To')) { headers = c.map((x) => x.toLowerCase()); continue; }
    if (!headers.length || !c.some(Boolean)) continue;
    const r = Object.fromEntries(headers.map((k, i) => [k, c[i] ?? '']));
    if (r.email) {
      const year = heading.match(/(\d{4})\)/)?.[1] ?? heading.match(/\d{4}/)?.[0];
      const day = new Date(`${r.day} ${year} 12:00`);
      out.push({
        key: `email:${r.email}`, person: r.to, org: r.company, role: r.job, channel: 'Email', contact: r.email,
        status: /SCHEDULED/i.test(heading) ? 'scheduled' : 'draft', on_date: isNaN(day) ? null : today(day),
        num: Number(r.job.match(/#(\d+)/)?.[1]) || null, message: '',
      });
    } else if (r.person && r.date) {
      const url = r.person.match(/linkedin\.com\/\S+/)?.[0];
      out.push({
        key: `invite:${r.date}:${r.person.split('(')[0].trim()}`, person: r.person.replace(/\s*linkedin\.com\/\S+/, ''),
        org: r['company / role'] ?? r.company ?? '', role: r.job ?? '', channel: 'LinkedIn', contact: url ? `https://www.${url}` : '',
        status: 'sent', on_date: r.date, num: Number(r.job?.match(/#(\d+)/)?.[1]) || null,
        message: (r['note sent'] ?? r.message ?? '').replace(/^"|"$/g, ''),
      });
    }
  }
  return out;
}
