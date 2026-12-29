# Huntboard

A job-search board that you and your AI assistant share. The assistant finds jobs, fills in forms and records what it did. You open one page and see where everything stands.

It runs on your computer. There is no account, and the app itself sends nothing anywhere. Your assistant does send what it reads to its own provider.

![The board with invented data](docs/board.png)

**[Open the live demo](https://sunil-meka.github.io/huntboard/)** (read-only, every company is invented).

## Try it with invented data
Needs Node 22.13 or newer. There is nothing to install.

    node bin/huntboard.js demo

Then open http://localhost:4680.

## Set up your own
    mkdir my-job-search && cd my-job-search
    node /path/to/huntboard/bin/huntboard.js init
    node /path/to/huntboard/bin/huntboard.js start

`init` creates your profile, the instructions and an empty tracker. Fill in `PROFILE.md` first: the assistant may only use facts written there.

## Connect an assistant
| Assistant | How | Tested |
|---|---|---|
| Claude Code | `huntboard connect`, then approve the server | Yes |
| Codex | `codex mcp add huntboard -- node .../bin/huntboard.js mcp --workspace <folder>` | Not yet |
| Any app that supports MCP | Same command as Codex | Not yet |
| API key only | Not built | |

All of them get the same tools, and the rules live in the app: no repeated applications, a limit per company, one assistant per job. Filling in forms also needs a browser tool, such as Claude in Chrome or Playwright MCP.

## Scheduled runs
On the Schedule page you choose times, days, a target for each run and a daily limit. The schedule is off until you turn it on. A run starts your own assistant on your computer and sends real applications. The board must be running; on macOS `huntboard service install` keeps it running.

"Let it work without asking" gives the assistant full access to your computer during a run. Job pages are written by strangers, so read `INSTRUCTIONS.md` and try a small run while you watch before you use it.

Check the terms of the job sites you use. Some do not allow automated activity and may limit your account.

## Open it on your phone
The board has no password, so never put it on the public internet. Use a private network instead: with Tailscale on both devices, run `tailscale serve --bg 4680`, then add `"privateHost": "<your-machine>.<your-tailnet>.ts.net"` to `huntboard.json` and restart the board. Any device on your private network can open and change it.

## Where things are
- `applications/tracker.md`: the record of every application. Readable without the app.
- `applications/<date>_<company>_<role>/`: answers, job description and resume for each one.
- `.huntboard/`: database, daily tracker backups, run logs. Do not share it.
- `huntboard.json`: title, home area, company limits, run prompts.

Run the tests with `npm test`. The code is under the MIT license. The Archivo font has its own license in `public/fonts`.
