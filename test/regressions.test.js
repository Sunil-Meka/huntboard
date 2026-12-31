// Each of these was a real defect once.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { Store } from '../src/store.js';
import { serve } from '../src/server.js';
import {
  companyKey,
  dayComesFirst,
  importDate,
  importStage,
  realDate,
  roleKey,
  today,
} from '../public/js/rules.js';
import { guessColumns } from '../public/js/csv.js';

const APP = path.resolve(import.meta.dirname, '..');
const day = (off) => {
  const d = new Date();
  d.setDate(d.getDate() + off);
  return today(d);
};
function space({ eol = '\n' } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hb-'));
  fs.mkdirSync(path.join(d, 'applications'));
  for (const [from, to] of [
    ['tracker.md', 'applications/tracker.md'],
    ['PROFILE.md', 'PROFILE.md'],
    ['huntboard.json', 'huntboard.json'],
  ]) {
    fs.writeFileSync(
      path.join(d, to),
      fs.readFileSync(path.join(APP, 'templates', from), 'utf8').replace(/\r?\n/g, eol),
    );
  }
  return d;
}
const job = (company, more) => ({ company, role: 'Dev', location: 'Remote', via: 'Site', ...more });

test('programs that write at the same moment never lose an application', async () => {
  const d = space(),
    each = 25;
  const code = `import { Store } from ${JSON.stringify(pathToFileURL(path.join(APP, 'src/store.js')).href)};
    const s = new Store(process.argv[1]); let ok = 0;
    for (let i = 0; i < ${each}; i++) { s.addApplication({ company: process.argv[2] + i, role: 'Dev', location: 'L', via: 'V' }); ok++; }
    console.log(ok);`;
  const run = (name) =>
    new Promise((ok) => {
      const c = spawn(process.execPath, ['--input-type=module', '-e', code, d, name]);
      let out = '',
        err = '';
      c.stdout.on('data', (x) => {
        out += x;
      });
      c.stderr.on('data', (x) => {
        err += x;
      });
      c.on('close', (status) => ok({ status, out: out.trim(), err }));
    });
  const all = await Promise.all(['Ann', 'Bob', 'Cat'].map(run));
  for (const r of all) assert.deepEqual([r.status, r.out], [0, String(each)], r.err);
  const nums = fs
    .readFileSync(path.join(d, 'applications/tracker.md'), 'utf8')
    .split('\n')
    .map((l) => l.match(/^\|\s*(\d+)\s*\|/)?.[1])
    .filter(Boolean);
  assert.equal(nums.length, 3 * each);
  assert.equal(new Set(nums).size, 3 * each, 'every application has its own number');
  assert.equal(new Store(d).summary().total, 3 * each);
});

test('letters split between two network packets arrive whole, and people and tasks can be added twice', async () => {
  const s = new Store(space()),
    srv = await serve(s, 0),
    port = srv.address().port;
  const post = (p, x, split) =>
    new Promise((ok) => {
      const r = http.request(
        {
          port,
          host: '127.0.0.1',
          method: 'POST',
          path: p,
          headers: { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json' },
        },
        (res) => {
          res.resume().on('end', () => ok(res.statusCode));
        },
      );
      const b = Buffer.from(JSON.stringify(x));
      if (!split) return r.end(b);
      const at = b.indexOf(0xc3) + 1;
      r.write(b.subarray(0, at));
      setTimeout(() => r.end(b.subarray(at)), 40);
    });
  try {
    assert.equal(await post('/api/application', job('Nestlé'), true), 200);
    assert.match(fs.readFileSync(s.tracker, 'utf8'), /\| Nestlé \|/);
    const al = { person: 'Al', org: 'Acme', status: 'replied', message: 'Hi', reply: 'Hello' };
    assert.equal(await post('/api/outreach', al), 200);
    assert.equal(await post('/api/outreach', { ...al, status: 'sent', message: '', reply: undefined }), 200);
    assert.deepEqual(
      s.all('select message, reply from outreach order by id').map((o) => [o.message, o.reply]),
      [
        ['Hi', 'Hello'],
        ['', ''],
      ],
    );
    assert.equal(await post('/api/task', { title: 'Call Bob' }), 200);
    s.closeTask(1);
    assert.equal(await post('/api/task', { title: 'Call Bob' }), 200);
    assert.equal(s.get("select count(*) n from tasks where state='open'").n, 1);
  } finally {
    srv.closeAllConnections();
    srv.close();
  }
});

test('an assistant updating a person or task keeps what it did not mention', () => {
  const s = new Store(space());
  s.putOutreach({ person: 'Al', org: 'Acme', status: 'sent', message: 'Hi', on_date: day(-3) }, 'claude');
  const o = s.putOutreach({ person: 'Al', org: 'Acme', status: 'replied', reply: 'Hello' }, 'claude');
  assert.deepEqual([o.message, o.reply, o.on_date], ['Hi', 'Hello', day(-3)]);
  s.putTask({ key: 'k', title: 'Test', due: day(2) });
  assert.equal(s.putTask({ key: 'k', title: 'Take the test' }).due, day(2));
});

test('adding a removed application again saves the new answers', () => {
  const s = new Store(space());
  s.addApplication(job('Acme', { answers: 'Pay: 100' }));
  s.removeApplication(1);
  const { num } = s.addApplication(job('Acme', { answers: 'Pay: 150' }));
  assert.match(s.application(num).sent, /Pay: 150/);
});

test('files with Windows line endings work and keep them', () => {
  const d = space({ eol: '\r\n' }),
    s = new Store(d);
  s.addApplication(job('Acme'));
  s.setStage(1, 'interview');
  assert.equal(s.get('select stage from applications').stage, 'interview');
  assert.ok(s.profile().fields.length > 5);
  s.saveProfile({ fields: { Name: 'Sam' } });
  assert.equal(new Store(d).profile().fields[0].value, 'Sam');
  for (const f of [s.tracker, s.profileFile])
    assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /[^\r]\n/, 'no mixed endings');
});

test('status words from real spreadsheets are read as people mean them', () => {
  const read = {
    'Not moving forward': 'rejected',
    'No longer in progress': 'rejected',
    'No offer': 'rejected',
    "Didn't pass phone screen": 'rejected',
    'Not selected': 'rejected',
    'Rejected after interview': 'rejected',
    'Offer declined': 'closed',
    Withdrew: 'closed',
    'Not interested': 'closed',
    Applied: 'submitted',
    '': 'submitted',
    'No response': 'submitted',
    'In progress': 'submitted',
    'Application screening': 'submitted',
    'Phone screen': 'interview',
    'Offer received': 'offer',
    'Coding test': 'assessment',
    'Assessment passed': 'assessment',
    'Moving forward': 'moving',
    'Next round': 'moving',
    Wishlist: null,
    'Not applied yet': null,
  };
  for (const [text, stage] of Object.entries(read)) assert.equal(importStage(text), stage, text);
  const map = guessColumns(['Company', 'Title', 'City', 'State', 'Status']);
  assert.deepEqual([map.status, map.location], [4, 2]);
});

test('day-first dates are noticed, and impossible dates are refused', () => {
  assert.equal(dayComesFirst(['03/04/2026', '25/12/2026']), true);
  assert.equal(dayComesFirst(['03/04/2026', '12/25/2026']), false);
  assert.equal(importDate('03/04/2026', true), '2026-04-03');
  assert.equal(importDate('03/04/2026'), '2026-03-04');
  for (const bad of ['0026-12-09', '2026-02-31', '2026-13-01', '', null])
    assert.equal(realDate(bad), false, String(bad));
  const s = new Store(space());
  assert.throws(() => s.addApplication(job('Acme', { date: '0026-12-09' })), /date/);
  assert.throws(() => s.addApplication(job('Acme', { date: '2026-02-31' })), /date/);
});

test('names in any language, and titles that differ by a symbol, stay apart', () => {
  assert.notEqual(companyKey('ソニー'), companyKey('トヨタ'));
  assert.notEqual(roleKey('C# Developer (Payments)'), roleKey('C Developer (Growth)'));
  assert.notEqual(roleKey('C++ Engineer'), roleKey('C Engineer'));
  assert.equal(roleKey('Engineer (ab12cd34)'), roleKey('Engineer (Remote)'));
  const s = new Store(space()),
    dev = 'エンジニア';
  s.addApplication(job('ソニー', { role: dev }));
  assert.equal(s.addApplication(job('ソニー', { role: 'デザイナー' })).num, 2);
  assert.throws(() => s.addApplication(job('ソニー', { role: dev })), /Already applied/);
  assert.equal(
    s.importApplications([
      { company: 'トヨタ', role: dev },
      { company: 'ホンダ', role: dev },
    ]).added,
    2,
  );
});

test('a folder name from an assistant cannot break the tracker', () => {
  const s = new Store(space());
  for (const folder of [
    'a (2)',
    'x|y',
    '..',
    'a\n| 5000 | 2026-01-01 | Fake | Dev | L | V | Submitted | [link](z/application.md) |',
  ])
    assert.throws(() => s.addApplication(job('Acme', { folder })), /folder name/, folder);
  s.addApplication(job('Acme', { folder: 'applications/prepared one' }), 'claude');
  assert.throws(() => s.addApplication(job('Bolt', { folder: 'prepared one' })), /already belongs/);
  assert.equal(s.summary().total, 1);
});

test('an assistant cannot log a job another assistant is working on', () => {
  const s = new Store(space());
  s.saveProgress({ company: 'Acme', role: 'Dev', step: 'form filled' }, 'claude');
  assert.throws(() => s.addApplication(job('Acme'), 'codex'), /claude is working on this/);
  assert.equal(s.addApplication(job('Acme'), 'claude').num, 1);
});
