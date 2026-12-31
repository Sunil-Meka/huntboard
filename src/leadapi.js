// The online inbox: one private address that another assistant can read from and send jobs to.
// Works as an MCP server (for ChatGPT and others) and as a plain webhook. "inbox" stores what arrives until the board collects it.
import { cleanLead, problem } from './leadcore.js';

const MAX = 25;
const s = (description) => ({ type: 'string', description });
const job = {
  type: 'object',
  additionalProperties: false,
  required: ['url', 'company', 'role'],
  properties: {
    url: s("Link to the job on the company's own site or its application system, starting with https://"),
    company: s('Company name'),
    role: s('Exact job title'),
    location: s('Place, and onsite, hybrid or remote'),
    pay: s('Pay range as posted'),
    posted: s('Date posted, YYYY-MM-DD'),
    note: s('One short sentence on why it fits'),
  },
};
const read = { readOnlyHint: true, openWorldHint: false },
  jobs = {
    type: 'object',
    additionalProperties: false,
    required: ['jobs'],
    properties: { jobs: { type: 'array', maxItems: MAX, items: job } },
  };

function add(share, list, inbox) {
  if (!Array.isArray(list) || !list.length || list.length > MAX)
    throw new Error(`Send a list of 1 to ${MAX} jobs.`);
  const added = [],
    refused = [];
  for (const x of list)
    try {
      const l = cleanLead(x),
        why = problem(share, l) ?? (added.some((a) => a.url === l.url) ? 'Listed twice.' : null);
      if (why) refused.push({ company: l.company, role: l.role, why });
      else added.push(l);
    } catch (e) {
      refused.push({ url: String(x?.url ?? '').slice(0, 200), why: e.message });
    }
  return (added.length ? inbox.put(added) : Promise.resolve()).then(() => ({
    added: added.map(({ company, role }) => ({ company, role })),
    refused,
  }));
}
const brief = (share) => ({
  what_to_look_for: share.brief || 'No brief was written yet.',
  applications_sent: share.apps.length,
  list_updated: new Date(share.made).toISOString(),
  leads_waiting: share.leads.filter((l) => l.state === 'new').length,
  how: `Find open jobs, call check_jobs, then call add_leads with the ones that are new. At most ${MAX} at a time. Quality over quantity. Only send links you opened and saw were open.`,
});

const TOOLS = [
  {
    name: 'get_search_brief',
    title: 'What to look for',
    description:
      'Call this first. The kind of job to look for, the rules for skipping a job, and how to send jobs.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: read,
    run: brief,
  },
  {
    name: 'list_applications',
    title: 'Jobs already applied to',
    description: 'Jobs already applied to, newest first, one per line. Give a company to narrow it.',
    annotations: read,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { company: s('Only this company'), since: s('Only from this date on, YYYY-MM-DD') },
    },
    run: (share, a) => ({
      applications: share.apps
        .filter(
          (x) =>
            (!a.company || x.company.toLowerCase().includes(String(a.company).toLowerCase())) &&
            (!a.since || x.date >= a.since),
        )
        .map((x) => `${x.date} | ${x.company} | ${x.role} | ${x.location} | ${x.stage}`)
        .join('\n'),
    }),
  },
  {
    name: 'check_jobs',
    title: 'Check jobs for repeats',
    description:
      'Says for each job whether it is new, already applied to, already sent, or at a company that is at its limit. Changes nothing.',
    inputSchema: jobs,
    annotations: read,
    run: (share, a) => ({
      results: (a.jobs ?? []).slice(0, MAX).map((x) => {
        const why = problem(share, x);
        return { company: x.company, role: x.role, new: !why, ...(why && { why }) };
      }),
    }),
  },
  {
    name: 'add_leads',
    title: 'Send jobs to the board',
    description:
      "Adds jobs to the person's private Leads list. Their own assistant reviews them later and applies to the good ones. Repeats are refused.",
    inputSchema: jobs,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: (share, a, inbox) => add(share, a.jobs, inbox),
  },
];

async function rpc(msg, share, inbox) {
  const ok = (result) => ({ jsonrpc: '2.0', id: msg.id, result }),
    bad = (code, message) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string')
    return bad(-32600, 'Not a valid request');
  if (msg.id === undefined) return null;
  if (msg.method === 'initialize')
    return ok({
      protocolVersion: msg.params?.protocolVersion ?? '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'huntboard-leads', title: 'Huntboard leads', version: '0.1.0' },
      instructions:
        'Finds jobs for one person. Call get_search_brief first, then check_jobs, then add_leads.',
    });
  if (msg.method === 'ping') return ok({});
  if (msg.method === 'tools/list') return ok({ tools: TOOLS.map(({ run, ...t }) => t) });
  if (msg.method !== 'tools/call') return bad(-32601, `Unknown method ${msg.method}`);
  const t = TOOLS.find((x) => x.name === msg.params?.name);
  if (!t) return bad(-32602, 'Unknown tool');
  try {
    return ok({
      content: [
        { type: 'text', text: JSON.stringify(await t.run(share, msg.params.arguments ?? {}, inbox)) },
      ],
    });
  } catch (e) {
    return ok({ content: [{ type: 'text', text: e.message }], isError: true });
  }
}

// Returns { status, body }. "open" gives the shared list for a correct key, or null.
export async function answer({ method, key, body, query = {} }, { open, inbox }) {
  const share = /^[\w-]{40,60}$/.test(key ?? '') ? open(key) : null;
  if (!share) return { status: 404, body: { error: 'Not found.' } };
  if (method === 'GET') {
    if (query.inbox) return { status: 200, body: { batches: await inbox.list() } };
    if (query.view === 'jobs') {
      const b = brief(share);
      return {
        status: 200,
        body: `WHAT TO LOOK FOR\n${b.what_to_look_for}\n\nALREADY APPLIED (${b.applications_sent}, updated ${b.list_updated})\ndate | company | role | place | status\n${TOOLS[1].run(share, {}).applications}\n\nLEADS ALREADY SENT\n${share.leads.map((l) => `${l.company} | ${l.role} | ${l.state} | ${l.url}`).join('\n') || 'none'}\n`,
      };
    }
    // For assistants that can only open links. Opening the same one twice is harmless: the board drops repeats.
    if (query.url) {
      const r = await add(share, [query], inbox);
      return {
        status: 200,
        body: r.added.length
          ? `ADDED: ${r.added[0].company}, ${r.added[0].role}\n`
          : `NOT ADDED: ${r.refused[0].why}\n`,
      };
    }
    return { status: 405, body: { error: 'Use POST, or add ?view=jobs to read the list.' } };
  }
  if (method !== 'POST') return { status: 405, body: { error: 'Not allowed.' } };
  if (Array.isArray(body?.collected)) {
    await inbox.remove(body.collected.filter((n) => /^leads\/[\w-]+\.bin$/.test(n)).slice(0, 200));
    return { status: 200, body: {} };
  }
  if (body?.jsonrpc) {
    const r = await rpc(body, share, inbox);
    return r ? { status: 200, body: r } : { status: 202, body: null };
  }
  try {
    return { status: 200, body: await add(share, body?.jobs, inbox) };
  } catch (e) {
    return { status: 400, body: { error: e.message } };
  }
}
