// A read-only copy of the board for a static web host. Everything personal is encrypted on this computer first,
// so the host, and anyone who finds the address, sees only scrambled bytes. The password never leaves this computer.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { seal } from './seal.js';
import { Leads } from './leads.js';

export const ITERATIONS = 600000,
  CHUNK = 50;
const EVERY = 20 * 60e3; // free hosting limits how many times a day a site may be updated

// 20 characters without look-alikes: about 98 random bits, too many to guess even with a copy of the files.
export function newPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 4 }, () =>
    Array.from({ length: 5 }, () => abc[crypto.randomInt(abc.length)]).join(''),
  ).join('-');
}

export class Online {
  constructor(store, app, scheduler = null) {
    Object.assign(this, { store, app, scheduler, busy: false });
    this.leads = new Leads(store, { site: () => this.config?.url });
    this.file = path.join(store.dataDir, 'online.json');
    this.out = path.join(store.dataDir, 'online');
  }
  get config() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return null;
    }
  }
  save(x) {
    fs.writeFileSync(this.file, JSON.stringify({ ...this.config, ...x }, null, 2), { mode: 0o600 });
  }
  setup(vercel) {
    if (!this.config?.password)
      this.save({ password: newPassword(), salt: crypto.randomBytes(16).toString('hex') });
    if (vercel) this.save({ vercel, node: process.execPath });
    return this.config;
  }
  content() {
    return {
      ...this.store.state(),
      ...(this.scheduler && { schedule: this.scheduler.state() }),
      online: true,
    };
  }
  hash(state) {
    return crypto.createHash('sha256').update(JSON.stringify(state)).digest('hex');
  }
  build(state = this.content()) {
    const { password, salt } = this.config;
    const key = crypto.pbkdf2Sync(password, Buffer.from(salt, 'hex'), ITERATIONS, 32, 'sha256');
    fs.mkdirSync(this.out, { recursive: true });
    for (const f of fs.readdirSync(this.out))
      if (f !== '.vercel') fs.rmSync(path.join(this.out, f), { recursive: true });
    fs.cpSync(path.join(this.app, 'public'), this.out, { recursive: true });
    const page = path.join(this.out, 'index.html');
    fs.writeFileSync(
      page,
      fs
        .readFileSync(page, 'utf8')
        .replace(
          '<meta charset="utf-8">',
          '<meta charset="utf-8"><meta name="board" content="locked"><meta name="robots" content="noindex">',
        ),
    );
    fs.mkdirSync(path.join(this.out, 'data'));
    const put = (n, x) => fs.writeFileSync(path.join(this.out, 'data', `${n}.bin`), seal(key, n, x));
    fs.writeFileSync(path.join(this.out, 'data/lock.json'), JSON.stringify({ salt, iterations: ITERATIONS }));
    const groups = Object.groupBy(state.applications, (a) => Math.floor(a.num / CHUNK));
    for (const [g, apps] of Object.entries(groups))
      put(
        `apps-${g}`,
        Object.fromEntries(apps.map((a) => [a.num, { ...this.store.application(a.num), hasResume: false }])),
      );
    put('state', { ...state, publishedAt: Date.now() });
    const inbox = this.leads.files(this.app, this.out, state);
    const header = (key, value) => ({ key, value });
    fs.writeFileSync(
      path.join(this.out, 'vercel.json'),
      JSON.stringify({
        ...(inbox && { rewrites: [{ source: '/leads/:key', destination: '/api/leads?key=:key' }] }),
        headers: [
          {
            source: '/(.*)',
            headers: [
              header('X-Robots-Tag', 'noindex, nofollow'),
              header('X-Content-Type-Options', 'nosniff'),
              header('Referrer-Policy', 'no-referrer'),
              header(
                'Content-Security-Policy',
                "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
              ),
            ],
          },
          { source: '/data/(.*)', headers: [header('Cache-Control', 'no-store')] },
        ],
      }),
    );
    return this.out;
  }
  async publish() {
    if (this.busy) return null;
    const c = this.config;
    if (!c?.vercel) throw new Error('Online publishing is not set up.');
    this.busy = true;
    try {
      const state = this.content();
      this.build(state);
      const env = {
        ...process.env,
        PATH: `${path.dirname(c.node)}${path.delimiter}${process.env.PATH ?? '/usr/bin:/bin'}`,
      };
      await new Promise((ok, fail) =>
        execFile(
          c.vercel,
          ['deploy', '--prod', '--yes', '--cwd', this.out],
          { env, timeout: 180e3 },
          (e, so, se) => (e ? fail(new Error((se || e.message).trim().slice(-400))) : ok(so.trim())),
        ),
      );
      this.save({ hash: this.hash(state), at: Date.now(), error: null });
      return this.config.url ?? null;
    } catch (e) {
      this.save({ at: Date.now(), error: e.message });
      throw e;
    } finally {
      this.busy = false;
    }
  }
  begin() {
    this.timer = setInterval(() => {
      try {
        const c = this.config;
        if (!c?.url || this.busy || Date.now() - (c.at ?? 0) < EVERY || this.hash(this.content()) === c.hash)
          return;
        this.publish().catch((e) => console.error('Online copy:', e.message));
      } catch (e) {
        console.error('Online copy:', e.message);
      }
    }, 60e3);
  }
}
