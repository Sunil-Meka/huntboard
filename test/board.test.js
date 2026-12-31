// The board as a person uses it: adding, importing, interviews, next moves, settings, the command line and the demo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Store } from '../src/store.js';
import { handle } from '../src/mcp.js';
import { serve } from '../src/server.js';
import { parseProfile, editProfile, profileReady } from '../src/profile.js';
import {
  companyKey,
  dayComesFirst,
  importDate,
  importStage,
  realDate,
  roleKey,
  today,
} from '../public/js/rules.js';
import { parseCsv, guessColumns, pickRows } from '../public/js/csv.js';
import { interviewIcs } from '../public/js/ics.js';
import { nextMoves, weekProgress, weekStart } from '../public/js/moves.js';

const APP = path.resolve(import.meta.dirname, '..');
const BIN = path.join(APP, 'bin/huntboard.js');
const HEAD =
  '# T\n\n| # | Date | Company | Role | Location | Via | Status | Folder |\n|---|---|---|---|---|---|---|---|\n';
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hb-'));
const day = (off) => {
  const d = new Date();
  d.setDate(d.getDate() + off);
  return today(d);
};
const PDF = Buffer.from('%PDF-1.4 test').toString('base64');

function space({ rows = '', config = {}, profile } = {}) {
  const d = temp();
  fs.mkdirSync(path.join(d, 'applications'));
  fs.writeFileSync(path.join(d, 'applications/tracker.md'), `${HEAD}${rows}\n## Notes\n- keep me\n`);
  fs.writeFileSync(path.join(d, 'huntboard.json'), JSON.stringify(config));
  if (profile) fs.writeFileSync(path.join(d, 'PROFILE.md'), profile);
  return new Store(d);
}
const tracker = (s) => fs.readFileSync(s.tracker, 'utf8');
const add = (s, company, more = {}) =>
  s.addApplication({ company, role: 'Dev', location: 'Remote', via: 'Site', ...more });

test('a spreadsheet with quotes, line breaks, semicolons and odd headers is read correctly', () => {
  const a = parseCsv(
    '\uFEFFJob Title,Company Name,Date Applied,Stage,Notes\r\n"Dev, Senior","Say ""Hi"" Inc",12/1/2026,Applied,"two\nlines"\r\n\r\nOps,Bolt,,Rejected,\r\n',
  );
  assert.deepEqual(a.rows, [
    ['Dev, Senior', 'Say "Hi" Inc', '12/1/2026', 'Applied', 'two\nlines'],
    ['Ops', 'Bolt', '', 'Rejected', ''],
  ]);
  const [first] = pickRows(a.rows, guessColumns(a.headers));
  assert.deepEqual(
    [first.company, first.role, first.date, first.status, first.note],
    ['Say "Hi" Inc', 'Dev, Senior', '12/1/2026', 'Applied', 'two\nlines'],
  );
  assert.deepEqual(parseCsv('Company;Role\nAcme;Dev').rows, [['Acme', 'Dev']]);
  const map = guessColumns(['Company', 'Job link', 'Job title']);
  assert.equal(map.role, 2);
  assert.equal(map.url, 1);
});

test('import keeps dates and statuses, and says why a row was left out', () => {
  assert.equal(importDate('2026-12-01'), '2026-12-01');
  assert.equal(importDate('12/1/2026'), '2026-12-01');
  assert.equal(importDate('someday'), null);
  assert.equal(importStage('Wishlist'), null);
  const s = space();
  const r = s.importApplications([
    { company: 'Acme', role: 'Dev', date: day(-9), status: 'Rejected' },
    {
      company: 'Bolt | Co',
      role: 'Ops',
      date: day(-3),
      status: 'Applied',
      url: 'https://j.co/1',
      note: 'nice people',
    },
    { company: 'acme', role: 'dev', status: 'Applied' },
    { company: '', role: 'Dev' },
    { company: 'Later', role: 'Dev', status: 'Wishlist' },
    { company: 'Odd', role: 'Dev', date: 'someday' },
    { company: 'Future', role: 'Dev', date: day(3) },
  ]);
  assert.equal(r.added, 2);
  assert.deepEqual(
    r.skipped.map((x) => x.row),
    [4, 5, 6, 7, 8],
  );
  assert.deepEqual(
    s.all('select company, stage from applications order by num').map((a) => [a.company, a.stage]),
    [
      ['Acme', 'rejected'],
      ['Bolt / Co', 'submitted'],
    ],
  );
  assert.equal(s.application(2).note, 'nice people');
  assert.match(tracker(s), /## Notes\n- keep me/);
  assert.equal(s.importApplications([{ company: 'Acme', role: 'Dev' }]).added, 0);
  assert.throws(() => s.importApplications([]), /nothing to import/);
});

test('a hand-added application keeps its date, answers and resume', () => {
  const s = space();
  const { num, folder } = add(s, 'Acme', { date: day(-4), answers: 'Pay: $1', resume: PDF });
  assert.equal(s.application(num).date, day(-4));
  assert.ok(fs.existsSync(path.join(s.appsDir, folder, 'resume_sent.pdf')));
  assert.throws(() => add(s, 'Bolt', { date: day(2) }), /today or earlier/);
  assert.throws(() => add(s, 'Bolt', { resume: Buffer.from('<html>').toString('base64') }), /PDF/i);
  assert.equal(s.summary().total, 1, 'a refused application leaves nothing behind');
  const again = add(s, 'Acme', { date: day(-4), allow_duplicate: true, answers: 'Pay: $2' });
  assert.notEqual(again.folder, folder, 'two applications never share a folder');
});

test('details can be fixed and an application removed, without touching other rows', () => {
  const s = space();
  add(s, 'Acme');
  add(s, 'Bolt');
  add(s, 'Cog');
  s.setNote(2, 'private');
  s.putTask({ key: 'k', title: 'Call', num: 2 });
  s.editApplication(1, { company: 'Acme $& Sons', date: day(-1) });
  assert.match(tracker(s), /\| Acme \$& Sons \|/);
  assert.throws(() => s.editApplication(1, { role: ' ' }), /Missing role/);
  s.removeApplication(2);
  assert.deepEqual(
    s.all('select num from applications order by num').map((a) => a.num),
    [1, 3],
  );
  assert.equal(s.get("select num from tasks where key='k'").num, null);
  assert.equal(s.get('select count(*) n from notes').n, 0);
  assert.match(tracker(s), /## Notes\n- keep me/);
  assert.throws(() => s.removeApplication(2), /no application/);
});

test('an interview moves the application forward, and reporting it twice changes nothing', () => {
  const s = space();
  add(s, 'Acme');
  const x = { num: 1, on_date: day(2), at_time: '14:00', kind: 'Phone screen', who: 'Ann' };
  const a = s.putInterview(x, 'Claude'),
    b = s.putInterview({ ...x, who: 'Ann Lee' }, 'Claude');
  assert.equal(a.id, b.id);
  assert.equal(b.who, 'Ann Lee');
  assert.equal(s.get('select stage from applications').stage, 'interview');
  s.setStage(1, 'rejected');
  assert.ok(
    s.state().reached.some((r) => r.num === 1),
    'the interview still counts after a rejection',
  );
  for (const [bad, why] of [
    [{ on_date: 'Friday' }, /date/],
    [{ at_time: '2 PM' }, /HH:MM/],
    [{ minutes: 0.5 }, /5 to 600/],
    [{ num: 9 }, /no application/],
  ])
    assert.throws(() => s.putInterview({ ...x, ...bad }), why);
  s.removeInterview(a.id);
  assert.equal(s.state().interviews.length, 0);
});

test('next moves put the urgent things first and hidden ones stay hidden', () => {
  const s = space({ config: { weeklyGoal: 5 } });
  for (const c of ['Soon', 'Past', 'Won']) add(s, c);
  s.putInterview({ num: 1, on_date: day(1), kind: 'Phone screen' });
  s.putInterview({ num: 2, on_date: day(-1), who: 'Bo' });
  s.setStage(3, 'offer');
  s.putTask({ key: 'late', title: 'Overdue thing', due: day(-2) });
  s.putOutreach({ key: 'o', person: 'Cy', org: 'Dot', status: 'sent', on_date: day(-8) });
  const titles = () => nextMoves(s.state()).map((m) => m.title);
  const t = titles();
  assert.deepEqual(t.slice(0, 3), [
    'Answer the offer from Won',
    'Prepare for your phone screen at Soon',
    'Overdue thing',
  ]);
  assert.ok(
    t.includes('Send Bo a thank-you note') &&
      t.includes('Follow up with Cy') &&
      t.at(-1).startsWith('Send 2 more'),
  );
  s.hideMove(nextMoves(s.state()).find((m) => m.kind === 'thanks').key);
  assert.ok(!titles().includes('Send Bo a thank-you note'));
  assert.throws(() => s.hideMove("x'; drop"), /Unknown suggestion/);
});

test('weeks start on Monday, across a new year too', () => {
  assert.equal(weekStart('2026-12-27'), '2026-12-21');
  assert.equal(weekStart('2027-01-01'), '2026-12-28');
  const state = {
    today: '2027-01-01',
    config: { weeklyGoal: 9 },
    applications: ['2026-12-27', '2026-12-28', '2027-01-01'].map((date) => ({ date, stage: 'submitted' })),
  };
  assert.equal(weekProgress(state).sent, 2);
});

test('the calendar file is valid: escaped text, short lines, right times', () => {
  const app = { company: 'Smith, Jones; Co', role: 'Dev' };
  const ics = interviewIcs(
    {
      id: 3,
      on_date: '2026-12-31',
      at_time: '23:30',
      minutes: 60,
      kind: 'Call',
      place: 'https://x.co/' + 'a'.repeat(120),
      note: 'one\ntwo é',
    },
    app,
  );
  assert.match(ics, /DTSTART:20261231T233000\r\nDTEND:20270101T003000/);
  assert.match(ics, /SUMMARY:Call: Smith\\, Jones\\; Co/);
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  assert.match(ics.replaceAll('\r\n ', ''), /one\\ntwo é/);
  assert.match(interviewIcs({ id: 1, on_date: '2026-12-31' }, app), /DTSTART;VALUE=DATE:20261231/);
});

test('the profile page changes only what was typed', () => {
  const md = fs.readFileSync(path.join(APP, 'templates/PROFILE.md'), 'utf8');
  assert.equal(profileReady(md), false, 'an empty profile is not ready');
  const { fields, sections } = parseProfile(md);
  const next = editProfile(md, {
    fields: { [fields[0].label]: 'A $& B\n- Email: x' },
    sections: { [sections[0].title]: 'Did it\n## Not a heading' },
  });
  const got = parseProfile(next);
  assert.equal(got.fields[0].value, 'A $& B - Email: x');
  assert.deepEqual(
    got.sections.map((x) => x.title),
    sections.map((x) => x.title),
  );
  assert.deepEqual(got.fields.slice(1), fields.slice(1));
});

test('settings are checked, and keys the page does not show are kept', () => {
  const s = space({ config: { privateHost: 'a.ts.net', companyCaps: { Acme: 9 } } });
  s.saveSettings({ title: 'Mine', weeklyGoal: 12, homePlaces: ['Reno', ' '] });
  const saved = JSON.parse(fs.readFileSync(s.configFile, 'utf8'));
  assert.deepEqual(
    [saved.privateHost, saved.companyCaps.Acme, saved.weeklyGoal, saved.homePlaces],
    ['a.ts.net', 9, 12, ['Reno']],
  );
  assert.throws(() => s.saveSettings({ companyCap: 0 }), /1 to 99/);
  assert.throws(() => s.saveSettings({ weeklyGoal: 'lots' }), /1 to 500/);
});

test('the page can do its work through the server, and rules ask before they are broken', async () => {
  const s = space({ profile: '# About me\n\n- Name: \n' });
  const srv = await serve(s, 0),
    port = srv.address().port;
  const call = (method, p, body) =>
    new Promise((ok) => {
      const r = http.request(
        {
          port,
          host: '127.0.0.1',
          method,
          path: p,
          headers: { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json' },
        },
        (res) => {
          let t = '';
          res
            .on('data', (d) => {
              t += d;
            })
            .on('end', () => ok({ status: res.statusCode, body: JSON.parse(t) }));
        },
      );
      r.end(body && JSON.stringify(body));
    });
  const post = (p, body) => call('POST', p, body),
    job = { company: 'Acme', role: 'Dev', location: 'L', via: 'V' };
  try {
    assert.equal((await post('/api/application', { ...job, stage: 'moving' })).status, 200);
    const again = await post('/api/application', job);
    assert.deepEqual([again.status, again.body.allow], [409, 'allow_duplicate']);
    assert.equal((await post('/api/application', { ...job, allow_duplicate: true })).status, 200);
    assert.equal((await post('/api/interview', { num: 1, on_date: day(1) })).status, 200);
    assert.equal((await post('/api/application/1', { prep: 'Know the product.' })).status, 200);
    assert.equal((await call('GET', '/api/application/1')).body.prep.trim(), 'Know the product.');
    assert.equal((await post('/api/profile', { fields: { Name: 'Sam' } })).body.fields[0].value, 'Sam');
    assert.equal((await post('/api/settings', { weeklyGoal: 3 })).status, 200);
    assert.equal((await post('/api/import', { rows: [{ company: 'Bolt', role: 'Dev' }] })).body.added, 1);
    assert.equal(
      (await post('/api/lead', { url: 'https://j.co/1', company: 'Cog', role: 'Dev' })).status,
      200,
    );
    assert.equal(
      (await post('/api/lead', { url: 'https://j.co/1', company: 'Cog', role: 'Dev' })).status,
      409,
    );
    assert.equal((await post('/api/application/2', { remove: true })).status, 200);
    const { body } = await call('GET', '/api/state');
    assert.deepEqual(
      [
        body.applications.length,
        body.applications.find((a) => a.num === 1).stage,
        body.interviews.length,
        body.config.weeklyGoal,
      ],
      [2, 'interview', 1, 3],
    );
  } finally {
    srv.closeAllConnections();
    srv.close();
  }
});

test('an assistant can book interviews, save preparation and save jobs', () => {
  const s = space(),
    me = { name: 'claude' };
  add(s, 'Acme');
  const call = (name, args = {}) => {
    const r = handle(s, { id: 1, method: 'tools/call', params: { name, arguments: args } }, me).result;
    return r.isError ? r.content[0].text : JSON.parse(r.content[0].text);
  };
  assert.equal(call('add_interview', { num: 1, on_date: day(1), at_time: '09:00' }).num, 1);
  assert.equal(call('save_prep', { num: 1, text: '# Likely questions' }).saved, true);
  assert.equal(call('save_job', { url: 'https://j.co/1', company: 'Bolt', role: 'Dev' }).state, 'new');
  assert.equal(call('save_job', { url: 'https://j.co/2', company: 'Acme', role: 'Dev' }).saved, false);
  const o = call('get_overview');
  assert.equal(o.interviews.length, 1);
  assert.match(o.next_moves[0].title, /Prepare for your interview at Acme/);
  assert.match(call('add_interview', { num: 1 }), /Missing on_date/);
});

const cli = (args, cwd = temp()) =>
  spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', timeout: 20000 });
test('the command line sets up a folder, imports a spreadsheet and explains mistakes', () => {
  const d = temp(),
    ws = path.join(d, 'my search');
  assert.match(cli(['init', ws], d).stdout, /Ready/);
  fs.appendFileSync(path.join(ws, 'PROFILE.md'), 'MINE');
  assert.match(cli(['init', ws], d).stdout, /kept +PROFILE.md/);
  assert.match(fs.readFileSync(path.join(ws, 'PROFILE.md'), 'utf8'), /MINE/);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(ws, '.mcp.json'), 'utf8')).mcpServers.huntboard.args.at(-1),
    ws,
  );
  fs.writeFileSync(path.join(ws, 'old.csv'), 'Company,Role\nAcme,Dev\n,\nBolt,\n');
  assert.match(cli(['import', 'old.csv'], ws).stdout, /Added 1\. Skipped 1\./);
  assert.match(
    cli(['status'], path.join(ws, 'applications')).stdout,
    /1 applications[\s\S]*Next moves[\s\S]*Fill in your profile/,
  );
  for (const [args, why] of [
    [['fly'], /no "fly" command/],
    [['--bogus'], /bogus/],
    [['start', '--port', 'abc'], /port must be a number/],
    [['import'], /Name a CSV/],
    [['toString'], /no "toString" command/],
  ]) {
    const r = cli(args, ws);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, why);
    assert.doesNotMatch(r.stderr, /at .*\.js:\d+/, 'no stack traces');
  }
  assert.match(cli(['--help']).stdout, /huntboard demo/);
  assert.equal(
    cli(['--version']).stdout.trim(),
    JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).version,
  );
});

test('the public demo is complete and holds nothing from this computer', () => {
  const out = path.join(temp(), 'site');
  assert.equal(cli(['export-demo', out]).status, 0);
  const state = JSON.parse(fs.readFileSync(path.join(out, 'data/state.json'), 'utf8'));
  assert.ok(state.interviews.length >= 3 && state.applications.some((a) => a.stage === 'offer'));
  assert.ok(JSON.parse(fs.readFileSync(path.join(out, 'data/profile.json'), 'utf8')).fields.length > 5);
  for (const f of fs.readdirSync(out, { recursive: true })) {
    const p = path.join(out, f);
    if (/\.(json|html|js|css|svg)$/.test(f)) {
      const t = fs.readFileSync(p, 'utf8');
      for (const secret of [os.homedir(), APP, 'huntboard-demo-'])
        assert.ok(!t.includes(secret), `${f} contains ${secret}`);
    }
  }
});
