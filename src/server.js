// Local web server. Listens on this computer only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readPosting } from './posting.js';
import { connectClaude } from './connect.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TEMPLATE = path.join(PUBLIC, '..', 'templates', 'PROFILE.md');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};

export function serve(store, port, extra = {}, scheduler = null, telegram = null, leads = null, ai = null) {
  const clients = new Set();
  let version = store.get('pragma data_version').data_version;
  const push = () => {
    for (const c of clients) c.write('data: changed\n\n');
  };
  if (scheduler) scheduler.onChange = push;
  const timer = setInterval(() => {
    try {
      let changed = false;
      if (store.fingerprint() !== store.seen) {
        store.sync();
        changed = true;
      }
      const v = store.get('pragma data_version').data_version;
      if (v !== version) {
        version = v;
        changed = true;
      }
      if (changed) push();
    } catch (e) {
      console.error('Sync failed:', e.message);
    }
  }, 2000);

  const body = (req) =>
    new Promise((res, rej) => {
      const parts = []; // joined before decoding, because a letter can be split between two parts
      let size = 0;
      req.on('data', (d) => {
        parts.push(d);
        size += d.length;
        if (size > 12e6) {
          rej(new Error('Too large.'));
          req.destroy();
        }
      });
      req.on('end', () => {
        try {
          res(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'));
        } catch {
          rej(new Error('Could not read the request.'));
        }
      });
    });

  const server = http.createServer(async (req, res) => {
    const json = (code, data) => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader(
      'content-security-policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
    );
    // Only answer to this computer's own names, so another website cannot reach the board through the browser.
    // "privateHost" in huntboard.json adds one more name, for a private network such as Tailscale.
    const host = (req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
    const remote = !!store.config.privateHost && host === store.config.privateHost.toLowerCase();
    if (!remote && !['localhost', '127.0.0.1'].includes(host))
      return json(403, { error: 'This board only answers on this computer.' });
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    try {
      if (req.method === 'POST') {
        const origin = req.headers.origin;
        if (
          origin !== `${remote ? 'https' : 'http'}://${req.headers.host}` ||
          !(req.headers['content-type'] ?? '').startsWith('application/json')
        )
          return json(403, { error: 'Blocked: this request did not come from the board.' });
        const x = await body(req);
        if (p.startsWith('/api/schedule') && extra.demo)
          return json(400, { error: 'Runs are turned off in the demo.' });
        if (p.startsWith('/api/telegram') && (extra.demo || !telegram))
          return json(400, { error: 'Phone messages are turned off in the demo.' });
        if (p === '/api/telegram') {
          const r = await telegram.connect(x.token);
          push();
          return json(200, r);
        }
        if (p === '/api/telegram/finish') {
          const r = await telegram.finish();
          push();
          return json(200, r);
        }
        if (p === '/api/telegram/off') {
          const r = telegram.off();
          push();
          return json(200, r);
        }
        if (p === '/api/posting') return json(200, await readPosting(x.url));
        if (p.startsWith('/api/ai')) {
          if (extra.demo || !ai) return json(400, { error: 'The assistant is turned off in the demo.' });
          if (p === '/api/ai/connect') {
            const r = await ai.connect(x);
            push();
            return json(200, r);
          }
          if (p === '/api/ai/off') {
            const r = ai.off();
            push();
            return json(200, r);
          }
          if (p === '/api/ai/models') return json(200, await ai.models());
          if (p === '/api/ai/answer') return json(200, ai.answer(x.id, x.call, x.yes));
          if (p === '/api/ai/chat') {
            // One line of JSON for each step. Closing the page stops the model.
            const stop = new AbortController();
            res.on('close', () => stop.abort());
            res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
            const send = (m) => {
              if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(m)}\n`);
              if (m.type === 'done') push();
            };
            try {
              await ai.chat({ id: String(x.id), words: x.words, about: x.about }, send, stop.signal);
            } catch (e) {
              if (!stop.signal.aborted) send({ type: 'error', text: e.message });
            }
            return res.end();
          }
          return json(404, { error: 'Not found.' });
        }
        if (p === '/api/connect') {
          if (extra.demo) return json(400, { error: 'Connecting is turned off in the demo.' });
          connectClaude(store.root, extra.appDir);
          return json(200, {});
        }
        if (p === '/api/leads/check') {
          if (!leads) return json(400, { error: 'Leads are turned off in the demo.' });
          const r = await leads.pull();
          push();
          return json(200, r);
        }
        if (p === '/api/schedule') return json(200, scheduler.save(x));
        if (p === '/api/schedule/start')
          return json(200, scheduler.start({ name: 'Manual', mode: x.mode, target: x.target }) ?? {});
        if (p === '/api/schedule/stop') return json(200, scheduler.stop());
        if (p === '/api/schedule/check') return json(200, await scheduler.check());
        if (p === '/api/settings') {
          const r = store.saveSettings(x);
          push();
          return json(200, r);
        }
        if (p === '/api/profile') {
          const r = store.saveProfile(x, fs.readFileSync(TEMPLATE, 'utf8'));
          push();
          return json(200, r);
        }
        if (p === '/api/import') {
          const r = store.importApplications(x.rows, { dayFirst: x.dayFirst });
          push();
          return json(200, r);
        }
        if (p === '/api/move') {
          store.hideMove(x.key);
          push();
          return json(200, {});
        }
        const m = p.match(/^\/api\/(application|task|outreach|lead|interview)(?:\/(\d+))?$/);
        if (!m) return json(404, { error: 'Not found.' });
        const id = Number(m[2]);
        let out = {};
        if (m[1] === 'application' && !id) {
          // A person may knowingly go past a rule that stops an assistant, so say which rule it was.
          const c = store.checkCompany(x.company ?? '', x.role ?? '');
          if (!x.allow_duplicate && c.sameRole.length)
            return json(409, {
              error: `You already applied to this role at ${x.company}: #${c.sameRole.join(', #')}.`,
              allow: 'allow_duplicate',
            });
          if (!x.allow_over_cap && c.atCap)
            return json(409, {
              error: `${x.company} already has ${c.active} active applications. Your limit is ${c.cap}.`,
              allow: 'allow_over_cap',
            });
          out = store.addApplication(x);
          if (x.stage && x.stage !== 'submitted') store.setStage(out.num, x.stage);
        } else if (m[1] === 'application') {
          if (x.remove) out = store.removeApplication(id);
          if (x.edit) out = store.editApplication(id, x.edit);
          if (x.resume) store.saveResume(id, x.resume);
          if (x.stage) out = store.setStage(id, x.stage, x.detail);
          if (x.note !== undefined) store.setNote(id, x.note);
          if (x.prep !== undefined) store.savePrep(id, x.prep);
        } else if (m[1] === 'interview')
          out = x.remove ? store.removeInterview(id) : store.putInterview({ ...x, id });
        else if (m[1] === 'task')
          out = id
            ? store.closeTask(id, x.state)
            : store.putTask({ ...x, key: x.key ?? `you:${randomUUID()}` });
        else if (m[1] === 'lead') {
          out = id ? store.closeLead(id, x.state, x.why) : store.putLead(x, 'you');
          if (!out) return json(409, { error: store.whyNoLead(x) });
        } else if (m[1] === 'outreach')
          out = id
            ? store.setOutreach(id, x.status, x.reply)
            : store.putOutreach({ ...x, key: x.key ?? `you:${randomUUID()}` });
        else return json(404, { error: 'Not found.' });
        push();
        return json(200, out);
      }
      if (req.method !== 'GET') return json(405, { error: 'Not allowed.' });
      if (p === '/api/state')
        return json(200, {
          ...store.state(),
          schedule: scheduler?.state(),
          telegram: telegram?.state(),
          inbox: leads?.state(),
          ai: extra.demo ? null : ai?.state(),
          ...extra,
        });
      if (p === '/api/where') return json(200, { workspace: store.root });
      if (p === '/api/profile') return json(200, store.profile());
      if (p === '/api/stream') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        res.write('retry: 3000\n\n');
        clients.add(res);
        return req.on('close', () => clients.delete(res));
      }
      let m;
      if ((m = p.match(/^\/api\/application\/(\d+)$/))) return json(200, store.application(Number(m[1])));
      if ((m = p.match(/^\/resume\/(\d+)\.pdf$/))) {
        const f = store.resumePath(store.get('select * from applications where num=?', Number(m[1])));
        if (!f) return json(404, { error: 'No resume was saved for this application.' });
        res.writeHead(200, { 'content-type': 'application/pdf', 'cache-control': 'no-store' });
        return fs.createReadStream(f).pipe(res);
      }
      const file = path.join(PUBLIC, p === '/' ? 'index.html' : path.normalize(decodeURIComponent(p)));
      if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
        return json(404, { error: 'Not found.' });
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-cache',
      });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      if (!res.headersSent) json(400, { error: e.message });
    }
  });
  server.on('close', () => {
    clearInterval(timer);
    for (const c of clients) c.end();
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => ok(server));
  });
}
