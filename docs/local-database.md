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

| Command            | What it does                                                                         |
| ------------------ | ------------------------------------------------------------------------------------ |
| `pnpm db:start`    | Start `db` and `neon-proxy` and wait until both are healthy.                         |
| `pnpm db:stop`     | Stop both containers. The data stays in the volume.                                  |
| `pnpm db:status`   | List applied and pending migrations. Read-only, changes nothing.                     |
| `pnpm db:migrate`  | Apply pending migrations in filename order, each in its own transaction.             |
| `pnpm db:seed`     | Insert demo data for the dev sign-in user (`scripts/seed-db.ts`).                    |
| `pnpm db:reset`    | Drop every table, migrate from scratch, then seed. Local databases only.             |
| `pnpm db:baseline` | Record every migration as applied without running it. Once, on an existing database. |

All of them read `.env.local` when it exists. A variable already set in your
shell wins over the file.

`db:migrate`, `db:baseline` and `db:seed` refuse to run when the connection
string does not point at this machine (`localhost`, `127.0.0.1` or `::1`),
and say so. Pass `--allow-remote` to override, for example
`pnpm db:migrate --allow-remote`. `db:reset` has no override.

## First run

1. Install Docker, then `pnpm install`.
2. Put the values below in `.env.local`. **Take the production connection
   strings out of `.env.local`**; it is the file `pnpm dev` reads. Keep them in
   your password manager and pass them inline only when you mean to touch
   production (see [Production](#production)).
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
- `db:reset` drops the whole `public` schema. The proxy keeps its own
  bookkeeping in a separate `neon_control_plane` schema, which is left alone.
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
changed since, when a recorded file is missing, and when a pending file is
older than the newest applied one. Two runs cannot overlap: the runner holds a
Postgres advisory lock while it works.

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
4. Run `pnpm db:reset` to check that the full chain still builds, then
   `pnpm test`; a unit test checks every file against these rules.
5. Never edit a migration that has run anywhere. Write a new one.
6. After the pull request is merged, apply it to production (next section).

### Production

Production predates the runner: every current migration was applied by hand,
and it has no `schema_migrations` table. On such a database `db:migrate`
refuses to run, because it cannot tell what is already there. It must be
baselined once.

Pass the production connection string inline for these commands only. Use the
direct (non-pooling) Neon URL. A variable set in the shell takes precedence over
`.env.local`.

```sh
PROD='postgresql://...direct Neon URL...'

# 1. Take a restore point first: create a Neon branch of production in the
#    console (or note the time for point-in-time restore).

# 2. Look, without changing anything.
POSTGRES_URL_NON_POOLING="$PROD" pnpm db:status
```

3. Check that production really has every migration before recording them.
   Every value returned by this query must be non-null:

   ```sql
   SELECT to_regclass('public.idx_finance_entries_quien')             AS m20250420,
          to_regclass('public.api_keys')                              AS m20250426,
          to_regclass('public.crypto_transactions')                   AS m20251228,
          to_regclass('public.idx_finance_entries_user_fecha')        AS m20260524,
          to_regclass('public.crypto_prices')                         AS m20260822,
          to_regclass('public.finance_entries_user_content_hash_idx') AS m20260926a,
          to_regclass('public.categories')                            AS m20260926b,
          to_regclass('public.safebox_movements')                     AS m20261011;
   ```

   If one is null, run that one file by hand first (each is safe to re-run), or
   baseline only up to the last file that is present with
   `--through <file name>` and let `db:migrate` apply the rest.

4. Record the migrations, then confirm:

   ```sh
   POSTGRES_URL_NON_POOLING="$PROD" pnpm db:baseline --allow-remote
   POSTGRES_URL_NON_POOLING="$PROD" pnpm db:status
   ```

From then on, after a migration is merged:

```sh
POSTGRES_URL_NON_POOLING="$PROD" pnpm db:status
POSTGRES_URL_NON_POOLING="$PROD" pnpm db:migrate --allow-remote
```

`baseline` refuses to run on an empty database and on a database that already
records migrations, so it cannot be repeated by mistake.

### CI

The e2e job runs `pnpm db:migrate --allow-remote --replay` against its own
test database. `--replay` only matters the first time, on a database built
before the runner existed: every migration is written to be re-runnable, so the
runner applies them all and records them. After that it applies only new ones.
Never use `--replay` on production: re-running the categories backfill would
insert the old hardcoded category list again for every user, including any
category removed there by hand.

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
but it has never been checked against production. To compare, dump the
production schema without data (`pg_dump --schema-only --no-owner`) and the same
from a fresh local database, and diff them. If production has extra
constraints, a new migration can add them here so local and CI behave the same.

Columns added by `ALTER TABLE` sit at the end of the table (`quien` comes after
`user_id` in `finance_entries`), where the old `schema.sql` listed them
earlier. The app reads columns by name, so the order does not matter.
