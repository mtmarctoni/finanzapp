/**
 * Database migration runner. See docs/local-database.md.
 *
 *   tsx scripts/db/cli.ts status     list applied and pending migrations and
 *                                    any missing schema objects (read-only)
 *   tsx scripts/db/cli.ts migrate    apply pending migrations
 *   tsx scripts/db/cli.ts baseline   record every migration as applied without
 *                                    running it, after checking that the
 *                                    schema really contains what each one
 *                                    creates (once, on an existing database)
 *   tsx scripts/db/cli.ts reset      drop every table and migrate from scratch
 *                                    (local only, no override)
 *   tsx scripts/db/cli.ts ci-reset   the same for the CI test database; only
 *                                    in GitHub Actions, with --allow-remote
 *
 * Flags:
 *   --allow-remote      let migrate/baseline/ci-reset change a database that
 *                       is not on this machine
 *   --production        with --allow-remote, let migrate/baseline change a
 *                       PROTECTED_DB_HOSTS database after the host is typed
 *                       at an interactive terminal (never reset/ci-reset)
 *   --through <file>    baseline only up to and including this file
 *
 * Connects with POSTGRES_URL_NON_POOLING, falling back to POSTGRES_URL, and
 * prints which one it used. The driver is the same Neon driver the app uses;
 * for a local database it goes through the neon-proxy service in
 * docker-compose.yml.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { Client } from '@neondatabase/serverless';

import { missingObjects } from './expected-schema';
import {
  ALLOW_REMOTE_FLAG,
  assertCiEnvironment,
  PRODUCTION_FLAG,
  type TargetPolicy,
} from './guard';
import {
  checksum,
  findTransactionConflicts,
  planMigrations,
  selectMigrationFiles,
  type AppliedMigration,
  type MigrationFile,
} from './migrations';
import { readCatalog } from './schema-check';
import { resolveTarget, type Target } from './target';

const MIGRATIONS_DIR = join(process.cwd(), 'db', 'migrations');

const CONNECTION_VARIABLES = ['POSTGRES_URL_NON_POOLING', 'POSTGRES_URL'];

// Arbitrary constant shared by every runner, so two runs against the same
// database cannot apply migrations at the same time.
const ADVISORY_LOCK_KEY = 4_731_902_118;

const CREATE_HISTORY_TABLE = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    name       VARCHAR(255) PRIMARY KEY,
    checksum   CHAR(64)     NOT NULL,
    applied_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    -- true when recorded by "baseline" rather than executed by the runner
    baselined  BOOLEAN      NOT NULL DEFAULT false
  )`;

interface Options {
  allowRemote: boolean;
  production: boolean;
  through: string | null;
}

function parseArgs(argv: string[]): { command: string; options: Options } {
  const [command = 'help', ...rest] = argv;
  const options: Options = {
    allowRemote: false,
    production: false,
    through: null,
  };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === ALLOW_REMOTE_FLAG) options.allowRemote = true;
    else if (arg === PRODUCTION_FLAG) options.production = true;
    else if (arg === '--through') options.through = rest[++i] ?? null;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return { command, options };
}

function readMigrationFiles(): MigrationFile[] {
  return selectMigrationFiles(readdirSync(MIGRATIONS_DIR)).map((name) => {
    const sql = readFileSync(join(MIGRATIONS_DIR, name), 'utf8');
    return { name, sql, checksum: checksum(sql) };
  });
}

async function connect(target: Target): Promise<Client> {
  const client = new Client({ connectionString: target.url });
  await client.connect();
  return client;
}

async function historyTableExists(client: Client): Promise<boolean> {
  const { rows } = await client.query<{ exists: boolean }>(
    `SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists`,
  );
  return rows[0].exists;
}

/** Number of ordinary tables in `public`, excluding the history table. */
async function countUserTables(client: Client): Promise<number> {
  const { rows } = await client.query<{ count: string }>(
    `SELECT count(*) AS count
       FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
        AND table_name <> 'schema_migrations'`,
  );
  return Number(rows[0].count);
}

async function readApplied(
  client: Client,
): Promise<(AppliedMigration & { baselined: boolean })[]> {
  const { rows } = await client.query<{
    name: string;
    checksum: string;
    baselined: boolean;
  }>('SELECT name, checksum, baselined FROM schema_migrations ORDER BY name');
  return rows;
}

async function withLock<T>(client: Client, fn: () => Promise<T>): Promise<T> {
  const { rows } = await client.query<{ locked: boolean }>(
    'SELECT pg_try_advisory_lock($1) AS locked',
    [ADVISORY_LOCK_KEY],
  );
  if (!rows[0].locked) {
    throw new Error('Another migration run holds the lock. Try again later.');
  }
  let result: T;
  try {
    result = await fn();
  } catch (err) {
    // Report the real failure. If the connection dropped, the unlock fails
    // too, and the server releases a session lock with its session anyway.
    await client
      .query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY])
      .catch((unlockErr: unknown) => {
        console.warn(
          `warning: could not release the migration lock: ${String(unlockErr)}`,
        );
      });
    throw err;
  }
  await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]);
  return result;
}

function reportPlanWarnings(plan: ReturnType<typeof planMigrations>) {
  for (const name of plan.changedFiles) {
    console.warn(
      `warning: ${name} changed after it was applied. Edit history with a new migration instead.`,
    );
  }
  for (const name of plan.missingFiles) {
    console.warn(`warning: ${name} is recorded as applied but has no file.`);
  }
  for (const name of plan.outOfOrder) {
    console.warn(
      `warning: ${name} is older than the newest applied migration; it will still run.`,
    );
  }
}

/** Missing objects for each of `names`, keyed by migration. */
async function schemaGaps(
  client: Client,
  names: readonly string[],
): Promise<Map<string, string[]>> {
  const catalog = await readCatalog(client);
  const gaps = new Map<string, string[]>();
  for (const name of names) {
    let missing: string[];
    try {
      missing = missingObjects(name, catalog);
    } catch (err) {
      // No expectations for this file: it cannot be verified, which counts
      // as a gap (baseline refuses it; status reports it).
      missing = [err instanceof Error ? err.message : String(err)];
    }
    if (missing.length > 0) gaps.set(name, missing);
  }
  return gaps;
}

function formatGaps(gaps: Map<string, string[]>): string {
  return [...gaps]
    .map(
      ([name, missing]) =>
        `  ${name}:\n${missing.map((m) => `    - ${m}`).join('\n')}`,
    )
    .join('\n');
}

async function status(target: Target) {
  const files = readMigrationFiles();
  const client = await connect(target);
  try {
    // Read-only transaction: status can never change the database.
    await client.query('BEGIN READ ONLY');
    if (!(await historyTableExists(client))) {
      const tables = await countUserTables(client);
      console.log(
        tables === 0
          ? 'No schema_migrations table and no tables: run migrate.'
          : `No schema_migrations table, but ${tables} tables exist. This database ` +
              'predates the runner: follow the baseline steps in docs/local-database.md.',
      );
      for (const f of files) console.log(`  pending   ${f.name}`);
      return;
    }
    const applied = await readApplied(client);
    const byName = new Map(applied.map((m) => [m.name, m]));
    const plan = planMigrations(files, applied);
    for (const f of files) {
      const record = byName.get(f.name);
      const state = !record
        ? 'pending  '
        : record.baselined
          ? 'baseline '
          : 'applied  ';
      console.log(`  ${state} ${f.name}`);
    }
    console.log(
      `${files.length - plan.pending.length} applied, ${plan.pending.length} pending.`,
    );
    reportPlanWarnings(plan);
    const recorded = files.map((f) => f.name).filter((n) => byName.has(n));
    const gaps = await schemaGaps(client, recorded);
    if (gaps.size > 0) {
      console.warn(
        `warning: applied migrations whose objects are missing:\n${formatGaps(gaps)}`,
      );
    }
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    await client.end();
  }
}

async function migrate(target: Target) {
  const { host } = target;
  const files = readMigrationFiles();
  const client = await connect(target);
  try {
    await withLock(client, async () => {
      if (!(await historyTableExists(client))) {
        const tables = await countUserTables(client);
        if (tables > 0) {
          throw new Error(
            `${host} has ${tables} tables but no schema_migrations table, so the ` +
              'runner cannot tell which migrations it already has. If its schema ' +
              'came from these migrations applied by hand (production), follow the ' +
              'baseline steps in docs/local-database.md. A local database can be ' +
              'rebuilt with "reset".',
          );
        }
        await client.query(CREATE_HISTORY_TABLE);
      }

      const plan = planMigrations(files, await readApplied(client));
      reportPlanWarnings(plan);
      for (const file of plan.pending) {
        const conflicts = findTransactionConflicts(file.sql);
        if (conflicts.length > 0) {
          throw new Error(`${file.name} ${conflicts.join('; ')}.`);
        }
      }
      if (plan.pending.length === 0) {
        console.log(`${host}: up to date.`);
        return;
      }

      for (const file of plan.pending) {
        process.stdout.write(`applying ${file.name} ... `);
        await client.query('BEGIN');
        try {
          await client.query(file.sql);
          await client.query(
            'INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)',
            [file.name, file.checksum],
          );
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK').catch(() => undefined);
          console.log('failed');
          throw new Error(
            `${file.name} failed and was rolled back; later files were not run. ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }
        console.log('done');
      }
      console.log(`${host}: applied ${plan.pending.length} migration(s).`);
    });
  } finally {
    await client.end();
  }
}

async function baseline(target: Target, options: Options) {
  const { host } = target;
  const files = readMigrationFiles();
  if (options.through && !files.some((f) => f.name === options.through)) {
    throw new Error(`--through: no migration named ${options.through}.`);
  }
  const selected = options.through
    ? files.filter((f) => f.name <= (options.through as string))
    : files;

  const client = await connect(target);
  try {
    await withLock(client, async () => {
      if ((await countUserTables(client)) === 0) {
        throw new Error(
          `${host} has no tables. Baseline is for a database whose schema already ` +
            'exists; build an empty one with "migrate" instead.',
        );
      }
      if (await historyTableExists(client)) {
        const applied = await readApplied(client);
        if (applied.length > 0) {
          throw new Error(
            `${host} already tracks ${applied.length} migration(s). Baseline only ` +
              'runs once; use "migrate" from here on.',
          );
        }
      }

      // Never record a migration whose effects are not actually there.
      const gaps = await schemaGaps(
        client,
        selected.map((f) => f.name),
      );
      if (gaps.size > 0) {
        throw new Error(
          `Refusing to baseline ${host}: these migrations are not fully applied, ` +
            `so recording them would hide the gap forever.\n${formatGaps(gaps)}\n` +
            'Apply the missing parts first (each file is safe to re-run), or ' +
            'baseline only up to the last complete migration with --through ' +
            'and let "migrate" apply the rest. Nothing was recorded.',
        );
      }

      await client.query('BEGIN');
      try {
        await client.query(CREATE_HISTORY_TABLE);
        for (const file of selected) {
          await client.query(
            `INSERT INTO schema_migrations (name, checksum, baselined)
             VALUES ($1, $2, true)`,
            [file.name, file.checksum],
          );
          console.log(`  marked  ${file.name}`);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      }
      console.log(
        `${host}: verified and recorded ${selected.length} migration(s) as applied without running them.`,
      );
    });
  } finally {
    await client.end();
  }
}

/**
 * Drop every table in `public` (with their indexes, constraints and owned
 * sequences), including schema_migrations. Dropping tables rather than the
 * schema needs no schema ownership, which a hosted CI role may not have.
 */
async function dropAllTables(target: Target) {
  const client = await connect(target);
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ name: string }>(
      `SELECT quote_ident(tablename) AS name
         FROM pg_tables WHERE schemaname = 'public'`,
    );
    if (rows.length > 0) {
      await client.query(
        `DROP TABLE IF EXISTS ${rows.map((r) => `public.${r.name}`).join(', ')} CASCADE`,
      );
    }
    await client.query('COMMIT');
    console.log(`${target.host}: dropped ${rows.length} table(s).`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    await client.end();
  }
}

async function target(policy: TargetPolicy): Promise<Target> {
  return resolveTarget(CONNECTION_VARIABLES, policy);
}

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  switch (command) {
    case 'status': {
      if (options.allowRemote || options.production) {
        throw new Error(
          `status is read-only and takes no ${ALLOW_REMOTE_FLAG} or ${PRODUCTION_FLAG}.`,
        );
      }
      await status(await target({ readOnly: true, allowRemote: false }));
      return;
    }
    case 'migrate': {
      await migrate(
        await target({
          allowRemote: options.allowRemote,
          production: options.production,
          rejectPooler: true,
        }),
      );
      return;
    }
    case 'baseline': {
      await baseline(
        await target({
          allowRemote: options.allowRemote,
          production: options.production,
          rejectPooler: true,
        }),
        options,
      );
      return;
    }
    case 'reset': {
      // Dropping every table is never part of working on a remote database,
      // so there is no override here.
      if (options.allowRemote || options.production) {
        throw new Error(
          `reset only runs against a local database and takes no ${ALLOW_REMOTE_FLAG} or ${PRODUCTION_FLAG}.`,
        );
      }
      const local = await target({
        allowRemote: false,
        localOnly: true,
        neverProtected: true,
      });
      await dropAllTables(local);
      await migrate(local);
      return;
    }
    case 'ci-reset': {
      // The CI test database is shared by every branch. Rebuilding it from
      // scratch on each run keeps a migration from an unmerged or edited
      // branch from lingering there. GitHub Actions only.
      assertCiEnvironment(process.env);
      const ci = await target({
        allowRemote: options.allowRemote,
        production: options.production,
        rejectPooler: true,
        neverProtected: true,
      });
      await dropAllTables(ci);
      await migrate(ci);
      return;
    }
    default:
      console.log(
        'Usage: tsx scripts/db/cli.ts <status|migrate|baseline|reset|ci-reset> ' +
          `[${ALLOW_REMOTE_FLAG}] [${PRODUCTION_FLAG}] [--through <file>]`,
      );
      if (command !== 'help' && command !== '--help') {
        throw new Error(`Unknown command: ${command}`);
      }
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
