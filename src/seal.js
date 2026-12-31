// AES-256-GCM boxes. Used for the online copy and for job leads.
import crypto from 'node:crypto';
import zlib from 'node:zlib';

export function seal(key, name, data) {
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(name)); // ties each file to its name, so files cannot be swapped
  return Buffer.concat([iv, c.update(zlib.gzipSync(JSON.stringify(data))), c.final(), c.getAuthTag()]);
}
export function unseal(key, name, box) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, box.subarray(0, 12));
  d.setAAD(Buffer.from(name));
  d.setAuthTag(box.subarray(-16));
  return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(box.subarray(12, -16)), d.final()])));
}
export const linkKey = (secret) => crypto.createHash('sha256').update(`leads:${secret}`).digest();
