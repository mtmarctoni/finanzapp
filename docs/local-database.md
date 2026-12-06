# Local database

A throwaway Postgres on your machine for development, so day-to-day work never
touches the production database. It is created, migrated, seeded and reset
with one command each, and the same migration runner later applies new
migrations to production.

## What runs

`docker-compose.yml` defines two services:

- `db`: `postgres:16-alpine`, user `finanzapp`, password `finanzapp_dev`,
  database `finanzapp`, data in the `pgdata` volume.
- `neon-proxy`: a small proxy in front of `db`. The app reaches Postgres through
  `@vercel/postgres`, whose Neon driver only speaks WebSocket and HTTP, never a
  plain TCP connection. The proxy accepts both on port 4444 and forwards to
  `db`, so the app and the scripts run unchanged against the local database.

When `POSTGRES_URL` names `localhost`, `lib/db-local.ts` points the driver at
the proxy (called from `instrumentation.ts` when the server starts, and from
each script). With a Neon connection string it does nothing, so production is
unaffected.

## Commands

| Command            | What it does                                                                     |
| ------------------ | -------------------------------------------------------------------------------- |
| `pnpm db:start`    | Start `db` and `neon-proxy` and wait until both are healthy.                     |
| `pnpm db:stop`     | Stop both containers. The data stays in the volume.                              |
| `pnpm db:status`   | List applied and pending migrations and any missing schema objects. Read-only.   |
| `pnpm db:migrate`  | Apply pending migrations in filename order, each in its own transaction.         |
| `pnpm db:seed`     | Insert demo data for the dev sign-in user (`scripts/seed-db.ts`).                |
| `pnpm db:reset`    | Drop every table, migrate from scratch, then seed. Local databases only.         |
| `pnpm db:baseline` | Verify an existing schema and record its migrations as applied. Once, see below. |

All of them read `.env.local` when it exists. A variable already set in your
shell wins over the file.

Before doing anything, every command prints the host it is about to use and
the variable it came from, for example `Target: localhost (from
POSTGRES_URL_NON_POOLING)`. The runner reads `POSTGRES_URL_NON_POOLING` first
and falls back to `POSTGRES_URL`; `db:seed` and `pnpm reset:test` use
`POSTGRES_URL`, like the app.

Safety rules, each refused with a message that says why:

- `db:migrate`, `db:baseline`, `db:seed` and `pnpm reset:test` only change a
  database on this machine (`localhost`, `127.0.0.1` or `::1`). Pass
  `--allow-remote` to override, for example `pnpm db:migrate --allow-remote`.
- `--allow-remote` with a connection string that turns out to be local is an
  error, not a no-op: it usually means a different variable won than the one
  you meant.
- `db:reset` has no override at all.
- A database listed in `PROTECTED_DB_HOSTS` (see
  [Protected databases](#protected-databases)) is refused by every command
  that changes data, whatever the flags, unless a person confirms a deliberate
  production run at the terminal. `db:reset` and `ci-reset` refuse it always.
- A connection string with a `host` or `hostaddr` parameter is refused
  everywhere: the driver lets those replace the host in the URL, so the
  checked host and the connected host could differ. The scripts also compare
  their host with the one the driver itself resolves.
- `db:migrate` and `db:baseline` refuse a Neon pooled host (`-pooler` in the
  name). They hold a session lock, which pooling does not preserve; use the
  direct URL.

### Protected databases

`PROTECTED_DB_HOSTS` is a second barrier in front of production, for the case
where its connection string reaches a command anyway: a stray variable in the
shell, a copied command line, or a command run by a script or an AI agent.

It is a comma-separated list of host fragments, not secrets. Put the
distinctive part of the production host in `.env.local`, for example the Neon
endpoint ID:

```dotenv
PROTECTED_DB_HOSTS=ep-your-endpoint-id
```

A target is protected when the host the driver will connect to contains any
fragment, ignoring case. Empty entries are ignored. The scripts read the
variable both from the environment and from `.env.local` and combine the two,
so the list applies even to a command started without `.env.local` (such as
`pnpm reset:test` or a copied `pnpm tsx scripts/...` line), and an empty or
different value in the shell cannot remove a fragment the file lists.

For a protected target:

| Command                                                   | What happens                                                            |
| --------------------------------------------------------- | ----------------------------------------------------------------------- |
| `db:status`                                               | Runs. It is read-only.                                                  |
| `db:migrate`, `db:baseline`, `db:seed`, `pnpm reset:test` | Refused, even with `--allow-remote`. See below for the one way through. |
| `db:reset`, `ci-reset`                                    | Always refused, with any flags.                                         |

The refusal names the fragment that matched. The only way through is a
deliberate run that you type yourself:

1. Pass both `--allow-remote` and `--production`. Either one alone is refused.
2. Run it in an interactive terminal. When standard input is not a terminal
   (CI, a script, a pipe, an AI agent's shell), the command refuses outright;
   no flag or variable skips this.
3. When asked, type the full target host exactly as printed in the `Target:`
   line. Anything else, including an empty answer or Ctrl+D, stops the command
   before it connects.

`--production` against a host that matches no fragment is refused too, so a
missing or mistyped entry shows up instead of silently passing.

When `--allow-remote` is used while `PROTECTED_DB_HOSTS` is empty or unset, the
command prints a warning that no production host is protected and then
continues as before. CI relies on this: its test database is not production
and it sets no list.

## First run

1. Install Docker, then `pnpm install`.
2. Put the values below in `.env.local`. **Take the production connection
   strings out of `.env.local`**; it is the file `pnpm dev` reads. Keep them in
   your password manager and pass them inline only when you mean to touch
   production (see [Production](#production)). Do keep `PROTECTED_DB_HOSTS`
   in it, naming the production host.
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

# Host fragments of databases the scripts must never change by accident.
# Use a distinctive part of the production host, such as the Neon endpoint ID.
PROTECTED_DB_HOSTS=ep-your-endpoint-id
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

Migrations are the only definition of the schema. There is no separate
`schema.sql` or `init.sql` any more; an empty database is built by running
`db/migrations/*.sql` in filename order, starting with
`00000000_initial_schema.sql` (the tables that existed before migrations were
tracked).

The runner keeps a `schema_migrations` table: one row per applied file, with a
SHA-256 checksum of its content, the time it ran, and whether it was recorded
by `baseline` instead of executed. `db:status` warns when an applied file has
changed since, when a recorded file is missing, when a pending file is older
than the newest applied one, and when an applied migration's tables, columns,
indexes or constraints are missing. Two runs cannot overlap: the runner holds
a Postgres advisory lock while it works.

`scripts/db/expected-schema.ts` lists, per migration, the tables (with every
column), added columns, indexes and constraints it creates. `baseline` checks
the live catalog against it, and `status` reports gaps. Data changes such as
backfills cannot be checked this way.

### Writing a new migration

1. Create `db/migrations/YYYYMMDD_short_description.sql` (lower case, digits and
   underscores). The date decides the order. The runner rejects any other name.
2. Write plain SQL. Guard statements so the file is safe to run twice:
   `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`,
   `CREATE INDEX IF NOT EXISTS`, `INSERT ... ON CONFLICT DO NOTHING`.
3. Do not write `BEGIN`/`COMMIT`: the runner wraps each file in a transaction
   and rolls the whole file back on any error. `CREATE INDEX CONCURRENTLY` and
   `VACUUM` cannot run in a transaction, so the runner refuses files that
   contain them.
4. Add an entry for the file to `scripts/db/expected-schema.ts`: every table it
   creates with all its columns, every column it adds, every index, and every
   constraint (including the `<table>_pkey` primary key and Postgres'
   generated names such as `<table>_<column>_fkey`). `pnpm test` fails when a
   migration has no entry or its entry misses something the SQL creates.
   PL/pgSQL `DO $$ ... $$` blocks are fine.
5. Run `pnpm db:reset` to check that the full chain still builds, then
   `pnpm db:status` (it should report no missing objects) and `pnpm test`.
6. Never edit a migration that has run anywhere. Write a new one.
7. After the pull request is merged, apply it to production (next section).

### Production

Production predates the runner: every current migration was applied by hand
with `psql -f`, which carries on past errors, so a file may be only partly
applied there. It has no `schema_migrations` table, and on such a database
`db:migrate` refuses to run because it cannot tell what is already there. It
must be baselined once, and only after its schema has been compared with what
the migrations build.

The production connection string does not live in `.env.local`. Pass it
inline for these commands only, using the direct (non-pooling) Neon URL, and
type them yourself in a terminal: production is listed in `PROTECTED_DB_HOSTS`
(see [Protected databases](#protected-databases)), so every command that
changes it needs `--allow-remote --production` and asks you to type the host.
A variable set in the shell takes precedence over `.env.local`, and every
command prints which host and variable it used: read that line before
anything else.

```sh
PROD='postgresql://...direct Neon URL...'
```

1. **Take a restore point.** Create a Neon branch of production in the
   console, or note the time for point-in-time restore.

2. **Look, without changing anything.**

   ```sh
   POSTGRES_URL_NON_POOLING="$PROD" pnpm db:status
   ```

3. **Diff the full schema. Required, not optional.** `baseline` checks that
   each migration's tables, columns, indexes and constraints exist, but not
   their types, defaults or extra objects production may have (see
   [Known differences](#known-differences)). Compare the whole schema:

   ```sh
   # Production, schema only, no data. Use the pg_dump image matching the
   # server's major version (SELECT version(); in the Neon console).
   docker run --rm postgres:16-alpine pg_dump --schema-only --no-owner \
     --no-privileges --schema=public "$PROD" > prod-schema.sql

   # A fresh local build from the migrations.
   pnpm db:start && pnpm db:reset
   docker compose exec -T db pg_dump -U finanzapp --schema-only --no-owner \
     --no-privileges --schema=public finanzapp > local-schema.sql

   diff prod-schema.sql local-schema.sql
   ```

   Expect `schema_migrations` on the local side only, and column order
   differences. Anything else (a missing table, column, index or constraint
   on either side, a different type or default) must be understood before
   continuing: either production needs the missing part applied (run that
   migration file by hand; each is safe to re-run), or the difference belongs
   in a new migration. Delete both dump files afterwards; they are not
   committed.

4. **Baseline.** It first checks the live schema against
   `scripts/db/expected-schema.ts` for every migration it is about to record,
   and refuses, listing each missing table, column, index or constraint by
   migration, if anything is absent. Nothing is recorded in that case.

   ```sh
   POSTGRES_URL_NON_POOLING="$PROD" pnpm db:baseline --allow-remote --production
   POSTGRES_URL_NON_POOLING="$PROD" pnpm db:status
   ```

   The baseline prints `Target: <host>` and asks you to type that host before
   it connects.

   If only the newest migrations are missing, `--through <file name>` records
   up to the last complete one and leaves the rest for `db:migrate`.

From then on, after a migration is merged:

```sh
POSTGRES_URL_NON_POOLING="$PROD" pnpm db:status
POSTGRES_URL_NON_POOLING="$PROD" pnpm db:migrate --allow-remote --production
```

`baseline` refuses to run on an empty database and on a database that already
records migrations, so it cannot be repeated by mistake.

### CI

The e2e job rebuilds its shared test database from scratch on every run:
`pnpm tsx scripts/db/cli.ts ci-reset --allow-remote` drops every table and
applies all migrations, then `reset-test-user-data.ts --allow-remote` seeds it.
A migration from an unmerged or edited branch therefore never outlives the run
that applied it. The job's `e2e-db` concurrency group keeps runs from
overlapping.

`ci-reset` is the one command that drops tables on a remote database, so it is
fenced off: it only runs when both `CI=true` and `GITHUB_ACTIONS=true` are set
(GitHub Actions sets both), still needs `--allow-remote` for a remote host,
refuses pooled hosts, and refuses any host in `PROTECTED_DB_HOSTS` with any
flags. It has no package script. Locally, use `db:reset`. CI sets no
`PROTECTED_DB_HOSTS`, so its runs print the empty-list warning and continue.

## Known differences

`db/archive/` holds the scripts that originally built `recurring_records` and
`users`, before migrations were tracked. If they ran on production, it has
constraints and indexes that a fresh database built from the migrations does
not:

- `recurring_records`: `CHECK (frequency IN ('monthly','weekly','biweekly','yearly'))`,
  `CHECK (accion IN ('Ingreso','Gasto','Inversión'))` (twice, once as
  `valid_accion`), `CHECK (dia BETWEEN 1 AND 31)`, and indexes on `active`,
  `last_generated`, `plataforma_pago`, `accion`, `tipo`, `detalle1`, `detalle2`
  and `dia`; `amount` would be `DECIMAL(10,2)` rather than `NUMERIC`.
- `users`: `email` UNIQUE.
- `finance_entries`: `user_id REFERENCES users(id)`.

The former `db/schema.sql` had none of these either, so this is not new drift,
but it has never been checked against production. The schema diff in step 3
of [Production](#production) shows whether they are there. If they are, a new
migration can add them so local and CI behave the same.

Columns added by `ALTER TABLE` sit at the end of the table (`quien` comes after
`user_id` in `finance_entries`), where the old `schema.sql` listed them
earlier. The app reads columns by name, so the order does not matter.
