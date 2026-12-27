# Local database

A throwaway Postgres on your computer for development, so day-to-day work never
touches the production database. One command each creates, fills and resets it. How
a change to the database reaches production is in
[database-changes.md](database-changes.md).

## What runs

`docker-compose.yml` defines three services:

- `db`: `postgres:15-alpine`, the version of production, with user `finanzapp`,
  password `finanzapp_dev` and database `finanzapp`. The data is in the volume
  `pgdata15`.
- `neon-proxy`: a small proxy in front of `db`. The app reaches Postgres through
  `@vercel/postgres`, whose Neon driver only speaks WebSocket and HTTP, never a
  plain TCP connection. The proxy accepts both on port 4444 and forwards to
  `db`, so the app and the scripts run unchanged against the local database.
- `migrate`: runs for a moment when you use `pnpm db:migrate` or `pnpm db:status`.

When `POSTGRES_URL` names `localhost`, `lib/db-local.ts` points the driver at
the proxy (called from `instrumentation.ts` when the server starts, and from
each script). With a Neon connection string it does nothing, so production is
unaffected.

## Commands

| Command           | What it does                                                                              |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `pnpm db:start`   | Start `db` and `neon-proxy` and wait until both are healthy                               |
| `pnpm db:stop`    | Stop both containers. The data stays in the volume                                        |
| `pnpm db:status`  | List every migration: done, new, changed or gone                                          |
| `pnpm db:migrate` | Run the new migrations, oldest first, each with a check of the old rows                   |
| `pnpm db:seed`    | Add demo data for the dev sign-in user (`scripts/seed-db.ts`)                             |
| `pnpm db:reset`   | Drop every table, build them again from the migrations, then seed                         |
| `pnpm reset:test` | Put the rows of the tests back to a known state, with at least one row in every table     |
| `pnpm test:db`    | Run the tests in `__tests__/integration/` on this database. They remove the rows they add |

None of them can change another database:

- `db:migrate`, `db:status` and `db:reset` run inside the container, so they reach
  only the database in it.
- `db:seed`, `reset:test` and `test:db` use `POSTGRES_URL` and
  `POSTGRES_URL_NON_POOLING`, like the app. They refuse to run unless both name this
  computer (`localhost`, `127.0.0.1` or `::1`). No flag changes that. An address with
  a `host` or `hostaddr` parameter is refused too, because the driver would connect
  to that host.

These three read `.env.local` when it exists. A variable that is already set in your
shell wins over the file.

## First run

1. Install Docker, then `pnpm install`.
2. Put the values below in `.env.local`, the file that `pnpm dev` reads. Never put
   the address of the production database in it.
3. `pnpm db:start`
4. `pnpm db:reset`
5. `pnpm dev`, open http://localhost:3000 and sign in with
   `test@example.com` / `password123`.

### `.env.local` for local work

```dotenv
# Local database. The host must be exactly "localhost": @vercel/postgres only
# accepts a connection string without "-pooler" in it for localhost.
POSTGRES_URL=postgresql://finanzapp:finanzapp_dev@localhost:5432/finanzapp
POSTGRES_URL_NON_POOLING=postgresql://finanzapp:finanzapp_dev@localhost:5432/finanzapp

NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=any-long-random-string-for-local-use

# Dev sign-in. The seed data belongs to the first entry, so its id is the
# session user id and the data shows up after signing in.
DEV_CREDENTIALS='[{"id":"f7a8b9c0-1e2f-3d45-6a7b-1234567890cd","email":"test@example.com","password":"password123","name":"Test User"}]'
ALLOWED_USERS=Test User
```

The other variables in `.env.example` (AI keys, Upstash, CoinGecko, GitHub
OAuth) are not needed to sign in and browse; add them only for the features
that use them.

You can change the dev user: the seed reads the first `DEV_CREDENTIALS` entry
that has `id`, `email`, `password` and `name`, and creates the `users` row with
that id and email. `ALLOWED_USERS` must contain its `name`. Run `pnpm db:reset`
after changing it.

### Ports

If 5432 is taken, set `LOCAL_POSTGRES_PORT` (for example `5433`) when running
`pnpm db:start`. The app and the scripts reach Postgres through the proxy, so
their connection strings do not change.

If 4444 is taken, set `LOCAL_NEON_PROXY_PORT` both for `pnpm db:start` and in
`.env.local`, so the app looks for the proxy on the same port.

### Limits

- Run the app with `pnpm dev`. A local `pnpm build` only routes through the
  proxy when `POSTGRES_URL` points at localhost at build time (see the comment
  in `next.config.mjs`).
- `db:reset` drops every table in the `public` schema. The proxy keeps its
  own bookkeeping in a separate `neon_control_plane` schema, which is left
  alone.
- Postgres and the proxy listen on `127.0.0.1` only, so they are not reachable
  from other machines on your network.
- To start from a completely empty volume: `docker compose down -v`, then
  `pnpm db:start`.

## Migrations

Migrations are the only definition of the schema. An empty database is built by
running `db/migrations/*.sql` in the order of their names, starting with
`00000000_initial_schema.sql` (the tables that existed before migrations were
tracked). [database-changes.md](database-changes.md#write-the-file) says how to write
a new one.

### CI

The browser tests use this same setup on the GitHub Actions runner, with
`POSTGRES_URL` and `POSTGRES_URL_NON_POOLING` pointing at `localhost`. Every run starts
from an empty database that disappears with the runner. So runs from different pull
requests never wait on or interfere with each other, and the job needs no database
secrets (Dependabot pull requests get none).

## Known differences

Production was first built by hand, partly with the scripts in `db/archive/`. So it has
some rules that the migrations do not build yet:

- An entry and a recurring record belong to a user who exists, and an e-mail belongs
  to one user.
- `accion`, `dia` and `frequency` of a recurring record accept only certain values,
  and its table has eight more indexes.
- `finance_entries.cantidad` and `recurring_records.amount` keep two decimals. Here
  they keep all of them.

The first change with the button brings both together. Until then, the trial on a copy
of production stops every other change.
