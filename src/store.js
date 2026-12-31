// One workspace = a folder with applications/tracker.md. Markdown is the record; SQLite is a fast index
// plus the things markdown never held (tasks, outreach state, private notes, activity).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import * as parse from './parse.js';
import * as rules from '../public/js/rules.js';
import { cleanLead, jobUrl, problem, shareable } from './leadcore.js';
import { editProfile, parseProfile, profileReady } from './profile.js';

const P = { ...parse, ...rules };
const { realDate } = rules;

const DEFAULTS = {
  title: 'My job search',
  homeLabel: 'Near home',
  homePlaces: [],
  companyCap: 6,
  companyCaps: {},
  companyNotes: {},
  midLevelTarget: null,
  quietAfterDays: 14,
  weeklyGoal: null,
  leadBrief: '',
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
create table if not exists interviews(id integer primary key, num integer not null, on_date text not null, at_time text default '', minutes integer default 45,
  kind text default 'Interview', who text default '', place text default '', note text default '');
create table if not exists reached(num integer, stage text, on_date text, primary key(num, stage));
create table if not exists hidden_moves(key text primary key, at integer);
create table if not exists meta(key text primary key, value text);`;

const oneLine = (s) =>
  String(s ?? '')
    .replace(/\|/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
// Files saved on Windows end their lines differently. Everything inside the app uses one kind.
const read = (f) => {
  try {
    return fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  } catch {
    return '';
  }
};
const given = (x) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined));
const need = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const DATE = /^\d{4}-\d\d-\d\d$/;
const HOLD = 30 * 60e3; // how long an assistant keeps a job to itself after its last step
const STATUS_TEXT = {
  submitted: 'Submitted',
  assessment: 'Assessment',
  moving: '**Moving forward**',
  interview: '**Interview**',
  offer: '**Offer**',
  rejected: 'Rejected',
  closed: 'Closed',
  duplicate: 'Duplicate',
};

// Writes to a second file first, so a crash can never leave half a file behind.
// The file keeps the line endings it had.
function writeSafe(f, text) {
  const crlf = fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('\r\n');
  const temp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(temp, crlf ? text.replace(/\r?\n/g, '\r\n') : text);
  for (let tries = 5; ; tries--) {
    try {
      return fs.renameSync(temp, f);
    } catch (e) {
      // On Windows, a virus scanner or editor can hold the file for a moment.
      if (!tries || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) {
        fs.rmSync(temp, { force: true });
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60);
    }
  }
}
function insertRows(text, rows) {
  const lines = text.split('\n');
  let at = lines.findLastIndex((l) => /^\|\s*\d+\s*\|/.test(l));
  if (at < 0) at = lines.findIndex((l) => /^\|[\s|:-]+\|$/.test(l));
  need(at >= 0, 'tracker.md has no table to add to.');
  lines.splice(at + 1, 0, ...rows);
  return lines.join('\n');
}
function pdfBytes(base64) {
  const b = Buffer.from(String(base64), 'base64');
  need(b.subarray(0, 5).toString() === '%PDF-', 'The resume must be a PDF file.');
  need(b.length <= 8e6, 'The resume is larger than 8 MB.');
  return b;
}

export class Store {
  constructor(root) {
    this.root = path.resolve(root);
    this.appsDir = path.join(this.root, 'applications');
    this.tracker = path.join(this.appsDir, 'tracker.md');
    need(
      fs.existsSync(this.tracker),
      `No job search found in ${this.root}. Run "huntboard init" there first.`,
    );
    this.configFile = path.join(this.root, 'huntboard.json');
    this.profileFile = path.join(this.root, 'PROFILE.md');
    this.readConfig();
    this.dataDir = path.join(this.root, '.huntboard');
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.db = new DatabaseSync(path.join(this.dataDir, 'huntboard.db'));
    this.db.exec('pragma busy_timeout=8000');
    // SQLite does not wait here by itself when two programs open a new database at the same moment.
    for (let tries = 0; ; tries++) {
      try {
        this.db.exec('pragma journal_mode=wal');
        break;
      } catch (e) {
        if (e.errcode !== 5 || tries > 200) throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 + Math.random() * 20);
      }
    }
    this.tx(() => this.db.exec(SCHEMA));
    this.sync();
  }
  readConfig() {
    let own;
    try {
      own = JSON.parse(read(this.configFile) || '{}');
    } catch (e) {
      // A half-saved file must not take the board down while it is running.
      if (this.config) return;
      throw new Error(`huntboard.json is not valid JSON: ${e.message}`);
    }
    this.config = { ...DEFAULTS, ...own };
  }
  all(sql, ...a) {
    return this.db.prepare(sql).all(...a);
  }
  get(sql, ...a) {
    return this.db.prepare(sql).get(...a);
  }
  run(sql, ...a) {
    return this.db.prepare(sql).run(...a);
  }
  // Holds the write lock for all of "fn". The board and every assistant are separate programs, so anything that
  // reads the tracker and then changes it must do both inside one of these, or a row can be lost.
  tx(fn) {
    if (this.inTx) return fn();
    this.db.exec('begin immediate');
    this.inTx = true;
    try {
      const r = fn();
      this.db.exec('commit');
      return r;
    } catch (e) {
      this.db.exec('rollback');
      this.seen = null;
      throw e;
    } finally {
      this.inTx = false;
    }
  }
  event(kind, text, num = null, actor = 'you') {
    this.run(
      'insert into events(at,kind,num,text,actor) values(?,?,?,?,?)',
      Date.now(),
      kind,
      num,
      text,
      actor,
    );
  }

  fingerprint() {
    const stamp = (f) => {
      try {
        return fs.statSync(f).mtimeMs;
      } catch {
        return 0;
      }
    };
    return [
      this.tracker,
      this.appsDir,
      this.configFile,
      this.profileFile,
      path.join(this.appsDir, 'contract_track.md'),
      path.join(this.appsDir, 'outreach.md'),
    ]
      .map(stamp)
      .join(':');
  }
  sync() {
    return this.tx(() => this.readFiles());
  }
  readFiles() {
    const stamp = this.fingerprint(); // taken first, so a change made while reading is noticed next time
    this.readConfig();
    const md = read(this.tracker);
    const apps = P.parseTracker(md, this.config);
    const contracts = P.parseContracts(read(path.join(this.appsDir, 'contract_track.md')));
    const outreach = P.parseOutreach(read(path.join(this.appsDir, 'outreach.md')));
    const contractNums = new Set(contracts.map((c) => c.num));
    {
      const before = new Map(this.all('select num,stage,status from applications').map((r) => [r.num, r]));
      this.run('delete from applications');
      const ins = this.db.prepare(
        'insert or replace into applications values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      );
      for (const a of apps) {
        if (contractNums.has(a.num)) a.track = 'contract';
        ins.run(
          a.num,
          a.date,
          a.company,
          a.role,
          a.location,
          a.via,
          a.status,
          a.stage,
          a.decided_on,
          a.folder,
          a.company_key,
          a.source,
          a.level,
          a.place,
          a.track,
        );
        if (P.PROGRESS.has(a.stage))
          this.run('insert or ignore into reached values(?,?,?)', a.num, a.stage, P.today());
        const old = before.get(a.num);
        if (before.size && !old)
          this.event('applied', `Applied to ${a.company}: ${a.role}`, a.num, 'tracker');
        else if (old && old.stage !== a.stage)
          this.event('status', `${a.company}: ${a.status}`, a.num, 'tracker');
      }
      this.run('delete from contracts');
      for (const c of contracts)
        this.run(
          'insert or replace into contracts values(?,?,?,?,?,?)',
          c.num,
          c.vendor,
          c.client,
          c.rate,
          c.rtr,
          c.note,
        );
      // Never overwrite outreach that already exists: the board may know about a reply the file does not.
      for (const o of outreach)
        this.run(
          'insert or ignore into outreach(key,person,org,role,channel,contact,status,on_date,num,message) values(?,?,?,?,?,?,?,?,?,?)',
          o.key,
          o.person,
          o.org,
          o.role,
          o.channel,
          o.contact,
          o.status,
          o.on_date,
          o.num,
          o.message,
        );
    }
    // Other tools may log an application straight into the file, so clear its "in progress" entry here too.
    const sent = new Set(apps.map((a) => `${a.company_key}|${P.roleKey(a.role)}`));
    for (const p of this.all('select key,company,role,step from progress'))
      if (/^submitted/i.test(p.step) || sent.has(`${P.companyKey(p.company)}|${P.roleKey(p.role)}`))
        this.run('delete from progress where key=?', p.key);
    this.settleLeads();
    this.replies = P.parseReplies(md);
    this.setAside = this.readSetAside(new Set(apps.map((a) => a.folder)));
    this.seen = stamp;
    return apps.length;
  }

  // Folders that were prepared but never became an application.
  readSetAside(sentFolders) {
    const out = [];
    for (const f of fs.readdirSync(this.appsDir, { withFileTypes: true })) {
      if (!f.isDirectory() || !DATE.test(f.name.slice(0, 10)) || sentFolders.has(f.name)) continue;
      const dir = path.join(this.appsDir, f.name);
      const kind = [
        ['NEEDS_USER.md', 'waiting'],
        ['NOT_SENT.md', 'held'],
        ['SKIPPED.md', 'skipped'],
      ].find(([n]) => fs.existsSync(path.join(dir, n)));
      const jd =
        read(path.join(dir, 'jd.txt'))
          .split('\n')
          .find((l) => l.trim()) ?? '';
      const text = kind ? read(path.join(dir, kind[0])) : '';
      const [, company, ...role] = f.name.split('_');
      out.push({
        folder: f.name,
        date: f.name.slice(0, 10),
        kind: kind?.[1] ?? 'prepared',
        company: company ?? f.name,
        role: role.join(' ').replace(/-/g, ' '),
        title: jd.slice(0, 160),
        text,
        url: text.match(/https?:\/\/[^\s)>\]]+/)?.[0] ?? '',
      });
    }
    return out.sort((a, b) => b.folder.localeCompare(a.folder));
  }

  state() {
    return {
      today: P.today(),
      config: this.config,
      setAside: this.setAside,
      replies: this.replies,
      applications: this
        .all(`select a.*, n.note, c.vendor, c.client, c.rate, c.note as contract_note from applications a
        left join notes n on n.num=a.num left join contracts c on c.num=a.num order by a.num desc`),
      tasks: this.all("select * from tasks order by state='open' desc, due is null, due, id"),
      outreach: this.all('select * from outreach order by on_date desc, id'),
      progress: this.all('select * from progress order by updated desc'),
      leads: this.leads(),
      interviews: this.all('select * from interviews order by on_date, at_time'),
      reached: this.all('select num, stage from reached'),
      hiddenMoves: this.all('select key from hidden_moves').map((x) => x.key),
      ready: { profile: fs.existsSync(this.profileFile) ? profileReady(read(this.profileFile)) : null },
      events: this.all('select * from events order by id desc limit 60'),
      assistants: JSON.parse(this.get("select value from meta where key='assistants'")?.value ?? '{}'),
      workspace: this.root,
    };
  }
  application(num) {
    const a = this.get(
      'select a.*, n.note, c.client, c.rate, c.note as contract_note from applications a left join notes n on n.num=a.num left join contracts c on c.num=a.num where a.num=?',
      num,
    );
    need(a, `There is no application #${num}.`);
    const file = (n) => (a.folder ? read(path.join(this.appsDir, a.folder, n)) : '');
    return {
      ...a,
      sent: file('application.md'),
      jd: file('jd.txt'),
      cover: file('cover_letter.txt'),
      prep: file('prep.md'),
      interviews: this.all('select * from interviews where num=? order by on_date, at_time', num),
      hasResume: !!this.resumePath(a),
      siblings: this.all(
        'select num,date,role,status,stage from applications where company_key=? and num<>? order by num desc',
        a.company_key,
        num,
      ),
      outreach: this.all('select * from outreach where num=?', num),
    };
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
    const rows = this.all(
      'select num,date,company,role,status,stage,company_key from applications order by num desc',
    ).filter((r) => r.company_key === key || ` ${r.company_key} `.includes(` ${key} `));
    const active = rows.filter((r) => P.OPEN.has(r.stage)).length;
    const cap = this.capFor(key);
    const same = role ? rows.filter((r) => P.roleKey(r.role) === P.roleKey(role)) : [];
    const note = Object.entries(this.config.companyNotes).find(([n]) => P.companyKey(n) === key)?.[1] ?? null;
    return {
      company,
      active,
      cap,
      atCap: active >= cap,
      sameRole: same.map((r) => r.num),
      note,
      applications: rows.map(({ num, date, company, role, status }) => ({
        num,
        date,
        company,
        role,
        status,
      })),
    };
  }

  editTracker(fn) {
    this.tx(() => {
      const next = fn(read(this.tracker));
      const dir = path.join(this.dataDir, 'backups');
      const backup = path.join(dir, `tracker-${P.today()}.md`);
      fs.mkdirSync(dir, { recursive: true });
      if (!fs.existsSync(backup)) fs.copyFileSync(this.tracker, backup);
      writeSafe(this.tracker, next);
      this.sync();
    });
  }
  addApplication(x, actor = 'you') {
    return this.tx(() => this.logApplication(x, actor));
  }
  logApplication(x, actor) {
    if (this.fingerprint() !== this.seen) this.sync(); // another program may have added a row a moment ago
    const f = Object.fromEntries(['company', 'role', 'location', 'via'].map((k) => [k, oneLine(x[k])]));
    for (const k of ['company', 'role', 'location', 'via']) need(f[k], `Missing ${k}.`);
    const c = this.checkCompany(f.company, f.role);
    need(
      !c.sameRole.length || x.allow_duplicate,
      `Already applied to this role at ${f.company}: #${c.sameRole.join(', #')}. Not added.`,
    );
    need(
      !c.atCap || x.allow_over_cap,
      `${f.company} already has ${c.active} active applications (limit ${c.cap}). Not added.`,
    );
    const busy = this.get(
      'select agent, updated from progress where key=?',
      this.progressKey(f.company, f.role),
    );
    need(
      actor === 'you' || !busy || busy.agent === actor || Date.now() - busy.updated > HOLD,
      `${busy?.agent} is working on this job right now. Not added.`,
    );
    const date = x.date || P.today();
    need(realDate(date) && date <= P.today(), 'The date must be today or earlier, written as YYYY-MM-DD.');
    const resume = x.resume ? pdfBytes(x.resume) : null;
    const slug = (s) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 50);
    const taken = new Set(this.all('select folder from applications').map((a) => a.folder));
    const used = (n) =>
      taken.has(n) ||
      ['application.md', 'SKIPPED.md'].some((m) => fs.existsSync(path.join(this.appsDir, n, m)));
    // The name goes into the tracker's table as a link, so nothing that could break out of either is allowed.
    need(
      !x.folder || /^(?!\.)[^|()[\]\\\p{Cc}]{1,150}$/u.test(path.basename(x.folder)),
      'That folder name cannot be used. Leave out brackets, | and line breaks.',
    );
    need(
      !x.folder || !taken.has(path.basename(x.folder)),
      'That folder already belongs to another application.',
    );
    let folder = x.folder
      ? path.basename(x.folder)
      : `${date}_${slug(f.company) || 'company'}_${slug(f.role) || 'role'}`;
    // A second application to the same job on one day must not share the first one's answers.
    for (let n = 2, base = folder; !x.folder && used(folder); n++) folder = `${base}-${n}`;
    let num;
    this.editTracker((t) => {
      num = Math.max(0, ...P.parseTracker(t).map((a) => a.num)) + 1;
      const row = `| ${num} | ${date} | ${f.company} | ${f.role} | ${f.location} | ${f.via} | Submitted | [link](${folder}/application.md) |`;
      return insertRows(t, [row]);
    });
    const dir = path.join(this.appsDir, folder);
    fs.mkdirSync(dir, { recursive: true });
    const put = (n, body) => {
      if (body && !fs.existsSync(path.join(dir, n))) fs.writeFileSync(path.join(dir, n), body);
    };
    put(
      'application.md',
      `# ${f.company} - ${f.role}\nSubmitted ${date}. ${x.url ?? ''}\n\n## Answers\n${x.answers ?? 'Not recorded.'}\n`,
    );
    put('jd.txt', x.job_description);
    if (resume) fs.writeFileSync(path.join(dir, 'resume_sent.pdf'), resume);
    this.run('delete from progress where key=?', this.progressKey(f.company, f.role));
    this.run("update events set actor=? where num=? and kind='applied'", actor, num);
    return { num, folder };
  }
  setStage(num, stage, detail = '', actor = 'you') {
    need(P.STAGES.includes(stage), `Unknown status "${stage}". Use one of: ${P.STAGES.join(', ')}.`);
    const a = this.get('select * from applications where num=?', num);
    need(a, `There is no application #${num}.`);
    const word = STATUS_TEXT[stage];
    const extra = oneLine(detail);
    const text =
      stage === 'submitted'
        ? word + (extra ? ` (${extra})` : '')
        : `${word} ${P.today()}${extra ? `: ${extra}` : ''}`;
    this.editRow(num, (c) => {
      c[7] = ` ${text} `;
      return c;
    });
    this.run(
      "update events set actor=? where id=(select max(id) from events where num=? and kind='status')",
      actor,
      num,
    );
    return this.get('select num,company,role,status,stage from applications where num=?', num);
  }
  // Fixes a typing mistake in the record. The status has its own method because it also carries a date.
  editApplication(num, x) {
    const old = this.get('select * from applications where num=?', num);
    need(old, `There is no application #${num}.`);
    const next = Object.fromEntries(
      ['date', 'company', 'role', 'location', 'via'].map((k) => [
        k,
        x[k] === undefined ? old[k] : oneLine(x[k]),
      ]),
    );
    for (const [k, v] of Object.entries(next)) need(v, `Missing ${k}.`);
    need(
      realDate(next.date) && next.date <= P.today(),
      'The date must be today or earlier, written as YYYY-MM-DD.',
    );
    this.editRow(num, (c) => {
      [c[2], c[3], c[4], c[5], c[6]] = [next.date, next.company, next.role, next.location, next.via].map(
        (v) => ` ${v} `,
      );
      return c;
    });
    return this.get('select * from applications where num=?', num);
  }
  // Takes the row out of the tracker. The saved folder stays, with a note about why it is there.
  removeApplication(num) {
    const a = this.get('select * from applications where num=?', num);
    need(a, `There is no application #${num}.`);
    const dir = a.folder && path.join(this.appsDir, path.basename(a.folder));
    if (dir && fs.existsSync(dir))
      fs.writeFileSync(path.join(dir, 'SKIPPED.md'), `Removed from the board on ${P.today()}.\n`);
    this.tx(() => {
      for (const t of ['notes', 'interviews', 'reached']) this.run(`delete from ${t} where num=?`, num);
      for (const t of ['tasks', 'outreach', 'events']) this.run(`update ${t} set num=null where num=?`, num);
    });
    this.editRow(num, () => null);
    this.event('removed', `Removed ${a.company}: ${a.role}`);
    return { num };
  }
  saveResume(num, base64) {
    const a = this.get('select * from applications where num=?', num);
    need(a?.folder, 'This application has no folder to keep a resume in.');
    const dir = path.join(this.appsDir, path.basename(a.folder)),
      bytes = pdfBytes(base64);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'resume_sent.pdf'), bytes);
  }
  editRow(num, fn) {
    this.editTracker((t) =>
      t
        .split('\n')
        .flatMap((l) => {
          if (Number(l.match(/^\|\s*(\d+)\s*\|/)?.[1]) !== Number(num)) return [l];
          const c = fn(l.split('|'));
          return c ? [c.join('|')] : [];
        })
        .join('\n'),
    );
  }

  // Adds many rows at once, for people who kept a spreadsheet until now.
  importApplications(
    rows,
    { actor = 'you', dayFirst = P.dayComesFirst([].concat(rows ?? []).map((r) => r?.date)) } = {},
  ) {
    return this.tx(() => this.addRows(rows, actor, dayFirst));
  }
  addRows(rows, actor, dayFirst) {
    need(Array.isArray(rows) && rows.length, 'There is nothing to import.');
    need(rows.length <= 3000, 'Import at most 3,000 rows at a time.');
    const norm = (c, r) =>
      `${P.companyKey(c)}|${r
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}+#]+/gu, ' ')
        .trim()}`;
    const have = new Set(
      this.all('select company, role from applications').map((a) => norm(a.company, a.role)),
    );
    const good = [],
      skipped = [];
    rows.forEach((x, i) => {
      const company = oneLine(x.company),
        role = oneLine(x.role),
        key = norm(company, role);
      const skip = (why) => skipped.push({ row: i + 2, company, role, why });
      if (!company || !role) return skip('No company or job title.');
      if (have.has(key)) return skip('Already on the board.');
      const stage = P.importStage(x.status);
      if (!stage) return skip('Not applied to yet.');
      const date = P.importDate(x.date, dayFirst);
      if (x.date && !date) return skip(`Could not read the date "${oneLine(x.date).slice(0, 30)}".`);
      if (date > P.today()) return skip('The date is in the future.');
      have.add(key);
      good.push({
        company,
        role,
        status: STATUS_TEXT[stage],
        date: date ?? P.today(),
        location: oneLine(x.location) || 'Not recorded',
        via: oneLine(x.via) || 'Not recorded',
        url: jobUrl(x.url),
        note: String(x.note ?? '').trim(),
      });
    });
    if (!good.length) return { added: 0, skipped };
    good.sort((a, b) => a.date.localeCompare(b.date));
    let num;
    const last = this.get('select max(id) n from events').n ?? 0;
    this.editTracker((t) => {
      num = Math.max(0, ...P.parseTracker(t).map((a) => a.num));
      return insertRows(
        t,
        good.map(
          (g) =>
            `| ${++num} | ${g.date} | ${g.company} | ${g.role} | ${g.location} | ${g.via} | ${g.status} | [link](${(g.folder = `${g.date}_import-${(g.num = num)}`)}/application.md) |`,
        ),
      );
    });
    for (const g of good) {
      if (g.note) this.setNote(g.num, g.note);
      if (!g.url) continue;
      fs.mkdirSync(path.join(this.appsDir, g.folder), { recursive: true });
      fs.writeFileSync(
        path.join(this.appsDir, g.folder, 'application.md'),
        `# ${g.company} - ${g.role}\nSubmitted ${g.date}. ${g.url}\n\n## Answers\nImported from a spreadsheet, so the answers were not saved.\n`,
      );
    }
    this.run("delete from events where id>? and kind='applied'", last); // one line in the log, not hundreds
    this.event('import', `Imported ${good.length} applications`, null, actor);
    this.seen = this.fingerprint();
    return { added: good.length, skipped };
  }

  putInterview(x, actor = 'you') {
    const a = this.get('select * from applications where num=?', x.num);
    need(a, `There is no application #${x.num}.`);
    need(realDate(x.on_date), 'Choose the date of the interview.');
    need(!x.at_time || /^([01]\d|2[0-3]):[0-5]\d$/.test(x.at_time), 'Write the time as HH:MM.');
    const minutes = Number(x.minutes || 45);
    need(Number.isInteger(minutes) && minutes >= 5 && minutes <= 600, 'The length must be 5 to 600 minutes.');
    const v = [
      a.num,
      x.on_date,
      x.at_time ?? '',
      minutes,
      oneLine(x.kind) || 'Interview',
      oneLine(x.who),
      oneLine(x.place),
      String(x.note ?? '').trim(),
    ];
    let id = Number(x.id) || null;
    if (id) {
      need(this.get('select 1 from interviews where id=?', id), `There is no interview ${id}.`);
      this.run(
        'update interviews set num=?,on_date=?,at_time=?,minutes=?,kind=?,who=?,place=?,note=? where id=?',
        ...v,
        id,
      );
    } else {
      // An assistant may report the same interview twice.
      const same = this.get(
        'select id from interviews where num=? and on_date=? and at_time=?',
        v[0],
        v[1],
        v[2],
      );
      if (same) return this.putInterview({ ...x, id: same.id }, actor);
      id = Number(
        this.run(
          'insert into interviews(num,on_date,at_time,minutes,kind,who,place,note) values(?,?,?,?,?,?,?,?)',
          ...v,
        ).lastInsertRowid,
      );
      this.event(
        'interview',
        `${v[4]} with ${a.company} on ${x.on_date}${x.at_time ? ` at ${x.at_time}` : ''}`,
        a.num,
        actor,
      );
      if (['submitted', 'assessment', 'moving'].includes(a.stage))
        this.setStage(a.num, 'interview', `${v[4]} ${x.on_date}`, actor);
    }
    return this.get('select * from interviews where id=?', id);
  }
  removeInterview(id) {
    need(this.get('select 1 from interviews where id=?', id), `There is no interview ${id}.`);
    this.run('delete from interviews where id=?', id);
    return { id };
  }
  savePrep(num, text) {
    const a = this.get('select * from applications where num=?', num);
    need(a?.folder, `Application #${num} has no folder to keep notes in.`);
    need(String(text ?? '').trim(), 'The notes are empty.');
    const dir = path.join(this.appsDir, path.basename(a.folder));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'prep.md'), `${String(text).trim()}\n`);
    return { num, saved: true };
  }
  hideMove(key) {
    need(/^[a-z]+:[\w-]{1,40}$/.test(key ?? ''), 'Unknown suggestion.');
    this.run('insert or replace into hidden_moves values(?,?)', key, Date.now());
  }

  profile() {
    const md = read(this.profileFile);
    return { exists: !!md, ready: profileReady(md), ...parseProfile(md) };
  }
  saveProfile(x, template = '') {
    const md = read(this.profileFile) || template;
    need(md, 'There is no PROFILE.md in this folder.');
    writeSafe(this.profileFile, editProfile(md, x));
    return this.profile();
  }
  saveSettings(x) {
    const whole = (v, lo, hi, msg) => {
      need(Number.isInteger(v) && v >= lo && v <= hi, msg);
      return v;
    };
    const next = {};
    if (x.title !== undefined) next.title = oneLine(x.title) || DEFAULTS.title;
    if (x.homeLabel !== undefined) next.homeLabel = oneLine(x.homeLabel) || DEFAULTS.homeLabel;
    if (x.homePlaces !== undefined)
      next.homePlaces = [].concat(x.homePlaces).map(oneLine).filter(Boolean).slice(0, 50);
    if (x.companyCap !== undefined)
      next.companyCap = whole(x.companyCap, 1, 99, 'The company limit must be 1 to 99.');
    if (x.quietAfterDays !== undefined)
      next.quietAfterDays = whole(x.quietAfterDays, 1, 120, 'Quiet days must be 1 to 120.');
    if (x.weeklyGoal !== undefined)
      next.weeklyGoal =
        x.weeklyGoal === null ? null : whole(x.weeklyGoal, 1, 500, 'The weekly goal must be 1 to 500.');
    if (x.leadBrief !== undefined) next.leadBrief = String(x.leadBrief).trim().slice(0, 4000);
    const own = JSON.parse(read(this.configFile) || '{}'); // keep keys this page does not show
    writeSafe(this.configFile, JSON.stringify({ ...own, ...next }, null, 2) + '\n');
    this.sync();
    return this.config;
  }

  setNote(num, note) {
    need(this.get('select 1 from applications where num=?', num), `There is no application #${num}.`);
    if (String(note).trim())
      this.run(
        'insert into notes values(?,?) on conflict(num) do update set note=excluded.note',
        num,
        String(note),
      );
    else this.run('delete from notes where num=?', num);
  }

  putTask(t, actor = 'you') {
    need(oneLine(t.title), 'A task needs a title.');
    const key = t.key || `task:${oneLine(t.title).toLowerCase()}`;
    t = { ...this.get('select * from tasks where key=?', key), ...given(t) };
    need(!t.due || realDate(t.due), 'Write the due date as YYYY-MM-DD.');
    need(!t.url || /^https?:\/\//.test(t.url), 'The link must start with http:// or https://.');
    // Refreshing a task must not reopen one the person already finished.
    this.run(
      `insert into tasks(key,title,detail,url,due,num,created) values(?,?,?,?,?,?,?)
      on conflict(key) do update set title=excluded.title,detail=excluded.detail,url=excluded.url,due=excluded.due,num=excluded.num`,
      key,
      oneLine(t.title),
      t.detail ?? '',
      t.url ?? '',
      t.due ?? null,
      t.num ?? null,
      P.today(),
    );
    const row = this.get('select * from tasks where key=?', key);
    this.event('task', `Task: ${row.title}`, row.num, actor);
    return row;
  }
  closeTask(id, state = 'done', actor = 'you') {
    need(['open', 'done', 'dismissed'].includes(state), 'A task can be open, done or dismissed.');
    const t = this.get('select * from tasks where id=?', id);
    need(t, `There is no task ${id}.`);
    this.run('update tasks set state=?, closed=? where id=?', state, state === 'open' ? null : P.today(), id);
    this.event(
      'task',
      `${{ open: 'Reopened', done: 'Done', dismissed: 'Dismissed' }[state]}: ${t.title}`,
      t.num,
      actor,
    );
    return this.get('select * from tasks where id=?', id);
  }
  putOutreach(o, actor = 'you') {
    need(oneLine(o.person) && oneLine(o.org), 'Outreach needs a person and a company.');
    const key = o.key || `outreach:${oneLine(o.person)}:${oneLine(o.org)}`.toLowerCase();
    // A second report about the same person must not erase what is already known.
    o = { ...this.get('select * from outreach where key=?', key), ...given(o) };
    const status = o.status ?? 'draft';
    need(
      ['draft', 'scheduled', 'sent', 'replied', 'bounced'].includes(status),
      'Outreach status: draft, scheduled, sent, replied or bounced.',
    );
    need(!o.on_date || realDate(o.on_date), 'Write the date as YYYY-MM-DD.');
    this.run(
      `insert into outreach(key,person,org,role,channel,contact,status,on_date,num,message,reply) values(?,?,?,?,?,?,?,?,?,?,?)
      on conflict(key) do update set role=excluded.role,channel=excluded.channel,contact=excluded.contact,status=excluded.status,on_date=excluded.on_date,
      num=excluded.num,message=excluded.message,reply=excluded.reply`,
      key,
      oneLine(o.person),
      oneLine(o.org),
      o.role ?? '',
      o.channel ?? 'Email',
      o.contact ?? '',
      status,
      o.on_date ?? null,
      o.num ?? null,
      o.message ?? '',
      o.reply ?? '',
    );
    this.event(
      'outreach',
      `${status[0].toUpperCase() + status.slice(1)}: ${oneLine(o.person)}, ${oneLine(o.org)}`,
      o.num ?? null,
      actor,
    );
    return this.get('select * from outreach where key=?', key);
  }
  setOutreach(id, status, reply, actor = 'you') {
    const o = this.get('select * from outreach where id=?', id);
    need(o, `There is no outreach message ${id}.`);
    return this.putOutreach({ ...o, status, reply: reply ?? o.reply }, actor);
  }

  leads(state = null) {
    return this.all(
      "select * from leads where (? is null or state=?) order by state='new' desc, id desc limit 300",
      state,
      state,
    );
  }
  shared(leads = []) {
    return shareable(
      {
        today: P.today(),
        applications: this.all(
          'select company,role,location,date,stage,company_key from applications order by num desc',
        ),
        leads,
      },
      (k) => this.capFor(k),
    );
  }
  // Text in a lead comes from outside, so it is stored as plain, shortened text and never treated as instructions.
  putLead(x, source, received = Date.now()) {
    const l = cleanLead(x);
    if (this.get('select 1 from leads where url=?', l.url)) return null;
    const why = problem(this.shared(), l);
    this.run(
      'insert into leads(url,company,role,location,pay,posted,note,source,received,state,why,closed) values(?,?,?,?,?,?,?,?,?,?,?,?)',
      l.url,
      l.company,
      l.role,
      l.location,
      l.pay,
      l.posted,
      l.note,
      source,
      received,
      why ? 'skipped' : 'new',
      why ?? '',
      why ? P.today() : null,
    );
    if (!why)
      this.event(
        'lead',
        `New lead: ${l.company || new URL(l.url).hostname}${l.role ? `, ${l.role}` : ''}`,
        null,
        source,
      );
    return why ? null : this.get('select * from leads where url=?', l.url);
  }
  whyNoLead(x) {
    return this.get('select why from leads where url=?', jobUrl(x.url))?.why || 'It is already on the list.';
  }
  closeLead(id, state, why = '') {
    need(['new', 'applied', 'skipped'].includes(state), 'A lead can be new, applied or skipped.');
    need(this.get('select 1 from leads where id=?', id), `There is no lead ${id}.`);
    this.run(
      'update leads set state=?, why=?, closed=? where id=?',
      state,
      oneLine(why).slice(0, 300),
      state === 'new' ? null : P.today(),
      id,
    );
    return this.get('select * from leads where id=?', id);
  }
  // A lead that has since been applied to closes itself.
  settleLeads() {
    const open = this.all("select * from leads where state='new'");
    if (!open.length) return;
    const share = this.shared();
    for (const l of open) {
      const why = problem(share, l);
      if (why?.startsWith('Already applied'))
        this.run("update leads set state='applied', why=?, closed=? where id=?", why, P.today(), l.id);
    }
  }

  progressKey(company, role) {
    return `${P.companyKey(company)}|${oneLine(role).toLowerCase()}`;
  }
  // Records the last finished step so a different assistant can continue, and stops two working on one job.
  saveProgress({ company, role, url = '', step }, agent) {
    need(oneLine(company) && oneLine(role) && oneLine(step), 'Progress needs a company, a role and a step.');
    const key = this.progressKey(company, role);
    return this.tx(() => {
      const cur = this.get('select * from progress where key=?', key);
      need(
        !cur || cur.agent === agent || Date.now() - cur.updated > HOLD,
        `${cur?.agent} is working on this job right now. Pick another one.`,
      );
      this.run(
        'insert or replace into progress values(?,?,?,?,?,?,?)',
        key,
        oneLine(company),
        oneLine(role),
        url || cur?.url || '',
        oneLine(step),
        agent,
        Date.now(),
      );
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
    for (const r of this.all('select stage, count(*) n from applications group by stage'))
      stages[r.stage] = r.n;
    return {
      total: n('select count(*) n from applications'),
      stages,
      open_tasks: n("select count(*) n from tasks where state='open'"),
      set_aside_waiting: this.setAside.filter((s) => s.kind === 'waiting').length,
    };
  }
}
