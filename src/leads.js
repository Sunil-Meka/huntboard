// Collects jobs that another assistant (such as ChatGPT) found: from the online inbox, and from links sent to the Telegram bot.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { seal, linkKey } from './seal.js';
import { shareable } from './leadcore.js';

const EVERY = 60 * 60e3; // free hosting limits how many times a month the inbox may be opened

export class Leads {
  constructor(store, { http = fetch, telegram = null, site = () => null } = {}) {
    Object.assign(this, { store, http, telegram, site });
    this.file = path.join(store.dataDir, 'leads.json');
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
  setup() {
    if (!this.config?.secret) this.save({ secret: crypto.randomBytes(32).toString('base64url') });
    return this.config;
  }
  newLink() {
    this.save({ secret: crypto.randomBytes(32).toString('base64url') });
    return this.link;
  }
  get link() {
    const c = this.config,
      s = this.site();
    return c?.secret && s ? `${s.replace(/\/$/, '')}/leads/${c.secret}` : null;
  }
  state() {
    const c = this.config;
    return { link: this.link, at: c?.at ?? null, error: c?.error ?? null };
  }
  // Files the online copy needs so the inbox can answer. The list is encrypted with the private link.
  files(app, out, state) {
    if (!this.config?.secret) return false;
    const lib = path.join(out, 'api/_lib');
    fs.mkdirSync(lib, { recursive: true });
    for (const f of ['leadcore', 'leadapi', 'seal'])
      fs.writeFileSync(
        path.join(lib, `${f}.js`),
        fs
          .readFileSync(path.join(app, 'src', `${f}.js`), 'utf8')
          .replace('../public/js/rules.js', './rules.js'),
      );
    fs.copyFileSync(path.join(app, 'public/js/rules.js'), path.join(lib, 'rules.js'));
    fs.copyFileSync(path.join(app, 'cloud/leads.js'), path.join(out, 'api/leads.js'));
    const share = shareable(state, (k) => this.store.capFor(k), this.store.config.leadBrief);
    fs.writeFileSync(
      path.join(lib, 'share.js'),
      `export default '${seal(linkKey(this.config.secret), 'share', share).toString('base64')}';\n`,
    );
    fs.writeFileSync(
      path.join(out, 'package.json'),
      JSON.stringify({ private: true, type: 'module', dependencies: { '@vercel/blob': '3.0.1' } }),
    );
    return true;
  }
  async call(o) {
    let r;
    try {
      r = await this.http(this.link + (o ? '' : '?inbox=1'), {
        ...(o && {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(o),
        }),
        signal: AbortSignal.timeout(30e3),
      });
    } catch {
      throw new Error('Could not reach the online inbox.');
    } // the original error could contain the link
    if (!r.ok) throw new Error(`The online inbox answered with error ${r.status}.`);
    return r.json();
  }
  async pull() {
    let added = 0;
    const problems = [];
    if (this.link)
      try {
        const { batches } = await this.call();
        for (const b of batches)
          for (const l of b.leads)
            try {
              added += this.store.putLead(l, 'ChatGPT', b.at) ? 1 : 0;
            } catch {
              /* a broken entry must not block the rest */
            }
        if (batches.length) await this.call({ collected: batches.map((b) => b.name) });
      } catch (e) {
        problems.push(e.message);
      }
    if (this.telegram)
      try {
        for (const url of await this.telegram.links())
          try {
            added += this.store.putLead({ url }, 'Telegram') ? 1 : 0;
          } catch {
            /* not a job link */
          }
      } catch (e) {
        problems.push(e.message);
      }
    this.save({ at: Date.now(), error: problems.join(' ') || null });
    return { added, waiting: this.store.get("select count(*) n from leads where state='new'").n, problems };
  }
  begin() {
    const go = () => {
      if (Date.now() - (this.config?.at ?? 0) >= EVERY)
        this.pull().catch((e) => console.error('Leads:', e.message));
    };
    go();
    this.timer = setInterval(go, 60e3);
  }
}
