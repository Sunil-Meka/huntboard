// One workspace = a folder with applications/tracker.md. Markdown is the record; SQLite is a fast index
// plus the things markdown never held (tasks, outreach state, private notes, activity).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import * as P from './parse.js';
import { cleanLead, problem, shareable } from './leadcore.js';

const DEFAULTS = {
  title: 'My job search', homeLabel: 'Near home', homePlaces: [], companyCap: 6, companyCaps: {}, companyNotes: {},
  midLevelTarget: null, quietAfterDays: 14,
};
const SCHEMA = `
create table if not exists applications(num integer primary key, date text, company text, role text, location text, via text,
  status text, stage text, decided_on text, folder text, company_key text, source text, level text, place text, track text);
create table if not exists notes(num integer primary key, note text not null);
create table if not exists contracts(num integer primary key, vendor text, client text, rate text, rtr text, note text);
create table if not exists tasks(id integer primary key, key text unique, title text not null, detail text default '', url text default '',
  due text, num integer, state text not null default 'open', created text, closed text);
create table if not exists outreach(id integer primary key, key text unique, person text, org text, role text, channel text, contact text,
  status text not null, on_date text, num integer, message text default '', reply text default '');
create table if not exists progress(key text primary key, company text, role text, url text, step text, agent text, updated integer);
create table if not exists events(id integer primary key, at integer, kind text, num integer, text text, actor text);
create table if not exists leads(id integer primary key, url text unique, company text, role text, location text, pay text, posted text, note text,
  source text, received integer, state text not null default 'new', why text default '', closed text);
create table if not exists meta(key text primary key, value text);`;

const oneLine = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const need = (cond, msg) => { if (!cond) throw new Error(msg); };
const DATE = /^\d{4}-\d\d-\d\d$/;

export class Store {
  constructor(root) {
    this.root = path.resolve(root);
    this.appsDir = path.join(this.root, 'applications');
    this.tracker = path.join(this.appsDir, 'tracker.md');
    need(fs.existsSync(this.tracker), `No job search found in ${this.root}. Run "huntboard init" there first.`);
    this.config = { ...DEFAULTS, ...JSON.parse(read(path.join(this.root, 'huntboard.json')) || '{}') };
    this.dataDir = path.join(this.root, '.huntboard');
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.db = new DatabaseSync(path.join(this.dataDir, 'huntboard.db'));
    this.db.exec('pragma journal_mode=wal; pragma busy_timeout=4000;');
    this.db.exec(SCHEMA);
    this.sync();
  }
  all(sql, ...a) { return this.db.prepare(sql).all(...a); }
  get(sql, ...a) { return this.db.prepare(sql).get(...a); }
  run(sql, ...a) { return this.db.prepare(sql).run(...a); }
  tx(fn) {
    this.db.exec('begin immediate');
    try { const r = fn(); this.db.exec('commit'); return r; } catch (e) { this.db.exec('rollback'); throw e; }
  }
  event(kind, text, num = null, actor = 'you') {
    this.run('insert into events(at,kind,num,text,actor) values(?,?,?,?,?)', Date.now(), kind, num, text, actor);
  }

  fingerprint() {
    const stamp = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
    return [this.tracker, this.appsDir, path.join(this.appsDir, 'contract_track.md'), path.join(this.appsDir, 'outreach.md')].map(stamp).join(':');
  }
  sync() {
    const md = read(this.tracker);
    const apps = P.parseTracker(md, this.config);
    const contracts = P.parseContracts(read(path.join(this.appsDir, 'contract_track.md')));
    const outreach = P.parseOutreach(read(path.join(this.appsDir, 'outreach.md')));
    const contractNums = new Set(contracts.map((c) => c.num));
    this.tx(() => {
      const before = new Map(this.all('select num,stage,status from applications').map((r) => [r.num, r]));
      this.run('delete from applications');
      const ins = this.db.prepare('insert or replace into applications values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
      for (const a of apps) {
        if (contractNums.has(a.num)) a.track = 'contract';
        ins.run(a.num, a.date, a.company, a.role, a.location, a.via, a.status, a.stage, a.decided_on, a.folder, a.company_key, a.source, a.level, a.place, a.track);
        const old = before.get(a.num);
        if (before.size && !old) this.event('applied', `Applied to ${a.company}: ${a.role}`, a.num, 'tracker');
        else if (old && old.stage !== a.stage) this.event('status', `${a.company}: ${a.status}`, a.num, 'tracker');
      }
      this.run('delete from contracts');
      for (const c of contracts) this.run('insert or replace into contracts values(?,?,?,?,?,?)', c.num, c.vendor, c.client, c.rate, c.rtr, c.note);
      // Never overwrite outreach that already exists: the board may know about a reply the file does not.
      for (const o of outreach) this.run('insert or ignore into outreach(key,person,org,role,channel,contact,status,on_date,num,message) values(?,?,?,?,?,?,?,?,?,?)',
        o.key, o.person, o.org, o.role, o.channel, o.contact, o.status, o.on_date, o.num, o.message);
    });
    // Other tools may log an application straight into the file, so clear its "in progress" entry here too.
    const plain = (r) => r.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const sent = new Set(apps.map((a) => `${a.company_key}|${plain(a.role)}`));
    for (const p of this.all('select key,company,role,step from progress')) if (/^submitted/i.test(p.step) || sent.has(`${P.companyKey(p.company)}|${plain(p.role)}`)) this.run('delete from progress where key=?', p.key);
    this.settleLeads();
    this.replies = P.parseReplies(md);
    this.setAside = this.readSetAside(new Set(apps.map((a) => a.folder)));
    this.seen = this.fingerprint();
    return apps.length;
  }

  // Folders that were prepared but never became an application.
  readSetAside(sentFolders) {
    const out = [];
    for (const f of fs.readdirSync(this.appsDir, { withFileTypes: true })) {
      if (!f.isDirectory() || !DATE.test(f.name.slice(0, 10)) || sentFolders.has(f.name)) continue;
      const dir = path.join(this.appsDir, f.name);
      const kind = [['NEEDS_USER.md', 'waiting'], ['NOT_SENT.md', 'held'], ['SKIPPED.md', 'skipped']].find(([n]) => fs.existsSync(path.join(dir, n)));
      const jd = read(path.join(dir, 'jd.txt')).split('\n').find((l) => l.trim()) ?? '';
      const text = kind ? read(path.join(dir, kind[0])) : '';
      const [, company, ...role] = f.name.split('_');
      out.push({ folder: f.name, date: f.name.slice(0, 10), kind: kind?.[1] ?? 'prepared', company: company ?? f.name, role: role.join(' ').replace(/-/g, ' '),
        title: jd.slice(0, 160), text, url: text.match(/https?:\/\/[^\s)>\]]+/)?.[0] ?? '' });
    }
    return out.sort((a, b) => b.folder.localeCompare(a.folder));
  }

  state() {
    return {
      today: P.today(), config: this.config, setAside: this.setAside, replies: this.replies,
      applications: this.all(`select a.*, n.note, c.vendor, c.client, c.rate, c.note as contract_note from applications a
        left join notes n on n.num=a.num left join contracts c on c.num=a.num order by a.num desc`),
      tasks: this.all("select * from tasks order by state='open' desc, due is null, due, id"),
      outreach: this.all('select * from outreach order by on_date desc, id'),
      progress: this.all('select * from progress order by updated desc'),
      leads: this.leads(),
      events: this.all('select * from events order by id desc limit 60'),
      assistants: JSON.parse(this.get("select value from meta where key='assistants'")?.value ?? '{}'),
      workspace: this.root,
    };
  }
  application(num) {
    const a = this.get('select a.*, n.note, c.client, c.rate, c.note as contract_note from applications a left join notes n on n.num=a.num left join contracts c on c.num=a.num where a.num=?', num);
    need(a, `There is no application #${num}.`);
    const file = (n) => (a.folder ? read(path.join(this.appsDir, a.folder, n)) : '');
    return { ...a, sent: file('application.md'), jd: file('jd.txt'), cover: file('cover_letter.txt'), hasResume: !!this.resumePath(a),
      siblings: this.all('select num,date,role,status,stage from applications where company_key=? and num<>? order by num desc', a.company_key, num),
      outreach: this.all('select * from outreach where num=?', num) };
  }
  resumePath(a) {
    if (!a?.folder) return null;
    const p = path.join(this.appsDir, a.folder, 'resume_sent.pdf');
    return p.startsWith(this.appsDir + path.sep) && fs.existsSync(p) ? p : null;
  }

  capFor(key) {
    const own = Object.entries(this.config.companyCaps).find(([n]) => P.companyKey(n) === key);
    return own ? own[1] : this.config.companyCap;
  }
  checkCompany(company, role = '') {
    const key = P.companyKey(company);
    need(key, 'Give a company name.');
    const rows = this.all('select num,date,company,role,status,stage,company_key from applications order by num desc')
      .filter((r) => r.company_key === key || ` ${r.company_key} `.includes(` ${key} `));
    const active = rows.filter((r) => P.OPEN.has(r.stage)).length;
    const cap = this.capFor(key);
    const norm = (s) => s.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const same = role ? rows.filter((r) => norm(r.role) === norm(role)) : [];
    const note = Object.entries(this.config.companyNotes).find(([n]) => P.companyKey(n) === key)?.[1] ?? null;
    return { company, active, cap, atCap: active >= cap, sameRole: same.map((r) => r.num), note,
      applications: rows.map(({ num, date, company, role, status }) => ({ num, date, company, role, status })) };
  }

  editTracker(fn) {
    const text = fs.readFileSync(this.tracker, 'utf8');
    const next = fn(text);
    const dir = path.join(this.dataDir, 'backups');
    const backup = path.join(dir, `tracker-${P.today()}.md`);
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(backup)) fs.writeFileSync(backup, text);
    fs.writeFileSync(this.tracker + '.tmp', next);
    fs.renameSync(this.tracker + '.tmp', this.tracker);
    this.sync();
  }
  addApplication(x, actor = 'you') {
    const f = Object.fromEntries(['company', 'role', 'location', 'via'].map((k) => [k, oneLine(x[k])]));
    for (const k of ['company', 'role', 'location', 'via']) need(f[k], `Missing ${k}.`);
    const c = this.checkCompany(f.company, f.role);
    need(!c.sameRole.length || x.allow_duplicate, `Already applied to this role at ${f.company}: #${c.sameRole.join(', #')}. Not added.`);
    need(!c.atCap || x.allow_over_cap, `${f.company} already has ${c.active} active applications (limit ${c.cap}). Not added.`);
    const date = P.today();
    const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
    const folder = x.folder ? path.basename(x.folder) : `${date}_${slug(f.company)}_${slug(f.role)}`;
    let num;
    this.editTracker((t) => {
      num = Math.max(0, ...P.parseTracker(t).map((a) => a.num)) + 1;
      const row = `| ${num} | ${date} | ${f.company} | ${f.role} | ${f.location} | ${f.via} | Submitted | [link](${folder}/application.md) |`;
      const lines = t.split('\n');
      let at = lines.findLastIndex((l) => /^\|\s*\d+\s*\|/.test(l));
      if (at < 0) at = lines.findIndex((l) => /^\|[\s|:-]+\|$/.test(l));
      need(at >= 0, 'tracker.md has no table to add to.');
      lines.splice(at + 1, 0, row);
      return lines.join('\n');
    });
    const dir = path.join(this.appsDir, folder);
    fs.mkdirSync(dir, { recursive: true });
    const put = (n, body) => { if (body && !fs.existsSync(path.join(dir, n))) fs.writeFileSync(path.join(dir, n), body); };
    put('application.md', `# ${f.company} - ${f.role}\nSubmitted ${date}. ${x.url ?? ''}\n\n## Answers\n${x.answers ?? 'Not recorded.'}\n`);
    put('jd.txt', x.job_description);
    this.run('delete from progress where key=?', this.progressKey(f.company, f.role));
    this.run("update events set actor=? where num=? and kind='applied'", actor, num);
    return { num, folder };
  }
  setStage(num, stage, detail = '', actor = 'you') {
    need(P.STAGES.includes(stage), `Unknown status "${stage}". Use one of: ${P.STAGES.join(', ')}.`);
    const a = this.get('select * from applications where num=?', num);
    need(a, `There is no application #${num}.`);
    const word = { submitted: 'Submitted', assessment: 'Assessment', moving: '**Moving forward**', interview: '**Interview**', offer: '**Offer**', rejected: 'Rejected', closed: 'Closed', duplicate: 'Duplicate' }[stage];
    const extra = oneLine(detail);
    const text = stage === 'submitted' ? word + (extra ? ` (${extra})` : '') : `${word} ${P.today()}${extra ? `: ${extra}` : ''}`;
    this.editTracker((t) => t.split('\n').map((l) => {
      if (Number(l.match(/^\|\s*(\d+)\s*\|/)?.[1]) !== Number(num)) return l;
      const c = l.split('|'); c[7] = ` ${text} `; return c.join('|');
    }).join('\n'));
    this.run("update events set actor=? where id=(select max(id) from events where num=? and kind='status')", actor, num);
    return this.get('select num,company,role,status,stage from applications where num=?', num);
  }
  setNote(num, note) {
    need(this.get('select 1 from applications where num=?', num), `There is no application #${num}.`);
    if (String(note).trim()) this.run('insert into notes values(?,?) on conflict(num) do update set note=excluded.note', num, String(note));
    else this.run('delete from notes where num=?', num);
  }

  putTask(t, actor = 'you') {
    need(oneLine(t.title), 'A task needs a title.');
    need(!t.due || DATE.test(t.due), 'Write the due date as YYYY-MM-DD.');
    need(!t.url || /^https?:\/\//.test(t.url), 'The link must start with http:// or https://.');
    const key = t.key || `task:${oneLine(t.title).toLowerCase()}`;
    // Refreshing a task must not reopen one the person already finished.
    this.run(`insert into tasks(key,title,detail,url,due,num,created) values(?,?,?,?,?,?,?)
      on conflict(key) do update set title=excluded.title,detail=excluded.detail,url=excluded.url,due=excluded.due,num=excluded.num`,
      key, oneLine(t.title), t.detail ?? '', t.url ?? '', t.due ?? null, t.num ?? null, P.today());
    const row = this.get('select * from tasks where key=?', key);
    this.event('task', `Task: ${row.title}`, row.num, actor);
    return row;
  }
  closeTask(id, state = 'done', actor = 'you') {
    need(['open', 'done', 'dismissed'].includes(state), 'A task can be open, done or dismissed.');
    const t = this.get('select * from tasks where id=?', id);
    need(t, `There is no task ${id}.`);
    this.run('update tasks set state=?, closed=? where id=?', state, state === 'open' ? null : P.today(), id);
    this.event('task', `${{ open: 'Reopened', done: 'Done', dismissed: 'Dismissed' }[state]}: ${t.title}`, t.num, actor);
    return this.get('select * from tasks where id=?', id);
  }
  putOutreach(o, actor = 'you') {
    need(oneLine(o.person) && oneLine(o.org), 'Outreach needs a person and a company.');
    const status = o.status ?? 'draft';
    need(['draft', 'scheduled', 'sent', 'replied', 'bounced'].includes(status), 'Outreach status: draft, scheduled, sent, replied or bounced.');
    need(!o.on_date || DATE.test(o.on_date), 'Write the date as YYYY-MM-DD.');
    const key = o.key || `outreach:${oneLine(o.person)}:${oneLine(o.org)}`.toLowerCase();
    this.run(`insert into outreach(key,person,org,role,channel,contact,status,on_date,num,message,reply) values(?,?,?,?,?,?,?,?,?,?,?)
      on conflict(key) do update set role=excluded.role,channel=excluded.channel,contact=excluded.contact,status=excluded.status,on_date=excluded.on_date,
      num=excluded.num,message=excluded.message,reply=excluded.reply`,
      key, oneLine(o.person), oneLine(o.org), o.role ?? '', o.channel ?? 'Email', o.contact ?? '', status, o.on_date ?? null, o.num ?? null, o.message ?? '', o.reply ?? '');
    this.event('outreach', `${status[0].toUpperCase() + status.slice(1)}: ${oneLine(o.person)}, ${oneLine(o.org)}`, o.num ?? null, actor);
    return this.get('select * from outreach where key=?', key);
  }
  setOutreach(id, status, reply, actor = 'you') {
    const o = this.get('select * from outreach where id=?', id);
    need(o, `There is no outreach message ${id}.`);
    return this.putOutreach({ ...o, status, reply: reply ?? o.reply }, actor);
  }

  leads(state = null) { return this.all("select * from leads where (? is null or state=?) order by state='new' desc, id desc limit 300", state, state); }
  shared(leads = []) { return shareable({ today: P.today(), applications: this.all('select company,role,location,date,stage,company_key from applications order by num desc'), leads }, (k) => this.capFor(k)); }
  // Text in a lead comes from outside, so it is stored as plain, shortened text and never treated as instructions.
  putLead(x, source, received = Date.now()) {
    const l = cleanLead(x);
    if (this.get('select 1 from leads where url=?', l.url)) return null;
    const why = problem(this.shared(), l);
    this.run('insert into leads(url,company,role,location,pay,posted,note,source,received,state,why,closed) values(?,?,?,?,?,?,?,?,?,?,?,?)',
      l.url, l.company, l.role, l.location, l.pay, l.posted, l.note, source, received, why ? 'skipped' : 'new', why ?? '', why ? P.today() : null);
    if (!why) this.event('lead', `New lead: ${l.company || new URL(l.url).hostname}${l.role ? `, ${l.role}` : ''}`, null, source);
    return why ? null : this.get('select * from leads where url=?', l.url);
  }
  closeLead(id, state, why = '') {
    need(['new', 'applied', 'skipped'].includes(state), 'A lead can be new, applied or skipped.');
    need(this.get('select 1 from leads where id=?', id), `There is no lead ${id}.`);
    this.run('update leads set state=?, why=?, closed=? where id=?', state, oneLine(why).slice(0, 300), state === 'new' ? null : P.today(), id);
    return this.get('select * from leads where id=?', id);
  }
  // A lead that has since been applied to closes itself.
  settleLeads() {
    const open = this.all("select * from leads where state='new'"); if (!open.length) return;
    const share = this.shared();
    for (const l of open) { const why = problem(share, l); if (why?.startsWith('Already applied')) this.run("update leads set state='applied', why=?, closed=? where id=?", why, P.today(), l.id); }
  }

  progressKey(company, role) { return `${P.companyKey(company)}|${oneLine(role).toLowerCase()}`; }
  // Records the last finished step so a different assistant can continue, and stops two working on one job.
  saveProgress({ company, role, url = '', step }, agent) {
    need(oneLine(company) && oneLine(role) && oneLine(step), 'Progress needs a company, a role and a step.');
    const key = this.progressKey(company, role);
    return this.tx(() => {
      const cur = this.get('select * from progress where key=?', key);
      need(!cur || cur.agent === agent || Date.now() - cur.updated > 30 * 60e3, `${cur?.agent} is working on this job right now. Pick another one.`);
      this.run('insert or replace into progress values(?,?,?,?,?,?,?)', key, oneLine(company), oneLine(role), url || cur?.url || '', oneLine(step), agent, Date.now());
      return this.get('select * from progress where key=?', key);
    });
  }
  sawAssistant(name) {
    this.tx(() => {
      const cur = JSON.parse(this.get("select value from meta where key='assistants'")?.value ?? '{}');
      cur[name] = Date.now();
      this.run("insert or replace into meta values('assistants',?)", JSON.stringify(cur));
    });
  }
  summary() {
    const n = (sql) => this.get(sql).n;
    const stages = Object.fromEntries(P.STAGES.map((s) => [s, 0]));
    for (const r of this.all('select stage, count(*) n from applications group by stage')) stages[r.stage] = r.n;
    return { total: n('select count(*) n from applications'), stages, open_tasks: n("select count(*) n from tasks where state='open'"),
      set_aside_waiting: this.setAside.filter((s) => s.kind === 'waiting').length };
  }
}
