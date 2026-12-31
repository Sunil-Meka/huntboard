// Reads a public job posting from its link: company, title, place, pay and the full text.
import dns from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import { VERSION } from './version.js';

// Only public addresses. A link must not be able to reach a router, a cloud account or another program here.
const blocked = new net.BlockList();
for (const [a, n] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
])
  blocked.addSubnet(a, n, 'ipv4');
export const isPublic = (ip) => {
  if (net.isIPv4(ip)) return !blocked.check(ip, 'ipv4');
  // Of IPv6, only ordinary internet addresses (2000::/3), and not the ones that wrap an IPv4 address.
  return (
    /^[23]/.test(ip) &&
    ip.includes(':') &&
    !/^(2002|2001:0?:|64:ff9b)/i.test(ip) &&
    ip.split(':')[0].length === 4
  );
};
const lookup = (host, options, done) =>
  dns.lookup(host, { ...options, all: true }, (e, list) => {
    if (e) return done(new Error('That website could not be found.'));
    const ok = list.filter((x) => isPublic(x.address));
    if (!ok.length) return done(new Error('That link does not lead to a public website.'));
    if (options.all) done(null, ok);
    else done(null, ok[0].address, ok[0].family);
  });

function once(url, accept) {
  return new Promise((ok, fail) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (url.protocol !== 'https:') return fail(new Error('The link must start with https://.'));
    if (net.isIP(host) && !isPublic(host))
      return fail(new Error('That link does not lead to a public website.'));
    const req = https.get(
      url,
      {
        lookup,
        headers: {
          accept,
          'user-agent': `Mozilla/5.0 (compatible; Huntboard/${VERSION})`,
          'accept-language': 'en',
        },
      },
      (res) => {
        const { statusCode: code, headers } = res;
        if (code >= 300 && code < 400 && headers.location) {
          res.resume();
          return ok({ next: new URL(headers.location, url) });
        }
        if (code !== 200) {
          res.resume();
          return fail(
            new Error(
              code === 404 || code === 410
                ? 'That posting is gone.'
                : `The website did not let Huntboard read this page (${code}).`,
            ),
          );
        }
        const parts = [];
        let size = 0;
        res.on('data', (d) => {
          parts.push(d);
          if ((size += d.length) > 4e6) req.destroy(new Error('That page is too large.'));
        });
        res.on('end', () => ok({ text: Buffer.concat(parts).toString('utf8') }));
        res.on('error', fail);
      },
    );
    const timer = setTimeout(() => req.destroy(new Error('The website took too long to answer.')), 12e3);
    req.on('error', fail).on('close', () => clearTimeout(timer));
  });
}
async function get(url, accept = 'text/html') {
  for (let i = 0; i < 5; i++) {
    const r = await once(url, accept);
    if (!r.next) return r.text;
    url = r.next;
  }
  throw new Error('That link keeps sending readers somewhere else.');
}

const NAMED = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '-',
  rsquo: "'",
  lsquo: "'",
  ldquo: '"',
  rdquo: '"',
  bull: '•',
  hellip: '...',
};
const decode = (s) =>
  s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, k) => {
    if (k[0] !== '#') return NAMED[k.toLowerCase()] ?? all;
    const n = k[1].toLowerCase() === 'x' ? parseInt(k.slice(2), 16) : Number(k.slice(1));
    return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
  });
export function plain(html) {
  let s = String(html ?? '');
  if (!/<\w/.test(s) && /&lt;\w/.test(s)) s = decode(s); // some boards send their HTML escaped
  return decode(
    s
      .replace(/<(script|style|noscript|svg|template|head|nav|footer)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<li\b[^>]*>/gi, '\n- ')
      .replace(/<h[1-6]\b[^>]*>/gi, '\n\n## ')
      .replace(/<(br|\/p|\/div|\/h[1-6]|\/ul|\/ol|\/section|\/tr)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/^(?:##|-)\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const money = (n, cur) =>
  cur === 'USD' || !cur
    ? `$${Number(n).toLocaleString('en-US')}`
    : `${Number(n).toLocaleString('en-US')} ${cur}`;
const range = (a, b, cur, per = '') =>
  a || b
    ? `${[...new Set([a, b].filter(Boolean))].map((x) => money(x, cur)).join(' - ')}${per ? ` per ${per.toLowerCase()}` : ''}`
    : '';
const list = (x) => (Array.isArray(x) ? x : x ? [x] : []);

// Most job pages carry a hidden, structured copy of the posting for search engines.
export function fromPage(html) {
  const blocks = [
    ...html.matchAll(/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi),
  ].flatMap((m) => {
    try {
      const j = JSON.parse(m[1].trim());
      return list(j).flatMap((x) => (x['@graph'] ? list(x['@graph']) : [x]));
    } catch {
      return [];
    }
  });
  const j = blocks.find((x) => list(x?.['@type']).includes('JobPosting'));
  if (j) {
    const places = list(j.jobLocation)
      .map((l) => {
        const a = l?.address ?? {};
        return typeof a === 'string'
          ? a
          : [a.addressLocality, a.addressRegion].filter((x) => typeof x === 'string').join(', ') ||
              (a.addressCountry?.name ?? a.addressCountry);
      })
      .filter((x) => typeof x === 'string' && x);
    const v = j.baseSalary?.value ?? {};
    return {
      company: plain(j.hiringOrganization?.name ?? j.hiringOrganization ?? ''),
      role: plain(j.title),
      location: [
        [...new Set(places)].slice(0, 3).join('; '),
        /TELECOMMUTE/i.test(j.jobLocationType ?? '') && 'Remote',
      ]
        .filter(Boolean)
        .join(', '),
      pay: range(v.minValue ?? v.value, v.maxValue, j.baseSalary?.currency, v.unitText),
      posted: /^\d{4}-\d\d-\d\d/.exec(j.datePosted ?? '')?.[0] ?? '',
      text: plain(j.description),
    };
  }
  const meta = (k) =>
    decode(
      html.match(new RegExp(`<meta[^>]*(?:property|name)=["']${k}["'][^>]*content=["']([^"']*)`, 'i'))?.[1] ??
        '',
    ).trim();
  const title = meta('og:title') || decode(html.match(/<title[^>]*>([^<]*)/i)?.[1] ?? '').trim();
  const body = plain(html.match(/<body[\s\S]*/i)?.[0] ?? html);
  return {
    company: meta('og:site_name'),
    role: title.split(/ [|–—-] | at /)[0].trim(),
    location: '',
    pay: '',
    posted: '',
    text: body.length > 400 ? body : '',
  };
}

const nice = (slug) =>
  decodeURIComponent(slug)
    .replace(/[-_]+/g, ' ')
    .replace(/\b\p{L}/gu, (c) => c.toUpperCase());
const VIA = [
  [/greenhouse\.io$/, 'Greenhouse'],
  [/lever\.co$/, 'Lever'],
  [/ashbyhq\.com$/, 'Ashby'],
  [/myworkdayjobs\.com$/, 'Workday'],
  [/smartrecruiters\.com$/, 'SmartRecruiters'],
  [/workable\.com$/, 'Workable'],
  [/linkedin\.com$/, 'LinkedIn'],
  [/indeed\.com$/, 'Indeed'],
  [/dice\.com$/, 'Dice'],
];

export async function readPosting(link, read = get) {
  let url;
  try {
    url = new URL(String(link ?? '').trim());
  } catch {
    throw new Error('That is not a complete link. Copy it from the address bar.');
  }
  const { hostname: host, pathname } = url,
    path = pathname.split('/').filter(Boolean),
    via = VIA.find(([re]) => re.test(host))?.[1] ?? 'Company site';
  let r;
  const board = path[0] === 'embed' ? url.searchParams.get('for') : path[0],
    id = pathname.match(/\/jobs\/(\d+)/)?.[1] ?? url.searchParams.get('token');
  if (via === 'Greenhouse' && board && id) {
    const base = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}`;
    const j = JSON.parse(await read(new URL(`${base}/jobs/${id}?pay_transparency=true`), 'application/json')),
      p = j.pay_input_ranges?.[0];
    r = {
      company: j.company_name || nice(board),
      role: j.title,
      location: j.location?.name ?? '',
      pay: p ? range(p.min_cents / 100, p.max_cents / 100, p.currency_type) : '',
      posted: (j.first_published ?? '').slice(0, 10),
      text: plain(j.content),
    };
  } else if (via === 'Lever' && path.length >= 2) {
    const j = JSON.parse(
      await read(
        new URL(
          `https://api.lever.co/v0/postings/${encodeURIComponent(path[0])}/${encodeURIComponent(path[1])}`,
        ),
        'application/json',
      ),
    );
    r = {
      company: nice(path[0]),
      role: j.text,
      location: [
        j.categories?.location,
        j.workplaceType === 'remote' && !/remote/i.test(j.categories?.location ?? '') && 'Remote',
      ]
        .filter(Boolean)
        .join(', '),
      pay: range(j.salaryRange?.min, j.salaryRange?.max, j.salaryRange?.currency),
      posted: '',
      text: [
        j.descriptionPlain,
        ...list(j.lists).map((l) => `## ${l.text}\n${plain(l.content)}`),
        j.additionalPlain,
      ]
        .filter(Boolean)
        .join('\n\n'),
    };
  } else if (via === 'Workable' && path[1] === 'j' && path[2]) {
    const j = JSON.parse(
        await read(
          new URL(
            `https://apply.workable.com/api/v2/accounts/${encodeURIComponent(path[0])}/jobs/${encodeURIComponent(path[2])}`,
          ),
          'application/json',
        ),
      ),
      l = j.location ?? {};
    r = {
      company: nice(path[0]),
      role: j.title,
      location: [l.city, l.region, j.remote && 'Remote'].filter(Boolean).join(', '),
      pay: '',
      posted: String(j.published ?? '').slice(0, 10),
      text: [
        j.description,
        j.requirements && `<h2>Requirements</h2>${j.requirements}`,
        j.benefits && `<h2>Benefits</h2>${j.benefits}`,
      ]
        .filter(Boolean)
        .map(plain)
        .join('\n\n'),
    };
  } else r = fromPage(await read(url));
  if (!r.company && via === 'Ashby' && path[0]) r.company = nice(path[0]);
  if (!r.role && !r.text)
    throw new Error('This page does not show the job to other programs. Fill in the details yourself.');
  const cut = (s, n) =>
    String(s ?? '')
      .trim()
      .slice(0, n);
  return {
    url: url.href,
    via,
    company: cut(r.company, 120),
    role: cut(r.role, 160),
    location: cut(r.location, 160),
    pay: cut(r.pay, 80),
    posted: r.posted,
    text: cut(r.text, 40000),
  };
}
