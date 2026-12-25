# FinanzApp

FinanzApp is my personal finance app. It is built for one person, me, and
fits my own daily money habits: logging what I spend, keeping an eye on cash
and crypto, and seeing where the money goes. It is not a product and has no
other users. When a choice comes up, the one that makes it easier to use day
to day and easier to change wins.

The interface is in Spanish (Inicio, Registros, Análisis, Recurrentes, Caja
fuerte, Cripto, Perfil). Sign-in is restricted to the names in
`ALLOWED_USERS`.

## What it does today

- **Entries** (`/records`, `/new`, `/edit/[id]`): income, expenses and
  investments, with search, filters and pagination. `/` redirects to the
  dashboard at `/dashboard`.
- **Quick-add sheet** (`components/quick-add/`): the main way to add an entry.
  It accepts a typed entry, a free-text line that AI parses into fields, or a
  receipt photo.
- **Keyboard**: a record can be added, found, corrected and deleted without the
  mouse. `N` opens the quick-add sheet and `⌘↵` (`Ctrl ↵`) saves any form. `G`
  and a letter goes to a page, `B` or `/` to the search field, and `A` opens the
  assistant. In a list, the arrows move through the rows, `↵` opens the marked
  one, `E`, `D` and `⌫` edit, duplicate or delete it, and `⌘Z` undoes a delete.
  `?` shows all the keys. Their rules are in
  [the design](docs/superpowers/specs/2026-12-24-keyboard-shortcuts-design.md).
- **Receipts, filed the owner's way**: `POST /api/ai/parse-receipt` reads a
  receipt image with a vision model and prefills the form; the image is hashed
  for duplicate detection and never stored. Shop, category, concept and payment
  platform come from how the owner's own entries file that shop
  (`lib/filing/`), so correcting an entry is how the app is corrected.
- **Screenshot capture from the iPhone**: an Apple Shortcut in the share sheet
  sends a bank-app screenshot to `POST /api/v1/captures`, which reads it with a
  free vision model and files the entry the same way; every one waits at
  `/records/captures` until the owner confirms it. See
  [docs/screenshot-capture.md](docs/screenshot-capture.md).
- **Entries through a personal agent**: the owner says "15 euros on gas at
  Repsol" to an agent such as Muse, which saves it with
  `POST /api/v1/agent/entries`. The app fills in the rest the same way. An entry
  with something to check waits at `/records/captures`. See
  [docs/agent-api.md](docs/agent-api.md).
- **Recurring records** (`/recurring`): bills, salary and other repeating
  entries.
- **Analytics** (`/analytics`): summary cards, trends, spending breakdown,
  seasonal and velocity views, plus a per-category view at `/analytics/tipo`.
- **Crypto investments** (`/investment/crypto`): transactions and an overview
  priced through CoinGecko (cached in `crypto_prices`).
- **Safebox** (`/safebox`): a cash ledger with movements and counts.
- **AI chat and entry parsing**: a chat widget on every page
  (`components/ai/ChatWidget.tsx`) and `/api/ai/*` routes that parse text into
  entries. Groq, OpenRouter or Opencode free models are used, selected by
  `AI_PROVIDER`, with an optional paid fallback that asks first.
- **Excel export**: `GET /api/export` downloads the filtered entries as an
  `.xlsx` file (button on `/records`).
- **API keys and the public entry API**: keys are created and revoked on
  `/user`; external tools then create entries with `POST /api/v1/entries`. See
  [docs/public-entry-api.md](docs/public-entry-api.md).
- **Installable PWA**: web manifest and icons (`app/manifest.ts`,
  `app/icon.tsx`), installed manually from the browser. It needs a network
  connection; there is no offline mode.

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Radix UI
primitives, Chart.js, NextAuth.js 4 (GitHub OAuth plus a
development Credentials provider), PostgreSQL on Neon through
`@vercel/postgres`, the Vercel AI SDK, and Upstash Redis for rate limiting
(in-memory fallback when unset).

## Layout

```
app/         routes, pages, API route handlers and layouts
components/  UI, grouped by feature (ai, analytics, crypto, quick-add, safebox, ...) plus ui/ primitives
hooks/       client-side hooks
lib/         server-side data access, repos, AI and API-key logic, client fetch wrappers
config/      app constants and navigation
types/       shared TypeScript types
db/          SQL migrations (db/migrations/) and archived early scripts (db/archive/)
scripts/     migration runner (scripts/db/), seed and reset scripts, CI helper tests (scripts/ci/)
__tests__/   Jest unit and component tests
e2e/         Playwright tests
docs/        API reference and finished implementation plans
```

Dependency direction is enforced by `.dependency-cruiser.js` (`pnpm depcruise`,
run in CI): `app/` may import everything, feature folders under `components/`
cannot import each other, and client code may only import an allow-listed set
of modules from `lib/`.

## Running it locally

Requirements: Node.js 26 and pnpm 11 (pinned through `packageManager` in
`package.json`), and a PostgreSQL database.

```bash
pnpm install
pnpm setup:hooks          # once per clone: pre-commit, commit-msg, pre-push hooks
cp .env.example .env.local
pnpm dev                  # http://localhost:3000
```

Fill in `.env.local` from the comments in `.env.example`. The database
connection is read by `@vercel/postgres` from `POSTGRES_URL` (pooled) and
`POSTGRES_URL_NON_POOLING`. For local sign-in without GitHub, set
`DEV_CREDENTIALS` and put the user's `name` in `ALLOWED_USERS`.

### Database

The schema is defined only by the SQL files in `db/migrations/`, applied in
order by the runner in `scripts/db/`. For everyday work use the local Docker
database instead of the real one: `pnpm db:start`, then `pnpm db:reset` builds
it from the migrations and seeds sample data for the dev sign-in user. The
scripts refuse to change a non-local database unless `--allow-remote` is passed,
and refuse a database listed in `PROTECTED_DB_HOSTS` (production) unless you
confirm a `--production` run at the terminal.
See [docs/local-database.md](docs/local-database.md) for the `.env.local`
values, how to write a migration and the one-time production baseline.

## Scripts

| Script                               | What it does                                                            |
| ------------------------------------ | ----------------------------------------------------------------------- |
| `dev` / `build` / `start`            | Next.js dev server, production build, production server                 |
| `lint` / `lint:fix`                  | oxlint, with type-aware rules                                           |
| `format` / `format:check`            | oxfmt write / check, including import order                             |
| `typecheck`                          | `tsc --noEmit`                                                          |
| `depcruise` / `depcruise:graph`      | Check dependency rules / render `dependency-graph.svg` (needs Graphviz) |
| `check`                              | typecheck, lint, depcruise and format:check in parallel                 |
| `check:all`                          | format, lint:fix, check, knip, test and audit in sequence               |
| `knip`                               | Find unused files, exports and dependencies                             |
| `test` / `test:watch`                | Jest                                                                    |
| `test:ci`                            | Node tests for the CI workflow files (`scripts/ci/*.test.mjs`)          |
| `test:e2e` / `test:e2e:ui`           | Playwright, headless / UI mode                                          |
| `db:start` / `db:stop`               | Start / stop the local Docker Postgres and its proxy                    |
| `db:migrate` / `db:status`           | Apply pending migrations / list applied and pending ones                |
| `db:seed` / `db:reset`               | Seed sample data / rebuild the local database and seed it               |
| `db:baseline`                        | One-time: record existing migrations on a database built by hand        |
| `reset:test`                         | Reset the test user's data (`scripts/reset-test-user-data.ts`)          |
| `setup:hooks`                        | Point `core.hooksPath` at `.githooks`                                   |
| `audit` / `audit:high` / `audit:all` | `pnpm audit` at critical / high / any level                             |
| `release` / `release:dry`            | semantic-release (run by the Release workflow, not by hand)             |

## Testing

- **Unit and component tests**: `pnpm test` (Jest with jsdom, files in
  `__tests__/`).
- **End-to-end tests**: `pnpm test:e2e` runs Playwright against Chromium,
  Firefox and WebKit. It starts `pnpm dev` itself, or reuses one already on
  port 3000 outside CI. The tests sign in with the `DEV_CREDENTIALS` test user
  and need a database with that user's data (`pnpm reset:test`). The report
  goes to `playwright-report/`.
- **CI** (`.github/workflows/ci.yml`) runs on every pull request and push to
  `main`: commitlint, formatting, audit, `test:ci`, depcruise, knip, typecheck,
  lint, unit tests and a production build, then the e2e suite. The e2e job
  starts a throwaway local database on the runner (see
  [docs/local-database.md](docs/local-database.md#ci)), builds the app and runs
  the tests against that production build; the Playwright report of each run is
  kept as an artifact for 7 days.
- **Documentation-only pull requests** (Markdown files, `docs/`, `LICENSE`) run only
  the secret scan, commitlint, formatting and the audit. The other checks and
  the browser tests are skipped; `scripts/ci/change-scope.mjs` decides, and
  runs everything when it cannot tell. Pushes to `main` always run every check.

## Deployment

The app runs on Vercel, connected to this GitHub repository (configured in the
Vercel dashboard; there is no `vercel.json`).

- **Production**: `main` deploys to production. Sign-in there is GitHub OAuth
  only.
- **Preview**: every pull request gets a private Vercel Preview deployment.
  This is my test environment; previews are not shared publicly. The
  development Credentials provider also works there when `DEV_CREDENTIALS` is
  set (see `.env.example`).
- **Releases**: every push to `main` runs semantic-release, which tags a version
  from the conventional commit messages. See [AGENTS.md](AGENTS.md) for the
  commit and merge rules.

`docker-compose.yml` provides only the local database (`db` and `neon-proxy`
services, see above).

## Docs

- [docs/public-entry-api.md](docs/public-entry-api.md): the public entry API.
- [docs/screenshot-capture.md](docs/screenshot-capture.md): saving bank
  screenshots from the iPhone share sheet.
- [docs/agent-api.md](docs/agent-api.md): saving entries through a personal
  agent.
- [AGENTS.md](AGENTS.md): commit convention, release versioning and the PR
  workflow.
- [initial-context.md](initial-context.md): short project context for an agent
  starting cold.
- [docs/entry-fields.md](docs/entry-fields.md): what each entry field means.
- [docs/local-database.md](docs/local-database.md): the local database and
  migrations.
- [docs/superpowers/specs/](docs/superpowers/specs/): design notes for recent
  features.

## License

MIT, see [LICENSE.md](LICENSE.md).
