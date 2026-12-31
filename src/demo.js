// Builds a workspace of invented companies so the board can be shown without anyone's real data.
import fs from 'node:fs';
import path from 'node:path';
import { today } from '../public/js/rules.js';

const JD = (role, company, pay) => `${role} at ${company}
Pay: ${pay}

About the job
You will join a team of six that builds the tools our customers use every day.

What we look for
- Three or more years of experience building web applications in production
- Strong knowledge of TypeScript and a relational database such as PostgreSQL
- Experience running services in the cloud and fixing them when they break
- Ability to explain a technical choice to people who are not engineers

This is an invented job used for the demo.
`;
const ANSWERS = (company, role, date, pay = '$150,000') => `# ${company} - ${role}
Submitted ${date}. https://jobs.example.com/${company.toLowerCase().replace(/\W+/g, '-')}

## Answers
- Expected salary: ${pay}
- Earliest start date: two weeks after an offer
- Authorized to work: Yes, no sponsorship needed
- Willing to relocate: Yes, for the right team
`;
const PREP = `## The short version
They build scheduling software for clinics. The team owns booking, reminders and the clinic dashboard.

## Questions they are likely to ask
- **Tell me about a system you fixed under pressure.** Use the checkout outage: what broke, how you found it, what you changed so it could not happen again.
- **How do you decide what to build first?** Use the reporting project, where you cut half the scope and shipped in three weeks.
- **How would you design appointment booking?** Start with two people booking one slot. Talk about locking, then reminders, then time zones.

## Ask them
- What does a clinic complain about most today?
- Who decides what the team works on next?

## Be ready to explain
You wrote $150,000 on the form. The posting says $140,000 - $170,000.
`;

export function makeDemo(dir) {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const day = (off) => {
    const d = new Date();
    d.setDate(d.getDate() + off);
    return today(d);
  };
  const A = [
    'Maple',
    'Tandem',
    'Copper',
    'Juniper',
    'Orbit',
    'Pebble',
    'Saffron',
    'Willow',
    'Beacon',
    'Drift',
    'Ember',
    'Fable',
    'Granite',
    'Kestrel',
    'Meadow',
    'Nimbus',
  ];
  const B = ['Works', 'Labs', 'Pay', 'Logic', 'Freight', 'Studio', 'Cloud', 'Foods', 'Energy'];
  const roles = [
    'Software Engineer II',
    'Senior Full Stack Engineer',
    'Full Stack Engineer',
    'Product Engineer',
    'Backend Engineer',
    'Senior Backend Engineer',
    'Frontend Engineer',
  ];
  const places = [
    'Chicago, IL (hybrid)',
    'Chicago, IL (onsite)',
    'Remote (US)',
    'New York, NY (hybrid)',
    'Austin, TX (onsite)',
    'Denver, CO (hybrid)',
  ];
  const sources = ['Greenhouse', 'Ashby', 'Lever', 'Workday', 'Company site', 'Referral'];
  // The companies the story follows: days since it was sent, then what happened.
  const story = [
    [
      -31,
      'Harbor Health',
      'Full Stack Engineer',
      'Chicago, IL (hybrid)',
      'Referral',
      `**Offer** ${day(-1)}: answer by ${day(5)}`,
    ],
    [
      -24,
      'Quill Clinics',
      'Software Engineer II',
      'Chicago, IL (hybrid)',
      'Greenhouse',
      `**Interview** ${day(-6)}: technical interview booked`,
    ],
    [
      -19,
      'Lantern Maps',
      'Senior Full Stack Engineer',
      'Remote (US)',
      'Company site',
      `**Interview** ${day(-5)}: hiring manager call`,
    ],
    [
      -16,
      'Cedar Transit',
      'Backend Engineer',
      'Denver, CO (hybrid)',
      'Ashby',
      `**Interview** ${day(-8)}: phone screen`,
    ],
    [
      -13,
      'Tidewater Bank',
      'Full Stack Engineer',
      'New York, NY (hybrid)',
      'Workday',
      `Assessment ${day(-2)}: 90 minutes, any language`,
    ],
    [
      -9,
      'Marigold Robotics',
      'Product Engineer',
      'Chicago, IL (onsite)',
      'Referral',
      `**Moving forward** ${day(-1)}: recruiter wants a call`,
    ],
  ];
  const apps = path.join(dir, 'applications'),
    rows = [];
  const add = (date, company, role, place, via, status, more = {}) => {
    const num = rows.length + 1,
      folder = `${date}_demo_${num}`,
      pay = pick(['$130,000 - $165,000', '$140,000 - $170,000', '$120,000 - $150,000']);
    rows.push(
      `| ${num} | ${date} | ${company} | ${role} | ${place} | ${via} | ${status} | [link](${folder}/application.md) |`,
    );
    const files = {
      'application.md': ANSWERS(company, role, date),
      'jd.txt': JD(role, company, more.pay ?? pay),
      'prep.md': more.prep,
    };
    fs.mkdirSync(path.join(apps, folder), { recursive: true });
    for (const [name, text] of Object.entries(files))
      if (text) fs.writeFileSync(path.join(apps, folder, name), text);
    return num;
  };
  const at = {};
  for (let d = -34; d <= 0; d++) {
    const weekend = [0, 6].includes(new Date(`${day(d)}T12:00`).getDay());
    for (const [off, company, ...rest] of story)
      if (off === d)
        at[company] = add(
          day(d),
          company,
          ...rest,
          company === 'Quill Clinics' ? { prep: PREP, pay: '$140,000 - $170,000' } : {},
        );
    for (let k = Math.floor(weekend ? rnd() * 4 : 3 + rnd() * 12); k > 0; k--) {
      const r = rnd(),
        wait = Math.min(-d, 2 + Math.floor(rnd() * 12));
      add(
        day(d),
        `${pick(A)} ${pick(B)}`,
        pick(roles),
        pick(places),
        pick(sources),
        r < 0.27 && d < -3
          ? `Rejected ${day(d + wait)}`
          : r > 0.965 && d < -4
            ? `**Moving forward** ${day(d + wait)}: recruiter call`
            : 'Submitted',
      );
    }
  }
  const table =
    '| # | Date | Company | Role | Location | Via | Status | Folder |\n|---|---|---|---|---|---|---|---|';
  fs.writeFileSync(
    path.join(apps, 'tracker.md'),
    `# Job Application Tracker\n\n${table}\n${rows.join('\n')}\n\n## Notes\n`,
  );
  fs.writeFileSync(
    path.join(dir, 'huntboard.json'),
    JSON.stringify(
      {
        title: 'Demo job search',
        homeLabel: 'Chicago area',
        homePlaces: ['Chicago'],
        companyCap: 6,
        weeklyGoal: 40,
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(
    path.join(dir, 'PROFILE.md'),
    `# About me

- Name: Sam Okafor
- Email for applications: sam@example.com
- Phone: 312-555-0142
- City and state: Chicago, IL
- LinkedIn / portfolio: https://example.com/sam
- Work authorization, and whether I need sponsorship: Authorized to work in the US. No sponsorship needed.
- Jobs I want: Full stack or backend engineer, 3 to 6 years, a team that talks to its customers
- Lowest pay I accept: $130,000
- Where I want to work (city, hybrid, remote, relocation): Chicago hybrid first, then remote. Denver or New York for a great team.
- Companies or fields to skip: Gambling
- Notice period: Two weeks
- Resume file: resume.pdf

## Work history (titles, dates, what I did)
Full Stack Engineer, Birchline Software, 2022 to now
- Led the new checkout, used by 40,000 shops
- Cut report loading from 9 seconds to 1

## Education
BS Computer Science, 2022
`,
  );
  return (store) => {
    store.run('delete from events');
    const say = (kind, text, num, hours) =>
      store.run(
        'insert into events(at,kind,num,text,actor) values(?,?,?,?,?)',
        Date.now() - hours * 36e5,
        kind,
        num,
        text,
        'you',
      );
    const meet = (company, on_date, at_time, kind, who, more = {}) =>
      store.putInterview({ num: at[company], on_date, at_time, kind, who, ...more }, 'demo');
    meet('Quill Clinics', day(1), '14:00', 'Technical interview', 'Priya Nair', {
      minutes: 60,
      place: 'https://meet.example.com/quill',
      note: 'She runs the booking team. Bring the outage story.',
    });
    meet('Lantern Maps', day(4), '10:30', 'Hiring manager', 'Tom Becker', {
      place: 'https://meet.example.com/lantern',
    });
    meet('Cedar Transit', day(-1), '11:00', 'Phone screen', 'Dana Whitfield', { minutes: 30 });
    meet('Harbor Health', day(-8), '13:00', 'Final round', 'the whole team', { minutes: 180 });
    store.putTask(
      {
        key: 'd1',
        title: 'Finish the Tidewater Bank coding test',
        detail: '90 minutes, any language.',
        due: day(2),
        num: at['Tidewater Bank'],
      },
      'demo',
    );
    store.putTask(
      {
        key: 'd2',
        title: 'Call Marigold Robotics back',
        detail: 'They are free Tuesday or Thursday afternoon.',
        due: day(0),
        num: at['Marigold Robotics'],
      },
      'demo',
    );
    store.putTask(
      {
        key: 'd3',
        title: 'Ask Harbor Health about health insurance and start date',
        detail: 'Before you answer the offer.',
      },
      'demo',
    );
    store.putOutreach(
      {
        key: 'o1',
        person: 'Alex Rivera, recruiter',
        org: 'Harbor Health',
        role: 'Full Stack Engineer',
        channel: 'LinkedIn',
        status: 'replied',
        on_date: day(-28),
        num: at['Harbor Health'],
        message:
          'Hi Alex, I just applied for the Full Stack role. I spent three years on checkout systems and would love to hear what your team is working on.',
        reply: 'Good timing. Can you talk this week?',
      },
      'demo',
    );
    store.putOutreach(
      {
        key: 'o3',
        person: 'Morgan Lee, engineer',
        org: 'Orbit Labs',
        channel: 'LinkedIn',
        status: 'sent',
        on_date: day(-9),
        message: 'Hi Morgan, I liked your talk on search. Is your team hiring this spring?',
      },
      'demo',
    );
    store.putOutreach(
      {
        key: 'o4',
        person: 'Jules Martin, former teammate',
        org: 'Marigold Robotics',
        channel: 'Email',
        status: 'replied',
        on_date: day(-10),
        num: at['Marigold Robotics'],
        message: 'Hey Jules, are you still at Marigold? I saw a product engineer job there.',
        reply: 'Yes! I passed your resume to the team.',
      },
      'demo',
    );
    store.putOutreach(
      {
        key: 'o2',
        person: 'Hiring team',
        org: 'Fable Studio',
        role: 'Frontend Engineer',
        channel: 'Email',
        status: 'scheduled',
        on_date: day(2),
        message: 'Hi, I saw your post.',
      },
      'demo',
    );
    store.putLead(
      {
        url: 'https://jobs.example.com/bluebird/backend',
        company: 'Bluebird Tickets',
        role: 'Backend Engineer',
        location: 'Chicago, IL (hybrid)',
        pay: '$140,000 - $170,000',
        note: 'Small team, close to home, and the pay fits.',
      },
      'Claude',
    );
    store.putLead(
      {
        url: 'https://jobs.example.com/northwind/full-stack',
        company: 'Northwind Grocers',
        role: 'Full Stack Engineer',
        location: 'Remote (US)',
        pay: '$130,000 - $150,000',
        note: 'React and Node.js.',
      },
      'you',
    );
    store.setNote(
      at['Quill Clinics'],
      'Recruiter was Jo. She said the team wants someone who has been on call before.',
    );
    store.run('delete from events');
    say('status', 'Cedar Transit: phone screen done', at['Cedar Transit'], 27);
    say('status', 'Harbor Health: offer', at['Harbor Health'], 20);
    say('interview', 'Interview with Quill Clinics booked', at['Quill Clinics'], 5);
    // The offer came after an interview, so the funnel should count both.
    store.run("insert or ignore into reached values(?,'interview',?)", at['Harbor Health'], day(-8));
    store.sync();
  };
}

// Writes the demo as plain files that any static web host can serve. Uses invented data only.
export async function exportDemo(out, app) {
  const { Store } = await import('./store.js');
  const os = await import('node:os');
  if (fs.existsSync(out) && fs.readdirSync(out).length)
    throw new Error(`${out} is not empty. Choose a new folder.`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huntboard-demo-'));
  const fill = makeDemo(dir);
  const store = new Store(dir);
  fill(store);
  fs.cpSync(path.join(app, 'public'), out, { recursive: true });
  const page = path.join(out, 'index.html');
  fs.writeFileSync(
    page,
    fs
      .readFileSync(page, 'utf8')
      .replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta name="board" content="static">'),
  );
  fs.mkdirSync(path.join(out, 'data/application'), { recursive: true });
  const put = (n, x) => fs.writeFileSync(path.join(out, 'data', `${n}.json`), JSON.stringify(x));
  const state = {
    ...store.state(),
    demo: true,
    workspace: '/path/to/my-job-search',
    appDir: '/path/to/huntboard',
  };
  put('state', state);
  put('profile', store.profile());
  for (const a of state.applications) put(`application/${a.num}`, store.application(a.num));
  return state.applications.length;
}
