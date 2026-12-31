// Opens the board: finds a free port, starts the background parts, and shows the page in a browser.
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { serve } from './server.js';
import { Scheduler } from './scheduler.js';
import { Telegram, reportText } from './telegram.js';
import { Online } from './online.js';
import { Ai } from './ai.js';

const isFree = (port) =>
  new Promise((ok) => {
    const s = net
      .createServer()
      .once('error', () => ok(false))
      .once('listening', () => s.close(() => ok(true)));
    s.listen(port, '127.0.0.1');
  });
// Which folder a board on this port shows, or null if something else is using it.
const boardAt = (port) =>
  new Promise((ok) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/where', timeout: 1500 }, (res) => {
      let t = '';
      res.on('data', (d) => {
        t += d;
      });
      res.on('end', () => {
        try {
          ok(JSON.parse(t).workspace ?? null);
        } catch {
          ok(null);
        }
      });
    });
    req.on('timeout', () => req.destroy()).on('error', () => ok(null));
  });

export function openBrowser(url) {
  const [cmd, args] = { darwin: ['open', [url]], win32: ['explorer.exe', [url]] }[process.platform] ?? [
    'xdg-open',
    [url],
  ];
  spawn(cmd, args, { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref();
}

function notify(run) {
  const { name, state, summary: s } = run;
  if (process.platform !== 'darwin' || !s) return;
  const script = [
    'on run a',
    'display notification (item 2 of a) with title (item 1 of a)',
    'end run',
  ].flatMap((l) => ['-e', l]);
  execFile(
    'osascript',
    [
      ...script,
      `Huntboard: ${name} run ${state === 'done' ? 'finished' : state}`,
      `${s.sent.length} sent, ${s.rejected.length} rejected, ${s.progress.length} moved forward, ${s.tasks.length} need you`,
    ],
    () => {},
  );
}

// "port" is null when the person did not ask for one, so the next free one may be used.
export async function start(store, { app, demo = false, port = null, open = false }) {
  let chosen = port ?? 4680;
  while (!(await isFree(chosen))) {
    if (!demo && (await boardAt(chosen)) === path.resolve(store.root)) {
      console.log(`Your board is already open at http://localhost:${chosen}`);
      if (open) openBrowser(`http://localhost:${chosen}`);
      return null;
    }
    if (port !== null) throw new Error(`Port ${port} is busy. Leave out --port to use the next free one.`);
    if (++chosen > 4700) throw new Error('Ports 4680 to 4700 are all busy. Choose another with --port.');
  }

  const scheduler = new Scheduler(store);
  const telegram = new Telegram(store);
  const online = new Online(store, app, scheduler);
  online.leads.telegram = telegram;
  await serve(
    store,
    chosen,
    { appDir: app, ...(demo && { demo }) },
    scheduler,
    telegram,
    demo ? null : online.leads,
    demo ? null : new Ai(store),
  );

  if (!demo) {
    scheduler.begin();
    online.begin();
    online.leads.begin();
    scheduler.onFinish = (run) => {
      telegram.send(reportText(run, online.config?.url)).catch((e) => console.error('Telegram:', e.message));
      if (online.config?.url) online.publish().catch((e) => console.error('Online copy:', e.message));
      notify(run);
    };
  }
  for (const s of ['SIGTERM', 'SIGINT'])
    process.on(s, () => {
      scheduler.end();
      setTimeout(() => process.exit(0), 300);
    });

  const url = `http://localhost:${chosen}`;
  console.log(`${store.config.title}: ${url}\nPress Ctrl+C to stop.`);
  if (open) openBrowser(url);
  return url;
}
