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
The board on your computer has no password, so never put it on the public internet. Two safe ways:

- **An encrypted copy on a static web host.** `huntboard online build` writes a read-only copy to `.huntboard/online`, encrypted with a random password saved in `.huntboard/online.json`. The host sees only scrambled data. For automatic updates with Vercel, link that folder to a project, then add `vercel` (path to its command), `node` (path to Node) and `url` to `online.json`.
- **A private network** such as Tailscale: run `tailscale serve --bg 4680` and add `"privateHost": "<machine>.<tailnet>.ts.net"` to `huntboard.json`.

## Let ChatGPT find jobs for you
Another assistant can search on its own schedule and send jobs to your **Leads** page. Your next run reviews them first.

1. Set up the online copy (above), then run `vercel blob create-store <name> --access private --yes` in `.huntboard/online`, `huntboard leads setup`, and `huntboard online publish`.
2. Write `leadBrief` in `huntboard.json`: what to look for and what to skip.
3. Open **Leads** and follow the steps for ChatGPT. The private link is an MCP server and also a webhook: `POST {"jobs":[{"url","company","role"}]}`, or open the link with `?url=…&company=…&role=…` to add one job.

The link shows company, role, place, date and status of each application, and nothing else. The list is encrypted until someone opens that link, so treat it like a password. `huntboard leads new-link` followed by a publish replaces it. If you connected Telegram, job links you send to your bot become leads too.

## Where things are
- `applications/tracker.md`: the record of every application. Readable without the app.
- `applications/<date>_<company>_<role>/`: answers, job description and resume for each one.
- `.huntboard/`: database, daily tracker backups, run logs. Do not share it.
- `huntboard.json`: title, home area, company limits, run prompts.

Run the tests with `npm test`. The code is under the MIT license. The Archivo font has its own license in `public/fonts`.
