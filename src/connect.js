// Tells Claude Code about this board, in the settings file it reads from the job search folder.
import fs from 'node:fs';
import path from 'node:path';

export function connectClaude(ws, app) {
  const file = path.join(ws, '.mcp.json'),
    bin = path.join(app, 'bin/huntboard.js');
  const cur = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  cur.mcpServers = {
    ...cur.mcpServers,
    huntboard: { command: 'node', args: [bin, 'mcp', '--workspace', ws] },
  };
  fs.writeFileSync(file, `${JSON.stringify(cur, null, 2)}\n`);
  return `codex mcp add huntboard -- node "${bin}" mcp --workspace "${ws}"`;
}
