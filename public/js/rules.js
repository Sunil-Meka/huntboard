// Rules shared by the app and the public demo: what counts as the same company or job, and how a spreadsheet is read.
export const STAGES = [
  'submitted',
  'assessment',
  'moving',
  'interview',
  'offer',
  'rejected',
  'closed',
  'duplicate',
];
export const OPEN = new Set(['submitted', 'assessment', 'moving', 'interview', 'offer']);
export const PROGRESS = new Set(['assessment', 'moving', 'interview', 'offer']);

export const today = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Builds a date only if it exists: no February 31, and no year 26 from a half-typed field.
function calendarDate(y, m, d) {
  if (y < 2000 || y > 2100) return null;
  const x = new Date(y, m - 1, d, 12);
  return x.getMonth() === m - 1 && x.getDate() === d ? today(x) : null;
}
export function realDate(iso) {
  const m = String(iso ?? '').match(/^(\d{4})-(\d\d)-(\d\d)$/);
  return !!m && calendarDate(+m[1], +m[2], +m[3]) === iso;
}

// Letters and digits of any language, so ソニー and トヨタ stay two companies.
export const companyKey = (name) =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/\b(inc|llc|corp|ltd)\b\.?/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

// Job numbers and work styles in parentheses do not make a different job. "(Payments)" does, and so does the # in C#.
export const roleKey = (role) =>
  role
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\((?=[^)]*\d)[^)]*\)|\((?:remote|hybrid|on-?site)[^)]*\)/g, '')
    .replace(/[^\p{L}\p{M}\p{N}+#]+/gu, ' ')
    .trim();

export const levelOf = (role) =>
  /\b(senior|sr|staff|principal|lead|manager|architect)\b/i.test(role) ? 'Senior' : 'Mid-level';

export function placeOf(location, homePlaces = []) {
  const l = location.toLowerCase();
  if (homePlaces.some((p) => l.includes(p.toLowerCase()))) return 'home';
  return /remote/.test(l) ? 'remote' : 'relocate';
}

// Words people use in their own spreadsheets, first match wins. Bad news comes first: "not moving forward" is no progress.
const STATUS_WORDS = [
  ['closed', /not interested|(offer|i) (was )?(declined|turned down)|declined (the |their )?offer/],
  [null, /wish|saved|bookmark|to apply|not (yet )?applied|interested|draft/],
  [
    'rejected',
    /reject|declin|turned down|unsuccessful|^no$|\bno offer|\bfail|no longer (in|being|under|consider)|(\b(not|never|didnt|wasnt)|n['’]t) (be )?(selected|moving|mov|proceed|progress|pass|advanc|hired|accepted|successful|chosen|a (fit|match)|get)/,
  ],
  ['closed', /withdr|closed|cancel|ghost|expired|on hold|filled/],
  ['submitted', /(resume|cv|application) (screen|review)/],
  ['offer', /offer|accepted|hired/],
  ['interview', /interview|on-?site|phone|\bscreen\b|final round|panel/],
  ['assessment', /assess|\btest\b|challenge|\boa\b|take.?home/],
  ['moving', /moving|advanc|next (step|round|stage)/],
];
// Returns a stage, or null for jobs that were only saved and not applied to.
export function importStage(text) {
  const t = String(text ?? '')
    .trim()
    .toLowerCase();
  const hit = STATUS_WORDS.find(([, re]) => re.test(t));
  return hit ? hit[0] : 'submitted';
}

const SHORT_DATE = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/;
// 25/12/2026 can only be day first, and one such row settles it for the whole column.
export function dayComesFirst(texts) {
  const parts = texts
    .map((t) =>
      String(t ?? '')
        .trim()
        .match(SHORT_DATE),
    )
    .filter(Boolean);
  return parts.some((m) => +m[1] > 12) && !parts.some((m) => +m[2] > 12);
}
export function importDate(text, dayFirst = false) {
  const t = String(text ?? '').trim();
  const iso = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) return calendarDate(+iso[1], +iso[2], +iso[3]);
  const m = t.match(SHORT_DATE);
  if (m) {
    const [a, b] = [+m[1], +m[2]],
      y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return a > 12 || (dayFirst && b <= 12) ? calendarDate(y, b, a) : calendarDate(y, a, b);
  }
  const d = /\d{4}/.test(t) ? new Date(t) : NaN;
  return isNaN(d) ? null : calendarDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

// The three looks a status can have: gold, blue and gray.
export const GO = ['assessment', 'moving', 'interview', 'offer'];
export const SHUT = ['rejected', 'closed', 'duplicate'];
export const look = (s) => (GO.includes(s) ? 'go' : SHUT.includes(s) ? 'shut' : 'open');
