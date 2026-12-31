// Makes a calendar file for an interview. Opens in Apple Calendar, Google Calendar and Outlook.
const esc = (s) =>
  String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/([,;])/g, '\\$1');

// Calendar files allow 75 bytes per line; longer lines continue after a space.
function fold(line) {
  const out = [];
  let cur = '',
    size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > 73) {
      out.push(cur);
      cur = ' ';
      size = 1;
    }
    cur += ch;
    size += n;
  }
  return [...out, cur].join('\r\n');
}

export function interviewIcs(i, app, now = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  const local = (d) =>
    `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}T${two(d.getHours())}${two(d.getMinutes())}00`;
  const flat = i.on_date.replaceAll('-', '');
  const start = new Date(`${i.on_date}T${i.at_time || '00:00'}`);
  const when = i.at_time
    ? [`DTSTART:${local(start)}`, `DTEND:${local(new Date(+start + (i.minutes || 45) * 60e3))}`]
    : [`DTSTART;VALUE=DATE:${flat}`];
  const about = [`Role: ${app.role}`, i.who && `With: ${i.who}`, i.place && `Where: ${i.place}`, i.note]
    .filter(Boolean)
    .join('\n');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Huntboard//EN',
    'BEGIN:VEVENT',
    `UID:huntboard-interview-${i.id}@local`,
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`,
    ...when,
    `SUMMARY:${esc(`${i.kind || 'Interview'}: ${app.company}`)}`,
    i.place ? `LOCATION:${esc(i.place)}` : null,
    `DESCRIPTION:${esc(about)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Interview soon',
    'TRIGGER:-PT1H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .filter((l) => l != null)
    .map(fold)
    .join('\r\n');
}
