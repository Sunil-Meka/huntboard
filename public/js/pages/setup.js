import { app, h, head, empty, clock, copyButton } from '../ui.js';

const TRY = [
  'Look at my board and tell me what to do next.',
  'Prepare me for my next interview and save it on the board.',
  'Read this job posting, tell me honestly if I fit, and save it if I do.',
  'Check my email for replies and update each application.',
];
export function setup() {
  const S = app.S,
    bin = `${S.appDir}/bin/huntboard.js`,
    seen = Object.entries(S.assistants),
    command = (t) => h('div', { class: 'command' }, h('pre', null, t), copyButton('Copy', t));
  return [
    head(
      'Connect an assistant',
      'It works on the same board as you, through a fixed set of tools. You can switch assistants without losing anything.',
    ),
    seen.length
      ? h(
          'section',
          null,
          h('h2', null, 'Connected'),
          h(
            'ul',
            { class: 'list' },
            seen.map(([k, v]) =>
              h(
                'li',
                { class: 'lit' },
                h('span', { class: 'strong' }, k),
                h('span', { class: 'soft' }, `Last used ${clock(v)}`),
              ),
            ),
          ),
        )
      : empty(
          'No assistant has used the board yet',
          'Run one of the commands below in a terminal, then ask it something.',
        ),
    h(
      'section',
      null,
      h('h2', null, 'Claude Code'),
      h('p', null, 'Run this once, then approve the huntboard server when Claude Code asks.'),
      command(`cd "${S.workspace}" && node "${bin}" connect && claude`),
    ),
    h(
      'section',
      null,
      h('h2', null, 'Codex'),
      h('p', null, 'Uses your ChatGPT plan or an OpenAI key.'),
      command(`codex mcp add huntboard -- node "${bin}" mcp --workspace "${S.workspace}"`),
    ),
    h(
      'section',
      null,
      h('h2', null, 'Any other app that supports MCP'),
      h(
        'p',
        null,
        'Add a server with this command. Small models often struggle with long forms, so check their work.',
      ),
      command(`node "${bin}" mcp --workspace "${S.workspace}"`),
    ),
    h(
      'section',
      null,
      h('h2', null, 'Things to ask it'),
      h(
        'ul',
        { class: 'list' },
        TRY.map((t) => h('li', null, h('span', { class: 'grow' }, t), copyButton('Copy', t))),
      ),
    ),
    h(
      'section',
      null,
      h('h2', null, 'Where your data is'),
      h(
        'p',
        { class: 'measure' },
        `Everything stays in ${S.workspace} on this computer. The board has no account and sends nothing on its own. An assistant does send what it reads to the company that runs it.`,
      ),
    ),
  ];
}
