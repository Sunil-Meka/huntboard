// Sends each run's report to the person's phone through their own Telegram bot.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const people = (xs, f, max = 8) =>
  xs
    .slice(0, max)
    .map((x) => `- ${f(x)}`)
    .concat(xs.length > max ? [`- and ${xs.length - max} more`] : []);
export function reportText({ name, state, target, report, summary: s }, link) {
  const word =
    {
      done: 'finished',
      failed: 'failed',
      stopped: 'was stopped',
      missed: 'was missed',
      skipped: 'was skipped',
    }[state] ?? state;
  if (!s) return [`${name} run ${word}`, (report ?? '').slice(0, 600), link].filter(Boolean).join('\n\n');
  const part = (t, xs, f) => (xs.length ? [`${t} (${xs.length})`, ...people(xs, f)].join('\n') : null);
  return [
    `${name} run ${word}`,
    `${s.sent.length} sent${target ? ` of up to ${target}` : ''}, ${s.rejected.length} new rejections, ${s.progress.length} moved forward`,
    part('Moved forward', s.progress, (a) => `${a.company}: ${a.status}`),
    part('Needs you', s.tasks, (t) => t.title + (t.due ? ` (by ${t.due})` : '')),
    part('Follow-ups due', s.followUps, (o) => `${o.person}, ${o.org}`),
    part('Rejected', s.rejected, (a) => `${a.company}: ${a.role}`),
    part('Sent', s.sent, (a) => `${a.company}: ${a.role}, ${a.location}`),
    `So far: ${s.totals.sent} sent, ${s.totals.waiting} waiting, ${s.totals.rejected} rejected, ${s.totals.interviews} interviews`,
    state === 'done' ? null : (report ?? '').slice(0, 400),
    link,
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 4000);
}

export class Telegram {
  constructor(store, { http = fetch } = {}) {
    this.http = http;
    this.file = path.join(store.dataDir, 'telegram.json');
  }
  get config() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return null;
    }
  }
  save(x) {
    fs.writeFileSync(this.file, JSON.stringify(x, null, 2), { mode: 0o600 });
  }
  // What the web page may know. The bot key is never included.
  state() {
    const c = this.config;
    return {
      connected: !!c?.chat,
      waiting: !!c && !c.chat,
      bot: c?.bot ?? null,
      link: c && !c.chat ? `https://t.me/${c.bot}?start=${c.code}` : null,
      error: c?.error ?? null,
    };
  }
  async call(token, method, body = {}) {
    let j;
    try {
      j = await (
        await this.http(`https://api.telegram.org/bot${token}/${method}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(15e3),
        })
      ).json();
    } catch {
      throw new Error('Could not reach Telegram. Check the internet connection.');
    } // the original error could contain the key
    if (!j.ok)
      throw new Error(
        j.error_code === 401 || j.error_code === 404
          ? 'Telegram does not know that key. Copy it again from BotFather.'
          : `Telegram said: ${j.description}`,
      );
    return j.result;
  }
  async connect(token) {
    token = String(token ?? '').trim();
    if (!/^\d+:[\w-]{30,}$/.test(token))
      throw new Error('That does not look like a bot key. It has numbers, a colon, then letters.');
    const me = await this.call(token, 'getMe');
    this.save({ token, bot: me.username, code: crypto.randomBytes(12).toString('hex') });
    return this.state();
  }
  // Only the person holding the one-time link can claim the bot, even if a stranger finds it first.
  async finish() {
    const c = this.config;
    if (!c) throw new Error('Paste the bot key first.');
    if (!c.chat) {
      const hit = (await this.call(c.token, 'getUpdates')).find(
        (u) => u.message?.text === `/start ${c.code}` && u.message.chat.type === 'private',
      );
      if (!hit) throw new Error('No message yet. Open the link on your phone, tap Start, then try again.');
      this.save({ token: c.token, bot: c.bot, chat: hit.message.chat.id });
    }
    await this.send('Huntboard is connected. You will get a report here after every run.');
    return this.state();
  }
  async send(text) {
    const c = this.config;
    if (!c?.chat) return;
    try {
      await this.call(c.token, 'sendMessage', {
        chat_id: c.chat,
        text,
        link_preview_options: { is_disabled: true },
      });
      if (c.error) this.save({ ...c, error: undefined });
    } catch (e) {
      this.save({ ...c, error: e.message });
      throw e;
    }
  }
  // Links the person sent to the bot. Messages from anyone else are ignored.
  async links() {
    const c = this.config;
    if (!c?.chat) return [];
    const got = await this.call(c.token, 'getUpdates', { offset: c.next ?? 0, limit: 100 });
    if (got.length) this.save({ ...this.config, next: got.at(-1).update_id + 1 });
    return [
      ...new Set(
        got
          .filter((u) => u.message?.chat?.id === c.chat)
          .flatMap((u) => {
            const m = u.message;
            return [
              ...((m.text ?? m.caption ?? '').match(/https:\/\/[^\s<>"')\]]+/g) ?? []),
              ...[...(m.entities ?? []), ...(m.caption_entities ?? [])].map((e) => e.url).filter(Boolean),
            ];
          })
          .map((u) => u.replace(/[.,;:!?]+$/, '')),
      ),
    ];
  }
  off() {
    fs.rmSync(this.file, { force: true });
    return this.state();
  }
}
