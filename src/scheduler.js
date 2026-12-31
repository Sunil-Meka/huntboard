// Starts the person's own assistant (Claude Code or Codex) at the times they chose. Lives inside the web server.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { today, PROGRESS } from '../public/js/rules.js';

export const MODES = {
  full: 'Find and apply',
  fulltime: 'Full-time only',
  contract: 'Contract only',
  replies: 'Check replies only',
};
const GRACE_MIN = 60; // a run still starts if the computer wakes up within an hour of its time
const PROMPTS = {
  full: 'Run the job search routine in INSTRUCTIONS.md from start to finish. Submit at most {target} applications.',
  fulltime:
    'Run the job search routine in INSTRUCTIONS.md for full-time jobs only. Submit at most {target} applications.',
  contract:
    'Run the job search routine in INSTRUCTIONS.md for contract jobs only. Submit at most {target} applications.',
  replies:
    'Check for replies and update the status of each application, as INSTRUCTIONS.md describes. Do not apply to anything.',
};
const TAIL =
  '\n\nThis is a scheduled run and nobody is watching. Do not wait for answers: record anything the person must do as a task on the board and move on. The number above is a ceiling, not a quota. Finish with a short report under these headings, leaving out empty ones: Needs you, Interviews and replies, Rejections, Follow-ups due, Sent (company, role, place, pay), Why fewer than the target. Say plainly if a step was skipped or failed.';
export const DEFAULT_SCHEDULE = {
  enabled: false,
  assistant: 'claude',
  unattended: false,
  browser: true,
  maxHours: 3,
  dailyLimit: 25,
  savedAt: 0,
  runs: [
    {
      id: 'morning',
      name: 'Morning',
      time: '08:00',
      days: [0, 1, 2, 3, 4, 5, 6],
      target: 8,
      mode: 'full',
      on: true,
    },
    {
      id: 'afternoon',
      name: 'Afternoon',
      time: '13:00',
      days: [0, 1, 2, 3, 4, 5, 6],
      target: 8,
      mode: 'full',
      on: true,
    },
    {
      id: 'night',
      name: 'Night',
      time: '20:00',
      days: [0, 1, 2, 3, 4, 5, 6],
      target: 9,
      mode: 'full',
      on: true,
    },
  ],
};

export function validate(x) {
  const need = (c, m) => {
    if (!c) throw new Error(m);
  };
  const int = (v, lo, hi, m) => {
    need(Number.isInteger(v) && v >= lo && v <= hi, m);
    return v;
  };
  need(['claude', 'codex'].includes(x.assistant), 'Choose Claude Code or Codex.');
  need(Array.isArray(x.runs) && x.runs.length <= 12, 'You can have up to 12 runs.');
  const runs = x.runs.map((r) => {
    const name = String(r.name ?? '')
      .trim()
      .slice(0, 40);
    need(name, 'Give every run a name.');
    need(/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time), `${name}: choose a time.`);
    need(
      Array.isArray(r.days) && r.days.length && r.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6),
      `${name}: choose at least one day.`,
    );
    need(Object.hasOwn(MODES, r.mode), `${name}: choose what it does.`);
    return {
      id: String(r.id || `run${Math.random().toString(36).slice(2, 9)}`).slice(0, 40),
      name,
      time: r.time,
      days: [...new Set(r.days)].sort(),
      target: int(r.target, 1, 50, `${name}: the target must be 1 to 50.`),
      mode: r.mode,
      on: !!r.on,
    };
  });
  need(new Set(runs.map((r) => r.id)).size === runs.length, 'Two runs share the same id.');
  return {
    enabled: !!x.enabled,
    assistant: x.assistant,
    unattended: !!x.unattended,
    browser: !!x.browser,
    maxHours: int(x.maxHours, 1, 12, 'The time limit must be 1 to 12 hours.'),
    dailyLimit: int(x.dailyLimit, 1, 100, 'The daily limit must be 1 to 100.'),
    savedAt: Date.now(),
    runs,
  };
}

const atTime = (now, hhmm) => {
  const d = new Date(now);
  const [h, m] = hhmm.split(':');
  d.setHours(+h, +m, 0, 0);
  return d;
};

export function nextRun(s, now = new Date()) {
  if (!s.enabled) return null;
  let best = null;
  for (const r of s.runs.filter((x) => x.on))
    for (let i = 0; i <= 7; i++) {
      const d = atTime(now, r.time);
      d.setDate(d.getDate() + i);
      if (d > now && r.days.includes(d.getDay())) {
        if (!best || d < best.at) best = { at: +d, id: r.id, name: r.name };
        break;
      }
    }
  return best;
}
export function dueRuns(s, now = new Date()) {
  if (!s.enabled) return [];
  return s.runs
    .filter((r) => r.on && r.days.includes(now.getDay()))
    .map((r) => ({ run: r, at: atTime(now, r.time) }))
    .filter(({ at }) => at <= now && +at >= s.savedAt)
    .map(({ run, at }) => ({
      run,
      slot: `${today(at)} ${run.time} ${run.id}`,
      late: (now - at) / 60000 > GRACE_MIN,
    }));
}

export function buildCommand(s, prompt) {
  if (s.assistant === 'codex')
    return [
      'codex',
      ['exec', ...(s.unattended ? ['--dangerously-bypass-approvals-and-sandbox'] : ['--full-auto']), prompt],
    ];
  return [
    'claude',
    [
      '-p',
      prompt,
      ...(s.browser ? ['--chrome'] : []),
      '--permission-mode',
      s.unattended ? 'bypassPermissions' : 'auto',
    ],
  ];
}
function locate(bin) {
  const dirs = [
    ...(process.env.PATH ?? '').split(path.delimiter),
    path.join(os.homedir(), '.local/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ];
  const names = process.platform === 'win32' ? [`${bin}.exe`] : [bin]; // a .cmd wrapper would need a shell, which is not safe with free text
  return dirs.flatMap((d) => names.map((n) => path.join(d, n))).find((f) => fs.existsSync(f)) ?? null;
}
// If the board itself was started from inside an assistant, do not pass that session's identity on.
function cleanEnv(bin) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CLAUDE(CODE|_)/.test(k)));
  env.PATH = [
    ...new Set([
      path.dirname(bin),
      path.dirname(process.execPath),
      ...(env.PATH ?? '').split(path.delimiter),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/usr/bin',
      '/bin',
    ]),
  ].join(path.delimiter);
  return env;
}

export class Scheduler {
  // Reads the schedule without touching a run that the board itself may have going.
  static reader(store) {
    return new Scheduler(store, { readOnly: true });
  }
  constructor(store, { launch = spawn, find = locate, readOnly = false } = {}) {
    this.store = store;
    this.launch = launch;
    this.find = find;
    this.child = null;
    this.onChange = () => {};
    store.db
      .exec(`create table if not exists runs(id integer primary key, slot text unique, name text, mode text, target integer, started integer, ended integer,
      state text, submitted integer default 0, report text default '')`);
    this.logs = path.join(store.dataDir, 'runs');
    fs.mkdirSync(this.logs, { recursive: true });
    if (!store.all('pragma table_info(runs)').some((c) => c.name === 'summary'))
      store.run('alter table runs add column summary text');
    this.onFinish = () => {};
    if (!readOnly)
      store.run(
        "update runs set state='stopped', ended=?, report='The board was restarted during this run.' where state='running'",
        Date.now(),
      );
  }
  get settings() {
    return {
      ...DEFAULT_SCHEDULE,
      ...JSON.parse(this.store.get("select value from meta where key='schedule'")?.value ?? '{}'),
    };
  }
  save(x) {
    this.store.run("insert or replace into meta values('schedule',?)", JSON.stringify(validate(x)));
    this.onChange();
    return this.settings;
  }
  state() {
    const s = this.settings;
    return {
      ...s,
      modes: MODES,
      next: nextRun(s),
      appliedToday: this.appliedToday(),
      installed: { claude: !!this.find('claude'), codex: !!this.find('codex') },
      history: this.store
        .all(
          'select id,name,mode,target,started,ended,state,submitted,report,summary from runs order by id desc limit 30',
        )
        .map((r) => ({ ...r, summary: r.summary ? JSON.parse(r.summary) : null })),
    };
  }
  appliedToday() {
    return this.store.get('select count(*) n from applications where date=?', today()).n;
  }
  record(slot, r, state, report) {
    this.store.run(
      'insert or ignore into runs(slot,name,mode,target,started,ended,state,report) values(?,?,?,?,?,?,?,?)',
      slot,
      r.name,
      r.mode,
      r.target,
      Date.now(),
      Date.now(),
      state,
      report,
    );
    this.onChange();
    this.onFinish({ name: r.name, state, target: r.target, report, summary: null });
  }
  // The numbers in a report come from the board's own records, not from what the assistant says it did.
  summarize(before, day = today()) {
    const apps = this.store.all(
        'select num,company,role,location,status,stage from applications order by num',
      ),
      brief = ({ num, company, role, location, status }) => ({ num, company, role, location, status });
    const changed = (test) =>
      apps.filter((a) => test(a.stage) && before.has(a.num) && before.get(a.num) !== a.stage).map(brief);
    const count = (test) => apps.filter((a) => test(a.stage)).length;
    const weekAgo = new Date(`${day}T12:00`);
    weekAgo.setDate(weekAgo.getDate() - 7);
    return {
      sent: apps.filter((a) => !before.has(a.num)).map(brief),
      rejected: changed((s) => s === 'rejected'),
      progress: changed((s) => PROGRESS.has(s)),
      followUps: this.store.all(
        "select person,org,on_date from outreach where status='sent' and on_date<=? order by on_date",
        today(weekAgo),
      ),
      tasks: this.store.all("select title,due from tasks where state='open' order by due is null, due"),
      totals: {
        sent: apps.length,
        waiting: count((s) => s === 'submitted'),
        interviews: count((s) => s === 'interview'),
        progress: count((s) => PROGRESS.has(s)),
        rejected: count((s) => s === 'rejected'),
        offers: count((s) => s === 'offer'),
      },
    };
  }
  tick(now = new Date()) {
    for (const { run, slot, late } of dueRuns(this.settings, now)) {
      if (this.store.get('select 1 from runs where slot=?', slot)) continue;
      if (late) {
        this.record(
          slot,
          run,
          'missed',
          this.child
            ? 'Another run was still going.'
            : 'This computer was asleep or the board was not running.',
        );
        continue;
      }
      if (this.child) continue;
      try {
        this.start(run, slot);
      } catch (e) {
        this.record(slot, run, 'failed', e.message);
      }
    }
  }
  start(r, slot = `manual ${Date.now()}`) {
    const s = this.settings;
    if (this.child) throw new Error('A run is already going. Stop it first, or wait for it to finish.');
    if (!Object.hasOwn(MODES, r.mode) || !Number.isInteger(r.target) || r.target < 1 || r.target > 50)
      throw new Error('Choose what to run and a target from 1 to 50.');
    const left = s.dailyLimit - this.appliedToday();
    const target = r.mode === 'replies' ? 0 : Math.min(r.target, left);
    if (r.mode !== 'replies' && left <= 0)
      return this.record(
        slot,
        r,
        'skipped',
        `The daily limit of ${s.dailyLimit} applications was already reached.`,
      );
    const prompt =
      (this.store.config.prompts?.[r.mode] ?? PROMPTS[r.mode]).replaceAll('{target}', target) + TAIL;
    const [name, args] = buildCommand(s, prompt);
    const bin = this.find(name);
    if (!bin)
      throw new Error(`${name === 'claude' ? 'Claude Code' : 'Codex'} is not installed on this computer.`);
    this.store.sync();
    const before = new Map(this.store.all('select num,stage from applications').map((a) => [a.num, a.stage]));
    const id = Number(
      this.store.run(
        "insert into runs(slot,name,mode,target,started,state) values(?,?,?,?,?,'running')",
        slot,
        r.name ?? 'Test',
        r.mode,
        target,
        Date.now(),
      ).lastInsertRowid,
    );
    const log = fs.createWriteStream(path.join(this.logs, `${id}.log`));
    const child = this.launch(bin, args, {
      cwd: this.store.root,
      env: cleanEnv(bin),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    this.child = child;
    this.why = null;
    let out = '',
      err = '';
    child.stdout.on('data', (d) => {
      out = (out + d).slice(-20000);
      log.write(d);
    });
    child.stderr.on('data', (d) => {
      err = (err + d).slice(-4000);
      log.write(d);
    });
    const timer = setTimeout(
      () => this.stop(`Stopped after the ${s.maxHours}-hour limit.`),
      s.maxHours * 3600e3,
    );
    const finish = (code, problem) => {
      if (this.child !== child) return;
      clearTimeout(timer);
      log.end();
      this.child = null;
      this.store.sync();
      const summary = this.summarize(before);
      const state = this.why ? 'stopped' : code === 0 ? 'done' : 'failed';
      const report =
        [this.why, problem, out.trim() || err.trim()].filter(Boolean).join('\n\n') ||
        'It ended without a report.';
      this.store.run(
        'update runs set state=?,ended=?,submitted=?,report=?,summary=? where id=?',
        state,
        Date.now(),
        summary.sent.length,
        report,
        JSON.stringify(summary),
        id,
      );
      this.onChange();
      this.onFinish({ name: r.name ?? 'Test', state, target, report, summary });
    };
    child.on('error', (e) => finish(1, e.message));
    child.on('close', (code) => finish(code));
    this.onChange();
    return { id };
  }
  stop(why = 'You stopped this run.') {
    if (!this.child) throw new Error('Nothing is running.');
    this.why = why;
    const { pid } = this.child;
    const kill = (sig) => {
      try {
        if (process.platform === 'win32')
          spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' }).on('error', () => {});
        else process.kill(-pid, sig);
      } catch {
        /* already gone */
      }
    };
    kill('SIGTERM');
    setTimeout(() => {
      if (this.child?.pid === pid) kill('SIGKILL');
    }, 8000).unref();
    return {};
  }
  // Starts the assistant with the same settings and a harmless question, to prove a scheduled run could start.
  check() {
    const s = this.settings;
    const [name, args] = buildCommand(s, 'Reply with exactly one word: ready. Do not use any tools.');
    const bin = this.find(name);
    if (!bin)
      throw new Error(`${name === 'claude' ? 'Claude Code' : 'Codex'} is not installed on this computer.`);
    return new Promise((ok, fail) => {
      const c = this.launch(bin, args, {
        cwd: this.store.root,
        env: cleanEnv(bin),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '',
        err = '';
      const t = setTimeout(() => {
        c.kill();
        fail(new Error('No answer after 2 minutes.'));
      }, 120e3);
      c.stdout.on('data', (d) => {
        out += d;
      });
      c.stderr.on('data', (d) => {
        err += d;
      });
      c.on('error', (e) => {
        clearTimeout(t);
        fail(e);
      });
      c.on('close', (code) => {
        clearTimeout(t);
        code === 0 && /ready/i.test(out)
          ? ok({ answer: out.trim().slice(0, 200) })
          : fail(new Error((err || out || 'It did not answer.').trim().slice(0, 400)));
      });
    });
  }
  begin() {
    this.timer = setInterval(() => {
      try {
        this.tick();
      } catch (e) {
        console.error('Schedule:', e.message);
      }
    }, 20e3);
    return this;
  }
  end() {
    clearInterval(this.timer);
    if (this.child) this.stop('The board was closed during this run.');
  }
}
