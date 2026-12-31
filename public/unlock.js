// Opens the encrypted online copy. The password turns into a key on this device and is never sent anywhere.
const db = () =>
  new Promise((ok, no) => {
    const r = indexedDB.open('huntboard', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('k');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
const kv = async (mode, f) => {
  const d = await db();
  return new Promise((ok, no) => {
    const r = f(d.transaction('k', mode).objectStore('k'));
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
};
let key = null;
export const ready = () => !!key;
export const savedKey = async () => {
  try {
    key = await kv('readonly', (s) => s.get('key'));
  } catch {
    key = null;
  }
  return !!key;
};
export const forget = async () => {
  key = null;
  try {
    await kv('readwrite', (s) => s.delete('key'));
  } catch {
    /* nothing was stored */
  }
};
export async function unlock(password, remember) {
  const { salt, iterations } = await (await fetch('data/lock.json', { cache: 'no-store' })).json();
  const raw = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password.trim().toLowerCase()),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations,
      salt: Uint8Array.from(salt.match(/../g), (x) => parseInt(x, 16)),
    },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  await open('state');
  if (remember)
    try {
      await kv('readwrite', (s) => s.put(key, 'key'));
    } catch {
      /* private windows cannot store it */
    }
}
export async function open(name) {
  const r = await fetch(`data/${name}.bin`, { cache: 'no-store' });
  if (!r.ok) throw new Error('The online copy could not be loaded. Try again in a minute.');
  const b = await r.arrayBuffer();
  let plain;
  try {
    plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b.slice(0, 12), additionalData: new TextEncoder().encode(name) },
      key,
      b.slice(12),
    );
  } catch {
    const e = new Error('That password does not open this board.');
    e.locked = true;
    throw e;
  }
  return new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
