// Works out what is worth doing next. Pure functions, shared by the page and the assistant tools.
const noon = (iso) => new Date(`${iso}T12:00`);
export const diffDays = (a, b) => Math.round((noon(a) - noon(b)) / 864e5);

export function weekStart(iso) {
  const d = noon(iso);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // weeks start on Monday
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

// How many applications went out this week, against the goal the person set.
export function weekProgress(state) {
  const from = weekStart(state.today);
  const sent = state.applications.filter(
    (a) => a.stage !== 'duplicate' && a.date >= from && a.date <= state.today,
  ).length;
  return { sent, goal: state.config.weeklyGoal || null, from };
}

// Returns moves, most urgent first. "key" is stable, so a move the person hid stays hidden.
export function nextMoves(state) {
  const { today } = state;
  const byNum = new Map(state.applications.map((a) => [a.num, a]));
  const interviews = state.interviews ?? [];
  const hidden = new Set(state.hiddenMoves ?? []);
  const moves = [];
  const add = (rank, kind, id, title, why, extra = {}) =>
    moves.push({ rank, kind, key: `${kind}:${id}`, title, why, ...extra });

  if (state.ready?.profile === false)
    add(4, 'setup', 'profile', 'Fill in your profile', 'The answers forms always ask for, in one place.', {
      href: '#/profile',
      link: 'Open your profile',
    });

  for (const a of state.applications) {
    if (a.stage === 'offer')
      add(0, 'offer', a.num, `Answer the offer from ${a.company}`, a.role, { num: a.num });
    if (a.stage === 'interview' && !interviews.some((i) => i.num === a.num)) {
      add(
        3,
        'date',
        a.num,
        `Add the date of your interview with ${a.company}`,
        'Then you get a reminder to prepare, and a calendar file.',
        { num: a.num },
      );
    }
  }

  for (const i of interviews) {
    const a = byNum.get(i.num);
    if (!a || ['rejected', 'closed', 'duplicate'].includes(a.stage)) continue;
    const away = diffDays(i.on_date, today);
    const kind = (i.kind || 'interview').toLowerCase();
    if (away >= 0 && away <= 3) {
      const why = [a.role, i.who && `with ${i.who}`].filter(Boolean).join(', ');
      add(away <= 1 ? 0.5 : 1, 'prepare', i.id, `Prepare for your ${kind} at ${a.company}`, why, {
        num: a.num,
        date: i.on_date,
        time: i.at_time,
      });
    } else if (away < 0 && away >= -2) {
      add(
        2,
        'thanks',
        i.id,
        `Send ${i.who || a.company} a thank-you note`,
        `Your ${kind} was ${away === -1 ? 'yesterday' : `${-away} days ago`}.`,
        { num: a.num },
      );
    } else if (
      away <= -7 &&
      a.stage === 'interview' &&
      !interviews.some((j) => j.num === i.num && j.on_date > i.on_date)
    ) {
      add(
        3,
        'update',
        i.id,
        `Ask ${a.company} for an update`,
        `It has been ${-away} days since your ${kind}.`,
        { num: a.num },
      );
    }
  }

  for (const t of state.tasks) {
    if (t.state !== 'open') continue;
    const away = t.due ? diffDays(t.due, today) : null;
    const rank = away === null ? 5 : away < 0 ? 1 : away <= 2 ? 1.5 : away <= 7 ? 3 : 5;
    add(rank, 'task', t.id, t.title, t.detail, { num: t.num, date: t.due, url: t.url, task: t.id });
  }

  for (const o of state.outreach) {
    if (o.status !== 'sent' || !o.on_date) continue;
    const age = diffDays(today, o.on_date);
    if (age >= 7 && age <= 21)
      add(
        4,
        'followup',
        o.id,
        `Follow up with ${o.person}`,
        `${o.org}. No answer for ${age} days. One short message is fair.`,
        { num: o.num },
      );
  }

  const leads = (state.leads ?? []).filter((l) => l.state === 'new').length;
  if (leads)
    add(
      4.5,
      'leads',
      'all',
      `Look at ${leads} saved ${leads === 1 ? 'job' : 'jobs'}`,
      'Apply to the good ones and skip the rest.',
      { href: '#/leads', link: 'Open saved jobs' },
    );

  const week = weekProgress(state);
  if (week.goal && week.sent < week.goal) {
    add(
      6,
      'goal',
      week.from,
      `Send ${week.goal - week.sent} more to reach this week's goal`,
      `${week.sent} of ${week.goal} sent since Monday.`,
    );
  }
  return moves
    .filter((m) => !hidden.has(m.key))
    .sort((a, b) => a.rank - b.rank || (a.date ?? '9').localeCompare(b.date ?? '9'));
}
