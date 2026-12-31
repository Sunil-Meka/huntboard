# Huntboard

Know where every job application stands, what to do next, and exactly what you told the company that is calling you right now.

![A tour of Huntboard: the skyline, finding who is calling, and preparing for an interview](docs/tour.gif)

Each day is a building. Each application is a window. When a company wants to talk, its light goes on.

**[Open the live demo](https://sunil-meka.github.io/huntboard/)** and click anything. Every company in it is invented.

## Try it

You need [Node](https://nodejs.org) 22.13 or newer. This opens a board full of invented data:

    npx github:Sunil-Meka/huntboard demo

## Start your own

    npm install -g github:Sunil-Meka/huntboard
    huntboard init my-job-search
    cd my-job-search
    huntboard start

Your board opens in the browser. Add an application by hand, or bring the spreadsheet you already have.

## What it does for you

- **Tells you what to do next.** Prepare for tomorrow's call, send a thank-you note, follow up after a week, answer the offer.
- **Gets you ready when the phone rings.** Press `/`, type the company, and see the job, the pay you asked for, the start date you gave and the resume you sent.
- **Keeps interviews in order.** Dates, people, links, preparation notes, and a file for your calendar.
- **Stops mistakes.** It warns you before you apply twice to the same job, or too often at one company.
- **Shows what works.** How far your applications get, by place, level and site, and how that compares with writing to people.

| | |
|---|---|
| ![An application with everything that was sent](docs/application.png) | ![Applications as a board](docs/board.png) |
| ![Insights](docs/insights.png) | ![The board on a phone](docs/phone.png) |

## Your data stays yours

Everything is saved as plain files in your own folder. There is no account, no tracking and no server to trust. The app has no dependencies, and it sends nothing anywhere unless you set up one of the options below.

| File | What it holds |
|---|---|
| `applications/tracker.md` | Every application, in a table you can read without the app |
| `applications/<date>_<company>_<role>/` | Your answers, the job description, the resume and your preparation notes |
| `PROFILE.md` | The facts about you that forms always ask for |
| `huntboard.json` | Your settings |
| `.huntboard/` | The database, daily backups of the tracker and logs |

`huntboard init` adds a `.gitignore` to a new folder, so it is not published by accident. If you use a folder that already has one, it warns you.

## Work with an AI assistant

You do not need one. If you use one, it works on the same board as you: it can look for jobs, prepare you for an interview from your real experience, and record replies.

| Assistant | How to connect | Tested |
|---|---|---|
| Claude Code | `huntboard connect`, then start `claude` in the folder and approve the server | Yes |
| Codex | The command is on the Assistants page | Not yet |
| Other apps that support MCP | Same command | Not yet |

Good first questions:

- "Look at my board and tell me what to do next."
- "Prepare me for my next interview and save it on the board."
- "Read this job posting, tell me honestly if I fit, and save it if I do."

The app itself refuses repeated applications, more than your limit per company, and a job another assistant is working on. An assistant can get past the first two only by saying that you allowed it. Everything else, such as using only facts from `PROFILE.md`, is an instruction in `INSTRUCTIONS.md`: good assistants follow it, but check their work. Your assistant sends what it reads to its own provider.

## Optional extras

<details>
<summary>Scheduled runs</summary>

On the **Scheduled runs** page you choose times, days, a target for each run and a daily limit. Runs are off until you turn them on. A run starts your own assistant on your computer, and it can send real applications. The board must be open. On macOS, `huntboard service install` keeps it running. On Windows and Linux, leave the terminal open or use your own service manager.

"Let it work without asking" gives the assistant full access to your computer during a run. Job pages are written by strangers, so read `INSTRUCTIONS.md` and watch a small run before you use it.

Check the terms of the job sites you use. Some do not allow automated activity and may limit your account. A few good applications usually do more than many quick ones.
</details>

<details>
<summary>Open it on your phone</summary>

The board on your computer has no password, so never put it on the public internet. Two safe ways:

- **An encrypted copy on a static web host.** `huntboard online build` writes a read-only copy to `.huntboard/online`, encrypted with a random password saved in `.huntboard/online.json`. The host sees only scrambled data. For automatic updates with Vercel, link that folder to a project, then add `vercel` (path to its command), `node` (path to Node) and `url` to `online.json`.
- **A private network** such as Tailscale. Run `tailscale serve --bg 4680` and add `"privateHost": "<machine>.<tailnet>.ts.net"` to `huntboard.json`.
</details>

<details>
<summary>Let ChatGPT send you jobs</summary>

Another assistant can search on its own and send jobs to your **Saved jobs** page.

1. Set up the online copy above. Then, in `.huntboard/online`, run `vercel blob create-store <name> --access private --yes`. After that, run `huntboard leads setup` and `huntboard online publish`.
2. On **Profile and settings**, write what it should look for and what to skip.
3. Open **Saved jobs** and follow the steps. The private link is an MCP server and also a webhook: `POST {"jobs":[{"url","company","role"}]}`, or open it with `?url=…&company=…&role=…` to add one job.

The link shows the company, role, place, date and status of each application, and nothing else. Treat it like a password. `huntboard leads new-link` followed by a publish replaces it.
</details>

<details>
<summary>Reports on Telegram</summary>

Connect your own bot on the **Scheduled runs** page to get a report after each run. Job links you send to the bot are added to **Saved jobs**.
</details>

## Under the hood

Plain JavaScript on Node's built-in web server and SQLite, with no build step. Your Markdown tracker is the record, and the database is an index of it, so you can edit either the page or the file. Changes show up in every open window within seconds.

    git clone https://github.com/Sunil-Meka/huntboard && cd huntboard
    npm test
    npm run demo

Developed on macOS. The tests also run on Linux and Windows. Bug reports are welcome.

The code is under the MIT license. The Archivo font has its own license in `public/fonts`.
