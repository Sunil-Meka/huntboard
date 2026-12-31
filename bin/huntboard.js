#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const APP = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HELP = `huntboard: see your whole job search in one place

Start here
  huntboard demo                       look around with invented data
  huntboard init [folder]              set up your job search
  huntboard start                      open your board

Every day
  huntboard status                     totals and what to do next
  huntboard import <file.csv>          add applications from a spreadsheet
  huntboard done <task id>             finish a task

Work with an AI assistant
  huntboard connect                    let Claude Code or Codex use the board
  huntboard mcp                        the tool server (assistants start it themselves)
  huntboard load <file.json>           add tasks and messages in bulk
  huntboard leads setup|pull|new-link  let another assistant send you jobs

Keep it running
  huntboard service install|remove     start with your computer (macOS)
  huntboard online build|publish       an encrypted copy for your phone
  huntboard export-demo <folder>       write the demo as a static website

Options
  --workspace <folder>   use a different job search folder
  --port <number>        use this port (otherwise 4680, or the next free one)
  --no-open              do not open the browser
  --version, --help`;

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(
    `Huntboard needs Node 22.13 or newer. This is ${process.version}. Get a new one at https://nodejs.org`,
  );
  process.exit(1);
}

// node:sqlite still prints an "experimental" notice, which would clutter every command.
const warn = process.emitWarning;
process.emitWarning = (w, ...a) => (String(w).includes('SQLite') ? undefined : warn.call(process, w, ...a));

let options, cmd, arg;

function findWorkspace() {
  if (options.workspace) return path.resolve(options.workspace);
  for (let d = process.cwd(); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'applications', 'tracker.md'))) return d;
    if (d === path.dirname(d)) return process.cwd();
  }
}
const store = async (root = findWorkspace()) => new (await import('../src/store.js')).Store(root);
const quote = (p) => (/^[\w./:\\-]+$/.test(p) ? p : `"${p}"`);

function connect(ws) {
  const file = path.join(ws, '.mcp.json'),
    bin = path.join(APP, 'bin/huntboard.js');
  const cur = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  cur.mcpServers = {
    ...cur.mcpServers,
    huntboard: { command: 'node', args: [bin, 'mcp', '--workspace', ws] },
  };
  fs.writeFileSync(file, `${JSON.stringify(cur, null, 2)}\n`);
  return `codex mcp add huntboard -- node "${bin}" mcp --workspace "${ws}"`;
}

const COMMANDS = {
  help: () => console.log(HELP),
  version: async () => console.log((await import('../src/version.js')).VERSION),
  async start() {
    const { start } = await import('../src/start.js');
    await start(await store(), { app: APP, port: options.port ?? null, open: options.open });
  },
  async demo() {
    const { makeDemo } = await import('../src/demo.js');
    const { start } = await import('../src/start.js');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huntboard-demo-'));
    const fill = makeDemo(dir),
      s = await store(dir);
    fill(s);
    await start(s, { app: APP, demo: true, port: options.port ?? null, open: options.open });
  },
  async 'export-demo'() {
    if (!arg) throw new Error('Name a folder to write to.');
    const { exportDemo } = await import('../src/demo.js');
    console.log(
      `Wrote a demo with ${await exportDemo(path.resolve(arg), APP)} invented applications to ${path.resolve(arg)}`,
    );
  },
  init() {
    const ws = path.resolve(arg ?? options.workspace ?? process.cwd());
    const put = (name, text) => {
      const f = path.join(ws, name);
      if (fs.existsSync(f)) return console.log(`  kept     ${name}`);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, text);
      console.log(`  created  ${name}`);
    };
    const template = (n) => fs.readFileSync(path.join(APP, 'templates', n), 'utf8');
    console.log(`Setting up ${ws}`);
    put('applications/tracker.md', template('tracker.md'));
    for (const n of ['huntboard.json', 'PROFILE.md', 'INSTRUCTIONS.md']) put(n, template(n));
    // Each assistant looks for its own file name; both point at the one real copy.
    for (const n of ['CLAUDE.md', 'AGENTS.md'])
      put(n, 'Read `INSTRUCTIONS.md` and `PROFILE.md` in this folder and follow them.\n');
    const shared = fs.existsSync(path.join(ws, '.gitignore'));
    put('.gitignore', '# Your job search is private. Nothing here should be published.\n*\n');
    connect(ws);
    if (
      shared &&
      fs
        .readFileSync(path.join(ws, '.gitignore'), 'utf8')
        .split(/\r?\n/)
        .every((l) => l.trim() !== '*')
    )
      console.log(
        '\nThis folder already has a .gitignore. If you publish it with git, your job search goes with it. A separate folder is safer.',
      );
    console.log(
      `\nReady. Open your board:\n${ws === process.cwd() ? '' : `  cd ${quote(ws)}\n`}  huntboard start`,
    );
  },
  connect() {
    const ws = findWorkspace(),
      codex = connect(ws);
    if (APP.includes(`${path.sep}_npx${path.sep}`))
      console.log(
        'Note: you are using a temporary copy from npx. Install Huntboard first, or this link will break later.\n',
      );
    console.log(
      `Claude Code: ready. Start "claude" in ${ws} and approve the huntboard server.\nCodex: run\n  ${codex}`,
    );
  },
  async status() {
    const s = await store(),
      sum = s.summary();
    const { nextMoves } = await import('../public/js/moves.js');
    console.log(`${sum.total} applications`);
    for (const [k, v] of Object.entries(sum.stages)) if (v) console.log(`  ${String(v).padStart(4)} ${k}`);
    const moves = nextMoves(s.state()).slice(0, 8);
    if (moves.length) console.log('\nNext moves');
    for (const m of moves)
      console.log(`  ${(m.date ?? '').padEnd(10)}  ${m.title}${m.task ? ` [task ${m.task}]` : ''}`);
  },
  async import() {
    if (!arg)
      throw new Error('Name a CSV file. In Excel or Google Sheets, download your sheet as CSV first.');
    const { parseCsv, guessColumns, pickRows } = await import('../public/js/csv.js');
    const { headers, rows } = parseCsv(fs.readFileSync(arg, 'utf8')),
      map = guessColumns(headers);
    if (map.company < 0 || map.role < 0)
      throw new Error(
        'Could not find the company and job title columns. Import it on the Applications page, where you can choose them.',
      );
    const { added, skipped } = (await store()).importApplications(pickRows(rows, map));
    console.log(`Added ${added}. Skipped ${skipped.length}.`);
    for (const x of skipped.slice(0, 10)) console.log(`  row ${x.row}: ${x.why} ${x.company}`);
  },
  async mcp() {
    (await import('../src/mcp.js')).serveStdio(await store());
  },
  async load() {
    if (!arg) throw new Error('Name a JSON file with "tasks" or "outreach".');
    const x = JSON.parse(fs.readFileSync(arg, 'utf8')),
      s = await store();
    for (const t of x.tasks ?? []) s.putTask(t, 'import');
    for (const m of x.outreach ?? []) s.putOutreach(m, 'import');
    console.log(`Loaded ${(x.tasks ?? []).length} tasks and ${(x.outreach ?? []).length} outreach records.`);
  },
  async done() {
    console.log(`Done: ${(await store()).closeTask(Number(arg)).title}`);
  },
  async service() {
    const service = await import('../src/service.js');
    if (arg === 'install') {
      const ws = findWorkspace(),
        port = options.port ?? 4680;
      await store(ws);
      service.install(APP, ws, String(port));
      console.log(`The board now stays open at http://localhost:${port} and comes back after a restart.`);
    } else if (arg === 'remove') {
      service.uninstall();
      console.log('The background service is removed. Your data is untouched.');
    } else
      console.log(
        service.running() ? 'The background service is running.' : 'The background service is not running.',
      );
  },
  async online() {
    const { Online } = await import('../src/online.js');
    const { Scheduler } = await import('../src/scheduler.js');
    const s = await store(),
      online = new Online(s, APP, Scheduler.reader(s));
    online.setup();
    if (arg === 'publish') console.log(`Published. ${(await online.publish()) ?? ''}`);
    else console.log(`Built in ${online.build()}. The password is in ${online.file}`);
  },
  async leads() {
    const { Online } = await import('../src/online.js');
    const { Scheduler } = await import('../src/scheduler.js');
    const { Telegram } = await import('../src/telegram.js');
    const s = await store(),
      { leads } = new Online(s, APP, Scheduler.reader(s));
    leads.telegram = new Telegram(s);
    if (arg === 'pull') {
      const r = await leads.pull();
      console.log(
        `${r.added} new leads, ${r.waiting} waiting.${r.problems.length ? ` Problem: ${r.problems.join(' ')}` : ''}`,
      );
    } else if (arg === 'setup' || arg === 'new-link') {
      if (arg === 'setup') leads.setup();
      else leads.newLink();
      console.log(
        'The private link is on the Saved jobs page. Run "huntboard online publish" to make it work.',
      );
    } else throw new Error('Use: huntboard leads setup, pull or new-link.');
  },
};

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: 'string' },
      workspace: { type: 'string' },
      'no-open': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  [cmd = 'help', arg] = positionals;
  if (values.help) cmd = 'help';
  if (values.version) cmd = 'version';
  const port = values.port === undefined ? undefined : Number(values.port);
  if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65536))
    throw new Error('The port must be a number from 1 to 65535.');
  // A background service has no terminal, and must not open a browser window each time it starts.
  options = { workspace: values.workspace, port, open: !values['no-open'] && !!process.stdout.isTTY };
  if (!Object.hasOwn(COMMANDS, cmd)) throw new Error(`There is no "${cmd}" command.`);
  await COMMANDS[cmd]();
} catch (e) {
  const usage = String(e.code).startsWith('ERR_PARSE_ARGS');
  console.error(usage ? e.message.split('. ')[0] : e.message);
  if (usage || /^There is no "/.test(e.message))
    console.error('Run "huntboard --help" to see what you can do.');
  process.exit(1);
}
