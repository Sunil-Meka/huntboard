// Keeps the board (and so the schedule) running after restarts. macOS only, through launchd.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const LABEL = 'local.huntboard';
const plist = path.join(os.homedir(), 'Library/LaunchAgents', `${LABEL}.plist`);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ctl = (...a) => {
  try {
    return execFileSync('launchctl', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    return null;
  }
};
const target = () => `gui/${process.getuid()}`;

export function install(app, ws, port) {
  if (process.platform !== 'darwin')
    throw new Error(
      'The background service works on macOS only for now. Keep "huntboard start" running instead.',
    );
  const args = [
    process.execPath,
    path.join(app, 'bin/huntboard.js'),
    'start',
    '--port',
    port,
    '--workspace',
    ws,
  ];
  const log = path.join(ws, '.huntboard/board.log');
  fs.mkdirSync(path.dirname(plist), { recursive: true });
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(
    plist,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${LABEL}</string>
<key>ProgramArguments</key><array>${args.map((a) => `<string>${esc(a)}</string>`).join('')}</array>
<key>WorkingDirectory</key><string>${esc(ws)}</string>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>15</integer>
<key>StandardOutPath</key><string>${esc(log)}</string><key>StandardErrorPath</key><string>${esc(log)}</string>
</dict></plist>\n`,
  );
  ctl('bootout', `${target()}/${LABEL}`);
  for (let i = 0; i < 10 && ctl('print', `${target()}/${LABEL}`); i++) execFileSync('sleep', ['0.5']);
  if (ctl('bootstrap', target(), plist) === null)
    throw new Error(`macOS did not accept the service. Try: launchctl bootstrap ${target()} ${plist}`);
}
export function uninstall() {
  ctl('bootout', `${target()}/${LABEL}`);
  fs.rmSync(plist, { force: true });
}
export const running = () =>
  process.platform === 'darwin' && /state = running/.test(ctl('print', `${target()}/${LABEL}`) ?? '');
