#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

// node:sqlite still prints an "experimental" notice; it would clutter every command.
const warn = process.emitWarning;
process.emitWarning = (w, ...a) => (String(w).includes('SQLite') ? undefined : warn.call(process, w, ...a));
const { Store } = await import('../src/store.js');

const APP = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HELP = `huntboard: a job-search board you share with your AI assistant

  huntboard start [--port 4680]       open the board for this folder
  huntboard demo                      open a board of invented data
  huntboard export-demo <folder>      write the demo as files for a static web host
  huntboard online build|publish      make or update the encrypted online copy
  huntboard leads setup|pull|new-link  let another assistant send you jobs
  huntboard init                      set up a new job search in this folder
  huntboard connect                   write .mcp.json so Claude Code can use the board here
  huntboard status                    print totals and open tasks
  huntboard load <file.json>          add or update tasks and outreach in bulk
  huntboard done <task id>            finish a task
  huntboard service install|remove    keep the board and its schedule running (macOS)
  huntboard mcp                       tool server for AI assistants (they start it themselves)

Add --workspace <folder> to use a different folder.`;

const { values: o, positionals: [cmd = 'help', arg] } = parseArgs({ allowPositionals: true, options: { port: { type: 'string', default: '4680' }, workspace: { type: 'string' } } });

function findWorkspace() {
  if (o.workspace) return path.resolve(o.workspace);
  for (let d = process.cwd(); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'applications', 'tracker.md'))) return d;
    if (d === path.dirname(d)) return process.cwd();
  }
}
const put = (f, text) => { if (fs.existsSync(f)) return console.log(`kept     ${f}`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); console.log(`created  ${f}`); };

function connect(ws) {
  const f = path.join(ws, '.mcp.json');
  const cur = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  cur.mcpServers = { ...cur.mcpServers, huntboard: { command: 'node', args: [path.join(APP, 'bin/huntboard.js'), 'mcp', '--workspace', ws] } };
  fs.writeFileSync(f, JSON.stringify(cur, null, 2) + '\n');
  console.log(`Claude Code: ready. Start "claude" in ${ws} and approve the huntboard server.\nCodex: run\n  codex mcp add huntboard -- node "${path.join(APP, 'bin/huntboard.js')}" mcp --workspace "${ws}"`);
}
async function start(store, extra) {
  const { serve } = await import('../src/server.js');
  const { Scheduler } = await import('../src/scheduler.js');
  const scheduler = new Scheduler(store);
  const { Telegram, reportText } = await import('../src/telegram.js'); const telegram = new Telegram(store);
  const { Online } = await import('../src/online.js'); const online = new Online(store, APP, scheduler); online.leads.telegram = telegram;
  await serve(store, Number(o.port), extra, scheduler, telegram, extra.demo ? null : online.leads);
  if (!extra.demo) { scheduler.begin(); online.begin(); online.leads.begin();
    scheduler.onFinish = (run) => {
      const { name, state, summary: s } = run;
      telegram.send(reportText(run, online.config?.url)).catch((e) => console.error('Telegram:', e.message));
      if (online.config?.url) online.publish().catch((e) => console.error('Online copy:', e.message));
      if (process.platform === 'darwin' && s) execFile('osascript', ['-e', 'on run a', '-e', 'display notification (item 2 of a) with title (item 1 of a)', '-e', 'end run',
        `Huntboard: ${name} run ${state === 'done' ? 'finished' : state}`, `${s.sent.length} sent, ${s.rejected.length} rejected, ${s.progress.length} moved forward, ${s.tasks.length} need you`], () => {});
    }; }
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { scheduler.end(); setTimeout(() => process.exit(0), 300); });
  console.log(`${store.config.title}: http://localhost:${o.port}`);
}

try {
  if (cmd === 'start') await start(new Store(findWorkspace()), { appDir: APP });
  else if (cmd === 'demo') {
    const { makeDemo } = await import('../src/demo.js');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huntboard-demo-'));
    const fill = makeDemo(dir); const store = new Store(dir); fill(store);
    await start(store, { appDir: APP, demo: true });
  } else if (cmd === 'export-demo') {
    if (!arg) throw new Error('Name a folder to write to.');
    const { exportDemo } = await import('../src/demo.js');
    console.log(`Wrote a demo with ${await exportDemo(path.resolve(arg), APP)} invented applications to ${path.resolve(arg)}`);
  } else if (cmd === 'init') {
    const ws = path.resolve(o.workspace ?? process.cwd());
    const tpl = (n) => fs.readFileSync(path.join(APP, 'templates', n), 'utf8');
    put(path.join(ws, 'applications/tracker.md'), tpl('tracker.md'));
    put(path.join(ws, 'huntboard.json'), tpl('huntboard.json'));
    put(path.join(ws, 'PROFILE.md'), tpl('PROFILE.md'));
    put(path.join(ws, 'INSTRUCTIONS.md'), tpl('INSTRUCTIONS.md'));
    // Each assistant looks for its own file name; both point at the one real copy.
    for (const n of ['CLAUDE.md', 'AGENTS.md']) put(path.join(ws, n), 'Read `INSTRUCTIONS.md` and `PROFILE.md` in this folder and follow them.\n');
    connect(ws);
    console.log('\nNext: fill in PROFILE.md, then run "huntboard start".');
  } else if (cmd === 'connect') connect(findWorkspace());
  else if (cmd === 'service') {
    const svc = await import('../src/service.js');
    if (arg === 'install') { const ws = findWorkspace(); new Store(ws); svc.install(APP, ws, o.port); console.log(`The board now stays open at http://localhost:${o.port} and comes back after a restart.`); }
    else if (arg === 'remove') { svc.uninstall(); console.log('The background service is removed. Your data is untouched.'); }
    else console.log(svc.running() ? 'The background service is running.' : 'The background service is not running.');
  } else if (cmd === 'online') {
    const { Online } = await import('../src/online.js'); const { Scheduler } = await import('../src/scheduler.js');
    const store = new Store(findWorkspace()); const on = new Online(store, APP, Scheduler.reader(store)); on.setup();
    if (arg === 'publish') console.log(`Published. ${await on.publish() ?? ''}`); else console.log(`Built in ${on.build()}. The password is in ${on.file}`);
  } else if (cmd === 'leads') {
    const { Online } = await import('../src/online.js'); const { Scheduler } = await import('../src/scheduler.js'); const { Telegram } = await import('../src/telegram.js');
    const store = new Store(findWorkspace()), on = new Online(store, APP, Scheduler.reader(store)); on.leads.telegram = new Telegram(store);
    if (arg === 'pull') { const r = await on.leads.pull(); console.log(`${r.added} new leads, ${r.waiting} waiting.${r.problems.length ? ` Problem: ${r.problems.join(' ')}` : ''}`); }
    else if (arg === 'setup' || arg === 'new-link') { if (arg === 'setup') on.leads.setup(); else on.leads.newLink(); console.log(`The private link is on the Leads page. Run "huntboard online publish" to make it work.`); }
    else throw new Error('Use: huntboard leads setup, pull or new-link.');
  } else if (cmd === 'mcp') (await import('../src/mcp.js')).serveStdio(new Store(findWorkspace()));
  else if (cmd === 'status') {
    const st = new Store(findWorkspace()); const s = st.summary();
    console.log(`${s.total} applications`); for (const [k, v] of Object.entries(s.stages)) if (v) console.log(`  ${String(v).padStart(4)} ${k}`);
    console.log(`${s.open_tasks} open tasks`); for (const t of st.all("select * from tasks where state='open' order by due is null, due")) console.log(`  [${t.id}] ${t.due ?? 'no date   '} ${t.title}`);
  } else if (cmd === 'load') {
    const x = JSON.parse(fs.readFileSync(arg, 'utf8')); const st = new Store(findWorkspace());
    for (const t of x.tasks ?? []) st.putTask(t, 'import'); for (const m of x.outreach ?? []) st.putOutreach(m, 'import');
    console.log(`Loaded ${(x.tasks ?? []).length} tasks and ${(x.outreach ?? []).length} outreach records.`);
  } else if (cmd === 'done') console.log(`Done: ${new Store(findWorkspace()).closeTask(Number(arg)).title}`);
  else console.log(HELP);
} catch (e) { console.error(e.code === 'EADDRINUSE' ? `Port ${o.port} is busy. The board may already be open at http://localhost:${o.port}, or try --port 4681.` : e.message); process.exit(1); }
