// Reads and edits PROFILE.md, the only source of facts an assistant may use. Lines it does not know stay untouched.
const FIELD = /^- ([^:\n]+):[ \t]*(.*)$/;

export function parseProfile(md) {
  const fields = [],
    sections = [];
  let cur = null;
  for (const line of md.split('\n')) {
    const title = line.match(/^## (.+)/)?.[1];
    if (title) {
      cur = { title: title.trim(), text: '' };
      sections.push(cur);
      continue;
    }
    if (cur) {
      cur.text += `${line}\n`;
      continue;
    }
    const m = line.match(FIELD);
    if (m) fields.push({ label: m[1].trim(), value: m[2].trim() });
  }
  for (const s of sections) s.text = s.text.trim();
  return { fields, sections };
}

export function editProfile(md, { fields = {}, sections = {} }) {
  const out = [];
  let skipping = false,
    inSection = false;
  for (const line of md.split('\n')) {
    const title = line.match(/^## (.+)/)?.[1]?.trim();
    if (title) {
      inSection = true;
      skipping = Object.hasOwn(sections, title);
      out.push(line);
      // A heading typed inside a section must not split it in two.
      if (skipping) out.push('', String(sections[title]).trim().replace(/^## /gm, '### '), '');
      continue;
    }
    if (skipping) continue;
    const m = !inSection && line.match(FIELD);
    if (m && Object.hasOwn(fields, m[1].trim()))
      out.push(`- ${m[1].trim()}: ${String(fields[m[1].trim()]).replace(/\s+/g, ' ').trim()}`.trimEnd());
    else out.push(line);
  }
  return out.join('\n').trimEnd() + '\n';
}

// Enough to start: who the person is, whether they may work here, and what they are looking for.
export function profileReady(md) {
  const { fields } = parseProfile(md);
  const has = (re) => fields.some((f) => re.test(f.label) && f.value);
  return has(/^name/i) && has(/email/i) && has(/jobs i want/i);
}
