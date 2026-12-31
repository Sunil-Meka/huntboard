import { app, api, h, head, clock, copyButton, change, field, icon, select, toast } from '../ui.js';
import { setNav } from './profile.js';

const TRY = [
  'Look at my board and tell me what to do next.',
  'Prepare me for my next interview and save it on the board.',
  'Read this job posting, tell me honestly if I fit, and save it if I do.',
  'Check my email for replies and update each application.',
];
const WHO = [
  ['anthropic', 'Claude', 'https://platform.claude.com/settings/keys'],
  ['openai', 'OpenAI', 'https://platform.openai.com/api-keys'],
  ['local', 'Other or local', null],
];
let pick = null,
  models = null;

function keyForm() {
  const ai = app.S.ai ?? { found: [] },
    demo = app.S.demo,
    now = pick ?? ai.provider ?? 'anthropic',
    mine = ai.provider === now,
    [, title, where] = WHO.find(([k]) => k === now);
  const error = h('p', { class: 'bad', role: 'alert', hidden: true }),
    button = h('button', { class: 'btn main', disabled: !!demo }, mine ? 'Save' : 'Connect');
  const connect = async (more) => {
    button.disabled = true;
    error.hidden = true;
    try {
      const r = await api('/api/ai/connect', { provider: now, ...more });
      ({ models } = r);
      pick = null;
      toast(`Connected to ${r.name}, using ${r.model}`);
      for (const i of form.elements) if ('defaultValue' in i) i.defaultValue = i.value;
      await app.load(true);
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
      button.disabled = false;
    }
  };
  const list = mine && models ? models : mine ? [{ id: ai.model, name: ai.model }] : null;
  const model =
    list &&
    select(
      list.map((m) => [m.id, m.name]),
      ai.model,
      { name: 'model' },
    );
  if (model && !models)
    api('/api/ai/models', {})
      .then((r) => {
        models = r;
        model.replaceChildren(
          ...r.map((m) => h('option', { value: m.id, selected: m.id === ai.model }, m.name)),
        );
      })
      .catch(() => {});
  const form = h(
    'form',
    {
      class: 'form',
      onsubmit: (e) => {
        e.preventDefault();
        connect(Object.fromEntries(new FormData(e.target)));
      },
    },
    h(
      'div',
      { class: 'switch', role: 'group', 'aria-label': 'Service', style: 'justify-self:start' },
      WHO.map(([k, t]) =>
        h(
          'button',
          {
            type: 'button',
            'aria-pressed': String(k === now),
            onclick: () => {
              pick = k;
              for (const i of form.elements) if ('defaultValue' in i) i.defaultValue = i.value;
              app.render();
            },
          },
          t,
        ),
      ),
    ),
    now === 'local' &&
      field(
        'Address',
        h('input', {
          type: 'url',
          name: 'base',
          required: true,
          value: (mine && ai.base) || 'http://localhost:11434/v1',
        }),
        'Any service that speaks the OpenAI format: Ollama or LM Studio on this computer, or a service like OpenRouter.',
      ),
    field(
      now === 'local' ? 'Key, if it needs one' : `${title} key`,
      h('input', {
        type: 'password',
        name: 'key',
        autocomplete: 'off',
        spellcheck: false,
        disabled: !!demo,
        placeholder:
          mine && ai.end
            ? `Saved, ends in ${ai.end}`
            : mine && ai.fromEnv
              ? 'Taken from your environment'
              : 'Paste it here',
      }),
    ),
    model && field('Model', model),
    where &&
      !mine &&
      h(
        'p',
        { class: 'small soft' },
        'No key yet? ',
        h('a', { href: where, target: '_blank', rel: 'noreferrer' }, `Make one at ${title}`),
        '. The service charges you for what you use.',
      ),
    ai.found.includes(now) &&
      !mine &&
      h(
        'p',
        null,
        h(
          'button',
          { class: 'btn', type: 'button', onclick: () => connect({ fromEnv: true }) },
          'Use the key already on this computer',
        ),
      ),
    error,
    h(
      'div',
      { class: 'form-end' },
      mine &&
        h(
          'button',
          {
            class: 'link bad',
            type: 'button',
            onclick: async () => {
              models = null;
              await change('/api/ai/off', {}, 'Key removed from this computer');
            },
          },
          'Remove the key',
        ),
      button,
    ),
  );
  return form;
}

export function setup() {
  const S = app.S,
    bin = `${S.appDir}/bin/huntboard.js`,
    seen = Object.entries(S.assistants),
    command = (t) => h('div', { class: 'command' }, h('pre', null, t), copyButton('Copy', t));
  const way = (name, title, text, ...kids) =>
    h(
      'section',
      { class: 'panel', style: 'margin:0' },
      h('div', { class: 'way-h' }, icon(name), h('div', null, h('h2', null, title), h('p', null, text))),
      kids,
    );
  return [
    head('Settings', 'AI is optional. The board works fully without it.'),
    setNav('setup'),
    h(
      'div',
      { class: 'ways' },
      way(
        'key',
        'Use an API key',
        S.demo
          ? 'Chat with your board right here. The demo cannot connect, but your own board can.'
          : 'Chat with your board right here. The key is saved only in your job search folder, and never shown again.',
        keyForm(),
      ),
      way(
        'terminal',
        'Use Claude Code or Codex',
        'Best if you already pay for one of them. It can also look for jobs and fill in forms in your browser.',
        seen.length
          ? h(
              'p',
              null,
              seen.map(([k, v]) =>
                h(
                  'span',
                  { class: 'stage go', style: 'margin-right:18px' },
                  h('i', { class: 'win go' }),
                  `${k}, last used ${clock(v)}`,
                ),
              ),
            )
          : null,
        h(
          'p',
          null,
          h(
            'button',
            {
              class: 'btn',
              disabled: !!S.demo,
              onclick: () =>
                change(
                  '/api/connect',
                  {},
                  'Ready. Start Claude Code in your job search folder and approve huntboard.',
                ),
            },
            'Connect Claude Code',
          ),
        ),
        h(
          'details',
          null,
          h('summary', null, 'Codex, or any other app that supports MCP'),
          h(
            'p',
            { class: 'soft small', style: 'margin-top:10px' },
            'These commands are made for this computer. Someone else who installs Huntboard sees their own folders here.',
          ),
          h('h3', { style: 'margin-top:14px' }, 'Codex'),
          command(`codex mcp add huntboard -- node "${bin}" mcp --workspace "${S.workspace}"`),
          h('h3', { style: 'margin-top:14px' }, 'Any other app'),
          command(`node "${bin}" mcp --workspace "${S.workspace}"`),
        ),
        h(
          'details',
          null,
          h('summary', null, 'Things to ask it'),
          h(
            'ul',
            { class: 'list' },
            TRY.map((t) =>
              h('li', null, h('span', { class: 'grow' }, t), copyButton('Copy', t, 'btn small-btn')),
            ),
          ),
        ),
      ),
      way(
        'lock',
        'Where your data is',
        'Everything stays in your job search folder on this computer. The board has no account and sends nothing on its own. When you use AI, what it reads goes to the company that runs it.',
      ),
    ),
  ];
}
