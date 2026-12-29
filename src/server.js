// Local web server. Listens on this computer only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };

export function serve(store, port, extra = {}, scheduler = null, telegram = null, leads = null) {
  const clients = new Set();
  let version = store.get('pragma data_version').data_version;
  const push = () => { for (const c of clients) c.write('data: changed\n\n'); };
  if (scheduler) scheduler.onChange = push;
  const timer = setInterval(() => {
    try {
      let changed = false;
      if (store.fingerprint() !== store.seen) { store.sync(); changed = true; }
      const v = store.get('pragma data_version').data_version;
      if (v !== version) { version = v; changed = true; }
      if (changed) push();
    } catch (e) { console.error('Sync failed:', e.message); }
  }, 2000);

  const body = (req) => new Promise((res, rej) => {
    let t = '';
    req.on('data', (d) => { t += d; if (t.length > 1e6) { rej(new Error('Too large.')); req.destroy(); } });
    req.on('end', () => { try { res(JSON.parse(t || '{}')); } catch { rej(new Error('Could not read the request.')); } });
  });

  const server = http.createServer(async (req, res) => {
    const json = (code, data) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('content-security-policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'");
    // Only answer to this computer's own names, so another website cannot reach the board through the browser.
    // "privateHost" in huntboard.json adds one more name, for a private network such as Tailscale.
    const host = (req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
    const remote = !!store.config.privateHost && host === store.config.privateHost.toLowerCase();
    if (!remote && !['localhost', '127.0.0.1'].includes(host)) return json(403, { error: 'This board only answers on this computer.' });
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    try {
      if (req.method === 'POST') {
        const origin = req.headers.origin;
        if (origin !== `${remote ? 'https' : 'http'}://${req.headers.host}` || !(req.headers['content-type'] ?? '').startsWith('application/json')) return json(403, { error: 'Blocked: this request did not come from the board.' });
        const x = await body(req);
        if (p.startsWith('/api/schedule') && extra.demo) return json(400, { error: 'Runs are turned off in the demo.' });
        if (p.startsWith('/api/telegram') && (extra.demo || !telegram)) return json(400, { error: 'Phone messages are turned off in the demo.' });
        if (p === '/api/telegram') { const r = await telegram.connect(x.token); push(); return json(200, r); }
        if (p === '/api/telegram/finish') { const r = await telegram.finish(); push(); return json(200, r); }
        if (p === '/api/telegram/off') { const r = telegram.off(); push(); return json(200, r); }
        if (p === '/api/leads/check') { if (!leads) return json(400, { error: 'Leads are turned off in the demo.' }); const r = await leads.pull(); push(); return json(200, r); }
        if (p === '/api/schedule') return json(200, scheduler.save(x));
        if (p === '/api/schedule/start') return json(200, scheduler.start({ name: 'Manual', mode: x.mode, target: x.target }) ?? {});
        if (p === '/api/schedule/stop') return json(200, scheduler.stop());
        if (p === '/api/schedule/check') return json(200, await scheduler.check());
        const m = p.match(/^\/api\/(application|task|outreach|lead)(?:\/(\d+))?$/);
        if (!m) return json(404, { error: 'Not found.' });
        const id = Number(m[2]);
        let out = {};
        if (m[1] === 'application' && id) {
          if (x.stage) out = store.setStage(id, x.stage, x.detail);
          if (x.note !== undefined) store.setNote(id, x.note);
        } else if (m[1] === 'task') out = id ? store.closeTask(id, x.state) : store.putTask(x);
        else if (m[1] === 'lead' && id) out = store.closeLead(id, x.state, x.why);
        else if (m[1] === 'outreach' && id) out = store.setOutreach(id, x.status, x.reply);
        else return json(404, { error: 'Not found.' });
        push();
        return json(200, out);
      }
      if (req.method !== 'GET') return json(405, { error: 'Not allowed.' });
      if (p === '/api/state') return json(200, { ...store.state(), schedule: scheduler?.state(), telegram: telegram?.state(), inbox: leads?.state(), ...extra });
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
      if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return json(404, { error: 'Not found.' });
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      fs.createReadStream(file).pipe(res);
    } catch (e) { if (!res.headersSent) json(400, { error: e.message }); }
  });
  server.on('close', () => { clearInterval(timer); for (const c of clients) c.end(); });
  return new Promise((ok, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', () => ok(server)); });
}
