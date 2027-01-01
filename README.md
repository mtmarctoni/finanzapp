# FinanzApp

FinanzApp is my personal finance app. I add an expense in a few seconds, by
text, receipt photo, bank screenshot or AI agent, and the app shows me where the
money goes.

It is built for one person, me, and fits my own daily money habits. It is not a
product, and nobody else can sign in. The interface is in Spanish. The picture
shows invented data.

![FinanzApp with invented data. On a computer: the balance of December, the spending of the last six months, and a list of what the money went to. On a phone: the window that adds an expense of 12,50 €.](docs/repository/overview.webp)

## What it does

- **Adds an entry in seconds.** One window, on every page, gives me three ways: I
  type the amount and what it was for, I write a sentence, or I take a photo of
  the receipt. AI turns the sentence or the photo into a filled-in form, and I
  check it before I save. The photo itself is not stored.
- **Takes entries from outside the app.** I share a bank screenshot from the
  iPhone, or tell a personal agent "15 euros on gas at Repsol". A screenshot
  waits until I confirm it. An agent's entry waits only when there is something
  to check, such as a new shop.
- **Fills in the category and the payment method.** For a photo, a screenshot or
  an agent, they come from my earlier entries at the same shop. When I type an
  entry, they come from the last entry with the same name.
- **Shows where the money goes.** The balance of the month, spending by category,
  trends, the savings rate, and the months in which I spend most.
- **Says who did what.** Each new entry says who created it, a person or an agent,
  and what was changed later. For an agent, it also shows what I said and what the
  agent sent.
- **Knows what comes each month.** It shows what comes in for sure, what goes out and
  what is left. I correct an amount and save all of it with one press.
- **Covers the rest.** A cash ledger with counts, and crypto transactions priced
  through CoinGecko.
- **Answers questions.** A chat assistant adds entries and answers questions about
  them, for example what I spent on food in May.
- **Works on a phone and on a computer.** It installs on the phone like an app. On
  a computer, I can add, find, correct, duplicate and delete an entry without the
  mouse; `?` shows all the keys. A delete can be undone.
- **Works with other tools.** Entries download as an Excel file. Another tool can
  add entries through an API, with a key that I can revoke.

## How it is built

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 and PostgreSQL on
Neon, deployed on Vercel. The AI features use free models from Groq, OpenRouter
and Opencode. The app asks before it uses a paid one.

- **Every pull request that changes code is checked.** Types, lint, architecture
  rules, unit tests and a production build come first. Then Playwright tests the
  app in Chromium, Firefox and WebKit, against a new database for each run.
- **Every release is automatic.** The version and the
  [release notes](https://github.com/mtmarctoni/finanzapp/releases) come from the
  commit messages.
- **The data is protected.** GitHub tries every change to the database on a copy of
  production and compares all old rows. Then it waits until I press a button. Only
  after that the change runs and the new version goes live.

## Run it locally

You need Node.js 26, pnpm 11 and Docker. Create a file `.env.local` and paste
[these values](docs/local-database.md#envlocal-for-local-work) into it. They work
as they are. Then run:

```bash
pnpm install
pnpm setup:hooks   # once per clone: the checks before a commit and a push
pnpm db:start      # PostgreSQL in Docker
pnpm db:reset      # empties the local database and fills it with sample data
pnpm dev           # http://localhost:3000
```

Sign in with `test@example.com` and `password123`. The AI features also need a
key. A free `GROQ_API_KEY` is enough for both text and pictures;
[.env.example](.env.example) says where to get one.

## Documentation

| Document                                                 | What it explains                                                                                     |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [AGENTS.md](AGENTS.md)                                   | Start here to change the code: what must not break, where things are, and how a change gets released |
| [docs/development.md](docs/development.md)               | Folders, scripts, tests, CI and deployment                                                           |
| [docs/database-changes.md](docs/database-changes.md)     | How a change to the database reaches production, and the ways back                                   |
| [docs/local-database.md](docs/local-database.md)         | The local database                                                                                   |
| [docs/entry-fields.md](docs/entry-fields.md)             | What each field of an entry means                                                                    |
| [docs/screenshot-capture.md](docs/screenshot-capture.md) | How a bank screenshot becomes an entry                                                               |
| [docs/agent-api.md](docs/agent-api.md)                   | How a personal agent saves an entry                                                                  |
| [docs/public-entry-api.md](docs/public-entry-api.md)     | How another tool adds an entry                                                                       |
| [docs/superpowers/specs/](docs/superpowers/specs/)       | Why the recent features work the way they do                                                         |
| [SECURITY.md](SECURITY.md)                               | How to report a vulnerability                                                                        |

## License

[MIT](LICENSE.md)
