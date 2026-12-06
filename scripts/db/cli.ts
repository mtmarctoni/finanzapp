/**
 * Database migration runner. See docs/local-database.md.
 *
 *   tsx scripts/db/cli.ts status              list applied and pending (read-only)
 *   tsx scripts/db/cli.ts migrate             apply pending migrations
 *   tsx scripts/db/cli.ts baseline            mark every migration as applied
 *                                             without running it (once, on an
 *                                             existing database)
 *   tsx scripts/db/cli.ts reset               drop the local schema and migrate
 *                                             from scratch (local only)
 *
 * Flags:
 *   --allow-remote      let migrate/baseline change a database that is not on
 *                       this machine
 *   --replay            let migrate run every file on a database that has
 *                       tables but no schema_migrations history
 *   --through <file>    baseline only up to and including this file
 *
 * Connects with POSTGRES_URL_NON_POOLING, falling back to POSTGRES_URL. The
 * driver is the same Neon driver the app uses; for a local database it goes
 * through the neon-proxy service in docker-compose.yml.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { Client } from '@neondatabase/serverless';

import { hostFromConnectionString, isLocalHost } from '../../lib/db-host';
import { configureLocalDatabase } from '../../lib/db-local';

import {
  ALLOW_REMOTE_FLAG,
  assertModifiableTarget,
  checksum,
  findTransactionConflicts,
  planMigrations,
  selectMigrationFiles,
  type AppliedMigration,
  type MigrationFile,
} from './migrations';

const MIGRATIONS_DIR = join(process.cwd(), 'db', 'migrations');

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
  replay: boolean;
  through: string | null;
}

function parseArgs(argv: string[]): { command: string; options: Options } {
  const [command = 'help', ...rest] = argv;
  const options: Options = { allowRemote: false, replay: false, through: null };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === ALLOW_REMOTE_FLAG) options.allowRemote = true;
    else if (arg === '--replay') options.replay = true;
    else if (arg === '--through') options.through = rest[++i] ?? null;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return { command, options };
}

function connectionString(): string {
  // `||`, not `??`: an empty POSTGRES_URL_NON_POOLING= line in an env file
  // should fall through to POSTGRES_URL.
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
  const url = process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_URL;
  if (!url) {
    throw new Error(
      'Set POSTGRES_URL_NON_POOLING or POSTGRES_URL. For local work see ' +
        'docs/local-database.md.',
    );
  }
  return url;
}

function readMigrationFiles(): MigrationFile[] {
  return selectMigrationFiles(readdirSync(MIGRATIONS_DIR)).map((name) => {
    const sql = readFileSync(join(MIGRATIONS_DIR, name), 'utf8');
    return { name, sql, checksum: checksum(sql) };
  });
}

async function connect(url: string): Promise<Client> {
  configureLocalDatabase(url);
  const client = new Client({ connectionString: url });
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
  try {
    return await fn();
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]);
  }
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

async function status(url: string, host: string) {
  const files = readMigrationFiles();
  const client = await connect(url);
  try {
    // Read-only transaction: status can never change the database.
    await client.query('BEGIN READ ONLY');
    console.log(`Database: ${host}`);
    if (!(await historyTableExists(client))) {
      const tables = await countUserTables(client);
      console.log(
        tables === 0
          ? 'No schema_migrations table and no tables: run migrate.'
          : `No schema_migrations table, but ${tables} tables exist. This database ` +
              'predates the runner: run baseline once (see docs/local-database.md).',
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
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    await client.end();
  }
}

async function migrate(url: string, host: string, options: Options) {
  const files = readMigrationFiles();
  const client = await connect(url);
  try {
    await withLock(client, async () => {
      if (!(await historyTableExists(client))) {
        const tables = await countUserTables(client);
        if (tables > 0 && !options.replay) {
          throw new Error(
            `${host} has ${tables} tables but no schema_migrations table, so the ` +
              'runner cannot tell which migrations it already has. If its schema ' +
              'came from these migrations applied by hand (production), run ' +
              '"baseline" once instead. If every file is safe to re-run on it ' +
              '(a disposable test database), pass --replay.',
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

async function baseline(url: string, host: string, options: Options) {
  const files = readMigrationFiles();
  if (options.through && !files.some((f) => f.name === options.through)) {
    throw new Error(`--through: no migration named ${options.through}.`);
  }
  const selected = options.through
    ? files.filter((f) => f.name <= (options.through as string))
    : files;

  const client = await connect(url);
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
        `${host}: recorded ${selected.length} migration(s) as applied without running them.`,
      );
    });
  } finally {
    await client.end();
  }
}

/** Drop everything in the local `public` schema. Never allowed remotely. */
async function wipe(url: string) {
  // No --allow-remote escape hatch: dropping a remote schema is never part of
  // the local workflow.
  const host = hostFromConnectionString(url);
  if (!isLocalHost(host)) {
    throw new Error(
      `Refusing to reset "${host ?? 'unknown host'}": reset drops every table ` +
        'and only ever runs against a database on this machine. There is no ' +
        'override.',
    );
  }
  const client = await connect(url);
  try {
    await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    console.log(`${host}: dropped and recreated the public schema.`);
  } finally {
    await client.end();
  }
}

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  if (command === 'help' || command === '--help') {
    console.log('Usage: tsx scripts/db/cli.ts <status|migrate|baseline|reset>');
    return;
  }
  const url = connectionString();
  switch (command) {
    case 'status': {
      // Read-only, so no local-host guard; it still names the target.
      await status(url, hostFromConnectionString(url) ?? 'unknown host');
      return;
    }
    case 'migrate': {
      await migrate(
        url,
        assertModifiableTarget(url, options.allowRemote),
        options,
      );
      return;
    }
    case 'baseline': {
      await baseline(
        url,
        assertModifiableTarget(url, options.allowRemote),
        options,
      );
      return;
    }
    case 'reset': {
      await wipe(url);
      await migrate(url, assertModifiableTarget(url, false), {
        ...options,
        replay: false,
      });
      return;
    }
    default:
      throw new Error(`Unknown command: ${command}`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
