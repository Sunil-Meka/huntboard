// Reads a spreadsheet saved as CSV and guesses which column is which.
export function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const first = src.split(/\r?\n/, 1)[0];
  const sep = [',', ';', '\t'].map((c) => [first.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = [];
  let row = [],
    cell = '',
    quoted = false;
  const endCell = () => {
    row.push(cell.trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (c === sep) endCell();
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) endRow();
  return { headers: rows[0] ?? [], rows: rows.slice(1) };
}

export const FIELDS = [
  ['company', 'Company', /compan|employer|organi[sz]ation/i],
  ['role', 'Job title', /title|role|position|^job$/i],
  ['date', 'Date applied', /appl.*(date|on)|date.*appl|^date|^applied$|submitted/i],
  ['status', 'Status', /status|stage|outcome|result/i],
  ['location', 'Place', /location|place|city|office/i],
  ['via', 'Sent through', /source|via|site|platform|through|where/i],
  ['url', 'Link', /url|link|posting/i],
  ['note', 'Notes', /note|comment|remark/i],
];

// Each column is used once, so "Job title" is not also taken as "Job link".
export function guessColumns(headers) {
  const used = new Set(),
    map = {};
  // An exact name wins over a longer one that only contains the word.
  const exact = (key, label) =>
    headers.findIndex((t, i) => !used.has(i) && [key, label.toLowerCase()].includes(t.trim().toLowerCase()));
  for (const [key, label, re] of FIELDS) {
    const named = exact(key, label),
      at = named >= 0 ? named : headers.findIndex((t, i) => !used.has(i) && re.test(t));
    map[key] = at;
    if (at >= 0) used.add(at);
  }
  return map;
}
export const pickRows = (rows, map) =>
  rows.map((r) =>
    Object.fromEntries(
      Object.entries(map)
        .filter(([, i]) => i >= 0)
        .map(([k, i]) => [k, r[i] ?? '']),
    ),
  );
