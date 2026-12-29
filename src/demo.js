// Builds a workspace of invented companies so the board can be shown without anyone's real data.
import fs from 'node:fs';
import path from 'node:path';
import { today } from './parse.js';

export function makeDemo(dir) {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const day = (off) => { const d = new Date(); d.setDate(d.getDate() + off); return today(d); };
  const A = ['Maple', 'Harbor', 'Quill', 'Tandem', 'Lantern', 'Copper', 'Juniper', 'Orbit', 'Pebble', 'Saffron', 'Willow', 'Beacon', 'Cedar', 'Drift', 'Ember', 'Fable'];
  const B = ['Works', 'Labs', 'Health', 'Pay', 'Logic', 'Freight', 'Studio', 'Cloud'];
  const roles = ['Software Engineer II', 'Senior Full Stack Engineer', 'Full Stack Engineer', 'AI Engineer', 'Backend Engineer', 'Senior Backend Engineer', 'Forward Deployed Engineer'];
  const places = ['Chicago, IL (hybrid)', 'Chicago, IL (onsite)', 'Remote (US)', 'New York, NY (hybrid)', 'Austin, TX (onsite)', 'Denver, CO (hybrid)'];
  const apps = path.join(dir, 'applications');
  fs.mkdirSync(apps, { recursive: true });
  let t = '# Job Application Tracker\n\n| # | Date | Company | Role | Location | Via | Status | Folder |\n|---|---|---|---|---|---|---|---|\n';
  for (let i = 1, d = -34; d <= 0; d++) for (let k = Math.floor(rnd() * 11); k > 0; k--, i++) {
    const company = `${pick(A)} ${pick(B)}`, role = pick(roles), date = day(d), folder = `${date}_demo_${i}`;
    const r = rnd(), wait = Math.min(-d, 2 + Math.floor(rnd() * 12));
    const status = r < 0.22 && d < -3 ? `Rejected ${day(d + wait)}` : r > 0.985 ? `**Interview** ${day(2)}: technical screen` : r > 0.96 ? '**Moving forward**: recruiter call' : 'Submitted';
    t += `| ${i} | ${date} | ${company} | ${role} | ${pick(places)} | ${pick(['Greenhouse', 'Ashby', 'Lever', 'Workday', 'Company site', 'Dice contract'])} | ${status} | [link](${folder}/application.md) |\n`;
    fs.mkdirSync(path.join(apps, folder), { recursive: true });
    fs.writeFileSync(path.join(apps, folder, 'application.md'), `# ${company} - ${role}\nSubmitted ${date}.\n\n## Answers\nAuthorized to work: Yes. Start date: two weeks after an offer.\n`);
    fs.writeFileSync(path.join(apps, folder, 'jd.txt'), `${role} at ${company}\nPay: $130,000 - $165,000\n\nThis is an invented job used for the demo.\n`);
  }
  t += `\n## Notes\n- **Responses as of ${day(0)} (demo):** Two recruiters answered. One screen is booked.\n`;
  fs.writeFileSync(path.join(apps, 'tracker.md'), t);
  fs.writeFileSync(path.join(dir, 'huntboard.json'), JSON.stringify({ title: 'Demo job search', homeLabel: 'Chicago area', homePlaces: ['Chicago'], companyCap: 6 }, null, 2));
  return (store) => {
    store.putTask({ key: 'd1', title: 'Finish the Harbor Pay coding test', detail: '90 minutes, any language.', due: day(3) }, 'demo');
    store.putTask({ key: 'd2', title: 'Confirm a time with Quill Health', detail: 'They offered Tuesday or Thursday afternoon.', due: day(1) }, 'demo');
    store.putTask({ key: 'd3', title: 'Create a password for the Cedar Cloud application', detail: 'Everything else is filled in.' }, 'demo');
    store.putOutreach({ key: 'o1', person: 'Alex Rivera, Recruiter', org: 'Harbor Pay', role: 'Full Stack Engineer', channel: 'LinkedIn', status: 'replied', on_date: day(-4), message: 'Hi Alex, I just applied for the Full Stack role.', reply: 'Thanks, let us talk this week.' }, 'demo');
    store.putLead({ url: 'https://jobs.example.com/marigold/ai-engineer', company: 'Marigold Robotics', role: 'AI Engineer', location: 'Chicago, IL (hybrid)', pay: '$140,000 - $170,000', note: 'Agent work in Python, two years asked.' }, 'ChatGPT');
    store.putLead({ url: 'https://jobs.example.com/tidewater/full-stack', company: 'Tidewater Bank', role: 'Full Stack Engineer', location: 'Remote (US)', pay: '$130,000 - $150,000', note: 'React and Node.js.' }, 'ChatGPT');
    store.putOutreach({ key: 'o2', person: 'Hiring team', org: 'Lantern Labs', role: 'AI Engineer', channel: 'Email', status: 'scheduled', on_date: day(2), message: 'Hi, I saw your post.' }, 'demo');
  };
}

// Writes the demo as plain files that any static web host can serve. Uses invented data only.
export async function exportDemo(out, app) {
  const { Store } = await import('./store.js');
  const os = await import('node:os');
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} is not empty. Choose a new folder.`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huntboard-demo-'));
  const fill = makeDemo(dir); const store = new Store(dir); fill(store);
  fs.cpSync(path.join(app, 'public'), out, { recursive: true });
  const page = path.join(out, 'index.html');
  fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta name="board" content="static">'));
  fs.mkdirSync(path.join(out, 'data/application'), { recursive: true });
  const put = (n, x) => fs.writeFileSync(path.join(out, 'data', `${n}.json`), JSON.stringify(x));
  const state = { ...store.state(), demo: true, workspace: '/path/to/my-job-search', appDir: '/path/to/huntboard' };
  put('state', state);
  for (const a of state.applications) put(`application/${a.num}`, store.application(a.num));
  return state.applications.length;
}
