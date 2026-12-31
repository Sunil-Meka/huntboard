# Huntboard

Know where every job application stands, what to do next, and exactly what you told the company that is calling you right now.

![A tour of Huntboard: the city, finding who is calling, preparing for an interview, and the flow of a whole search](docs/tour.gif)

Your job search is a city. Each day is a tower, and each application is a floor. When a company wants to talk, its floor lights up.

**[Open the live demo](https://sunil-meka.github.io/huntboard/)** and click anything. Every company in it is invented.

## Try it

You need [Node](https://nodejs.org) 22.13 or newer. This opens a board full of invented data:

    npx github:Sunil-Meka/huntboard demo

## Start your own

    npm install -g github:Sunil-Meka/huntboard
    huntboard init my-job-search
    cd my-job-search
    huntboard start

Your board opens in the browser. Paste the link to a job and the form fills itself in, or bring the spreadsheet you already have.

## What it does for you

- **Fills in the form for you.** Paste a job link, and the company, title, place, pay and job description are read from the posting. This needs no AI. It works best with Greenhouse, Lever, Ashby and other sites that publish their postings openly.
- **Tells you what to do next.** Prepare for tomorrow's call, send a thank-you note, follow up after a week, answer the offer.
- **Gets you ready when the phone rings.** Press `/`, type the company, and see the job, the pay you asked for, the start date you gave and the resume you sent.
- **Keeps interviews in order.** Dates, people, links, preparation notes, and a file for your calendar.
- **Stops mistakes.** It warns you before you apply twice to the same job, or too often at one company.
- **Shows what works.** Where every application went, in one picture you can save and share, and how far they get by place, level and site.

![The city by night: every day is a tower, every application a floor](docs/city.jpg)

| | |
|---|---|
| ![An application with everything that was sent](docs/application.png) | ![Applications as a board](docs/board.png) |
| ![Where every application went](docs/insights.png) | ![The assistant asks before it changes the board](docs/assistant.png) |

<img src="docs/phone.png" alt="The board on a phone" width="320">

## Your data stays yours

Everything is saved as plain files in your own folder. There is no account, no tracking and no server to trust. The app has no dependencies, and it sends nothing anywhere unless you paste a job link, which opens that page, or set up one of the options below.

| File | What it holds |
|---|---|
| `applications/tracker.md` | Every application, in a table you can read without the app |
| `applications/<date>_<company>_<role>/` | Your answers, the job description, the resume and your preparation notes |
| `PROFILE.md` | The facts about you that forms always ask for |
| `huntboard.json` | Your settings |
| `.huntboard/` | The database, daily backups of the tracker and logs |

`huntboard init` adds a `.gitignore` to a new folder, so it is not published by accident. If you use a folder that already has one, it warns you.

## Work with an AI assistant

You do not need one. If you use one, there are two ways, both under **Settings, Connect AI**.

**Use your own API key.** Chat with your board on the Assistant page. It looks things up by itself, and every change waits for your click.

| Service | Tested |
|---|---|
| Claude | With a stand-in for the service, not yet with a real key |
| OpenAI | With a stand-in for the service, not yet with a real key |
| Ollama, LM Studio, OpenRouter and others with the same format | With a stand-in for the service |

The key is saved in `.huntboard/ai.json` in your own folder, is readable only by your user account on macOS and Linux, and is never shown again. The service charges you for what you use.

**Use a coding assistant you already have.** It works on the same board, and it can also look for jobs and fill in forms in your browser.

| Assistant | How to connect | Tested |
|---|---|---|
| Claude Code | Click **Connect Claude Code**, then start `claude` in the folder and approve the server | Yes |
| Codex | Copy the command from the same page | Not yet |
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
2. Under **Settings**, write what it should look for and what to skip.
3. Open **Saved jobs** and follow the steps. The private link is an MCP server and also a webhook: `POST {"jobs":[{"url","company","role"}]}`, or open it with `?url=…&company=…&role=…` to add one job.

The link shows the company, role, place, date and status of each application, and nothing else. Treat it like a password. `huntboard leads new-link` followed by a publish replaces it.
</details>

<details>
<summary>Reports on Telegram</summary>

Connect your own bot on the **Scheduled runs** page to get a report after each run. Job links you send to the bot are added to **Saved jobs**.
</details>

## Under the hood

Plain JavaScript on Node's built-in web server and SQLite, with no build step. The city is drawn with WebGL 2, without a library. Your Markdown tracker is the record, and the database is an index of it, so you can edit either the page or the file. Changes show up in every open window within seconds.

    git clone https://github.com/Sunil-Meka/huntboard && cd huntboard
    npm test
    npm run demo

Developed on macOS. The tests also run on Linux and Windows. Bug reports are welcome.

The code is under the MIT license. The Mona Sans font has its own license in `public/fonts`.
