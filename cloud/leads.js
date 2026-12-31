// Runs on Vercel. Holds no secret: the list inside is encrypted, and only the private link can open it.
import crypto from 'node:crypto';
import { put, list, get, del } from '@vercel/blob';
import { answer } from './_lib/leadapi.js';
import { seal, unseal, linkKey } from './_lib/seal.js';
import share from './_lib/share.js';

const bytes = async (stream) => Buffer.from(await new Response(stream).arrayBuffer());
const store = (key) => ({
  put: async (leads) => {
    const name = `leads/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.bin`;
    await put(name, seal(key, name, { at: Date.now(), leads }), {
      access: 'private',
      addRandomSuffix: false,
      contentType: 'application/octet-stream',
    });
  },
  list: async () => {
    const out = [];
    for (const b of (await list({ prefix: 'leads/', limit: 200 })).blobs) {
      const f = await get(b.pathname, { access: 'private', useCache: false });
      if (f?.stream)
        try {
          out.push({ name: b.pathname, ...unseal(key, b.pathname, await bytes(f.stream)) });
        } catch {
          out.push({ name: b.pathname, leads: [] });
        }
    }
    return out;
  }, // sent with an old link
  remove: async (names) => {
    if (names.length) await del(names);
  },
});
export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  try {
    const { key } = req.query,
      r = await answer(
        { method: req.method, key, body: req.body, query: req.query },
        {
          open: (k) => {
            try {
              return unseal(linkKey(k), 'share', Buffer.from(share, 'base64'));
            } catch {
              return null;
            }
          },
          inbox: store(linkKey(String(key))),
        },
      );
    if (r.body === null) return res.status(r.status).end();
    if (typeof r.body === 'string')
      return res.status(r.status).setHeader('content-type', 'text/plain; charset=utf-8').send(r.body);
    return res.status(r.status).json(r.body);
  } catch (e) {
    console.error(e.name, e.message);
    return res.status(500).json({ error: 'The inbox had a problem. Try again later.' });
  }
}
