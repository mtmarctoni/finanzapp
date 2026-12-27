# Development

How the code is laid out, what the scripts do, and how a change is tested and
deployed. For the first start, follow
[Run it locally](../README.md#run-it-locally). The rules for commits and pull
requests are in [AGENTS.md](../AGENTS.md).

## Stack

- **App:** Next.js 16 with the App Router, React 19 and TypeScript.
- **Interface:** Tailwind CSS 4, Radix UI primitives and Chart.js.
- **Database:** PostgreSQL on Neon, through `@vercel/postgres`.
- **Sign-in:** NextAuth.js 4 with GitHub OAuth. A second way in, the development
  sign-in with an email and a password, works on your computer and on Vercel
  Preview, never in production.
- **AI:** the Vercel AI SDK with free models from Opencode, Groq and OpenRouter.
  Each provider with a key in the environment takes part. The app sends a text to
  all of their free models at once and keeps the first good answer in a fixed
  order. Only Groq reads pictures. When every free model fails, the app asks
  before it uses a paid one. The code is in `lib/ai/fallback.ts`.
- **Request limits:** Upstash Redis when it is configured. Without it each server
  process counts for itself, so a limit is not exact.
- **Installed app:** a web manifest and icons (`app/manifest.ts`,
  `app/icon.tsx`). It is installed by hand from the browser and needs a
  connection; there is no offline mode.

## Folders

```
app/         routes, pages, API route handlers and layouts
components/  UI, grouped by feature (ai, analytics, crypto, quick-add, safebox, ...) plus ui/ primitives
hooks/       client-side hooks
lib/         server-side data access, repos, AI and API-key logic, client fetch wrappers
config/      app constants and navigation
types/       shared TypeScript types
db/          SQL migrations (db/migrations/) and archived early scripts (db/archive/)
scripts/     changes to the database (scripts/db/change/), seed and reset scripts, CI helpers (scripts/ci/)
__tests__/   Jest unit and component tests
e2e/         Playwright tests
docs/        guides, API references and the designs of recent features
```

`.dependency-cruiser.js` says who may import what. `pnpm depcruise` checks it, also
in CI. The rules that you meet most often:

- Only code in `app/` may import from `app/`.
- `components/` and `hooks/` may import only the files of `lib/` that the rule
  `no-server-side-code-in-client-boundary` lists. The rest of `lib/` runs on the
  server.
- API routes (`app/api/`) may not import components, hooks or the client fetch
  wrappers (`lib/data.ts`, `lib/crypto-data.ts` and `lib/safebox-data.ts`).
- The folders `ai`, `analytics`, `context`, `crypto` and `recurring` in
  `components/` may not import each other.

## Scripts

Use pnpm, never npm or npx. `package.json` pins the versions of Node.js and pnpm.

| Script                               | What it does                                                                                                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dev` / `build` / `start`            | Next.js dev server, production build, production server                                                                                                       |
| `lint` / `lint:fix`                  | oxlint, with type-aware rules                                                                                                                                 |
| `format` / `format:check`            | oxfmt write / check, including import order                                                                                                                   |
| `typecheck`                          | `tsc --noEmit`                                                                                                                                                |
| `depcruise` / `depcruise:graph`      | Check the import rules / draw them as `dependency-graph.svg` (needs Graphviz)                                                                                 |
| `check`                              | typecheck, lint, depcruise and format:check in parallel                                                                                                       |
| `check:all`                          | format, lint:fix, check, knip, test and audit in sequence                                                                                                     |
| `knip`                               | Find unused files, exports and dependencies                                                                                                                   |
| `test` / `test:watch`                | Jest                                                                                                                                                          |
| `test:ci`                            | Node tests for the CI workflow files (`scripts/ci/*.test.mjs`)                                                                                                |
| `test:db`                            | Jest tests on the local database (`__tests__/integration/`)                                                                                                   |
| `test:change`                        | Node tests for the script that changes a database (`scripts/db/change/test/`); they need only Docker                                                          |
| `test:e2e` / `test:e2e:ui`           | Playwright, headless / UI mode                                                                                                                                |
| `db:start` / `db:stop`               | Start / stop the local Docker Postgres and its proxy                                                                                                          |
| `db:migrate` / `db:status`           | Run the new migrations on the local database / list every migration and its state                                                                             |
| `db:seed` (or `seed:dev`)            | Add sample data for the first user in `DEV_CREDENTIALS`                                                                                                       |
| `db:reset`                           | Drop every table of the local database, build them again and add the sample data                                                                              |
| `reset:test`                         | Put the entries, recurring records and cash movements of `test@example.com` back to a known state, and give every table a row                                 |
| `captures:check`                     | Let the app read a folder of private screenshots and compare what it finds with the answers you wrote down; every picture uses one read of Groq's daily limit |
| `setup:hooks`                        | Point `core.hooksPath` at `.githooks`                                                                                                                         |
| `audit` / `audit:high` / `audit:all` | `pnpm audit` at critical / high / any level                                                                                                                   |
| `release` / `release:dry`            | semantic-release (run by the Release workflow, not by hand)                                                                                                   |

The scripts that change data work only on the database of this computer. Production
changes in one way only, after the owner has said yes:
[database-changes.md](database-changes.md).

## Tests

- **Unit and component tests:** `pnpm test` runs Jest with jsdom on the files in
  `__tests__/`.
- **Browser tests:** `pnpm test:e2e` runs Playwright in Chromium, Firefox and
  WebKit. It starts `pnpm dev` itself, or reuses a server that already runs on
  port 3000 (never in CI). The tests always sign in as `test@example.com`, so
  that user must be in `DEV_CREDENTIALS` and `ALLOWED_USERS`. Before a run, put
  that user's entries back to a known state with `pnpm reset:test`. Set
  `NEXTAUTH_URL` to test another address than `http://localhost:3000`. The
  report goes to `playwright-report/`.
- **Database tests:** `pnpm test:db` runs the files in `__tests__/integration/` on the
  local database. `pnpm test` skips them, because it needs no database.

## CI

`.github/workflows/ci.yml` runs on every pull request and on every push to
`main`, in two jobs:

1. **Checks:** secret scan, commit messages and the entry in
   [Novedades](../AGENTS.md#every-release-needs-an-entry-in-novedades) (both only
   on pull requests, and not on those of Dependabot), formatting, audit,
   `test:ci`, import rules, unused code, types, lint, unit tests and a production
   build.
2. **Browser tests:** the job starts a throwaway database on the runner. It tries
   new migrations on the rows of the version that is live, and runs `test:change` and
   `test:db`. Then it builds the app and tests that production build. It needs no
   database secrets; see [local-database.md](local-database.md#ci). It sets
   `VERCEL_ENV=preview`, because a production build offers the development sign-in
   only on a preview deployment. The Playwright report and the files of failed tests
   are kept for 7 days, as the `playwright-report` artifact of the run.

A pull request that changes only documentation (Markdown files and `docs/`) runs
the secret scan, commit messages, the entry in Novedades, formatting and the
audit, and skips the rest.
`scripts/ci/change-scope.mjs` decides, and runs everything when it cannot tell.
Pushes to `main` always run every check.

Two more workflows belong to the database: `database.yml` changes production after a
merge, and `database-preview.yml` keeps the database of the previews up to date. See
[database-changes.md](database-changes.md).

## Deployment

The app runs on Vercel, connected to this GitHub repository. `vercel.json` sets
the commands for install and build; everything else is set in the Vercel
dashboard. `docker-compose.yml` is only for the local database.

- **Production:** `main` deploys to production. Sign-in there is GitHub OAuth
  only. A new version goes live when the job `database` is green. With a new
  migration, that is after the owner has approved it:
  [database-changes.md](database-changes.md).
- **Preview:** every pull request gets a private Vercel Preview, which is the
  owner's test environment. The development sign-in also works there when
  `DEV_CREDENTIALS` is set (see [.env.example](../.env.example)).
- **Releases:** every push to `main` runs semantic-release. It makes a new version
  when a commit message asks for one, for example `feat` or `fix`. See
  [AGENTS.md](../AGENTS.md#release-versioning).

## The picture in the README

`docs/repository/overview.webp` shows invented entries from a local database. When
the app looks different, make it again:

1. Fill a local database with invented entries, and start the app on it.
2. Take a screenshot of Inicio in a window of 1200 x 800.
3. Take a screenshot of the quick-add window in a window of 390 x 844.
4. Put both on one dark image of 2400 x 1350, side by side, and save it as WebP.

Never use a screenshot of the real app: the repository is public.
