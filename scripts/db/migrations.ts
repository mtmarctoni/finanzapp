/**
 * Pure logic for the migration runner in scripts/db/cli.ts: which files are
 * migrations, in what order they run, which are pending, and whether a
 * connection string is allowed to be modified. Nothing here touches a
 * database, so all of it is unit tested (__tests__/scripts/db-migrations.test.ts).
 */
import { createHash } from 'node:crypto';

import { hostFromConnectionString, isLocalHost } from '../../lib/db-host';

/**
 * `YYYYMMDD_snake_case.sql`. The date prefix gives the run order; the
 * all-zero date is reserved for the initial schema, which must run first.
 */
const MIGRATION_FILE_PATTERN = /^\d{8}_[a-z0-9_]+\.sql$/;

export interface MigrationFile {
  name: string;
  sql: string;
  checksum: string;
}

export interface AppliedMigration {
  name: string;
  checksum: string;
}

export interface MigrationPlan {
  /** Files not yet recorded, in the order they will run. */
  pending: MigrationFile[];
  /** Recorded migrations whose file no longer exists. */
  missingFiles: string[];
  /** Recorded migrations whose file content changed after it was applied. */
  changedFiles: string[];
  /**
   * Pending files that sort before the newest applied one, usually a branch
   * merged after a later migration already ran. They still run, in order.
   */
  outOfOrder: string[];
}

export function checksum(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

/**
 * Pick migration files out of a directory listing and sort them into run
 * order. Throws on a `.sql` file that does not follow the naming pattern, so
 * a typo cannot silently drop a migration from the run.
 */
export function selectMigrationFiles(fileNames: readonly string[]): string[] {
  const sqlFiles = fileNames.filter((name) => name.endsWith('.sql'));
  const invalid = sqlFiles.filter((name) => !MIGRATION_FILE_PATTERN.test(name));
  if (invalid.length > 0) {
    throw new Error(
      `Migration file names must look like YYYYMMDD_snake_case.sql: ${invalid.join(', ')}`,
    );
  }
  // Plain code-unit comparison, not localeCompare: the order must not depend
  // on the machine's locale.
  return [...sqlFiles].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function planMigrations(
  files: readonly MigrationFile[],
  applied: readonly AppliedMigration[],
): MigrationPlan {
  const appliedByName = new Map(applied.map((m) => [m.name, m]));
  const fileNames = new Set(files.map((f) => f.name));

  const pending = files.filter((f) => !appliedByName.has(f.name));
  const changedFiles = files
    .filter((f) => {
      const record = appliedByName.get(f.name);
      return record !== undefined && record.checksum !== f.checksum;
    })
    .map((f) => f.name);
  const missingFiles = applied
    .map((m) => m.name)
    .filter((name) => !fileNames.has(name))
    .sort();

  const newestApplied = applied
    .map((m) => m.name)
    .filter((name) => fileNames.has(name))
    .sort()
    .at(-1);
  const outOfOrder =
    newestApplied === undefined
      ? []
      : pending.filter((f) => f.name < newestApplied).map((f) => f.name);

  return { pending, missingFiles, changedFiles, outOfOrder };
}

/**
 * Strip SQL comments so keyword checks do not trip over prose. Good enough
 * for the statements migrations use; it does not try to parse string
 * literals or dollar quoting.
 */
function stripComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
}

/**
 * Statements that cannot run inside the transaction the runner wraps around
 * every file. Returns a reason per problem; empty means the file is fine.
 */
export function findTransactionConflicts(sql: string): string[] {
  const code = stripComments(sql);
  const problems: string[] = [];
  if (/\bCONCURRENTLY\b/i.test(code)) {
    problems.push(
      'uses CONCURRENTLY, which Postgres refuses inside a transaction',
    );
  }
  if (/^\s*(BEGIN|COMMIT|ROLLBACK|START\s+TRANSACTION)\b/im.test(code)) {
    problems.push(
      'controls its own transaction; the runner already wraps each file in one',
    );
  }
  if (/^\s*VACUUM\b/im.test(code)) {
    problems.push('uses VACUUM, which cannot run inside a transaction');
  }
  return problems;
}

export const ALLOW_REMOTE_FLAG = '--allow-remote';

/**
 * Refuse to modify a database that is not on this machine unless the caller
 * passed `--allow-remote`. Returns the host on success; throws with the reason
 * otherwise.
 */
export function assertModifiableTarget(
  connectionString: string,
  allowRemote: boolean,
): string {
  const host = hostFromConnectionString(connectionString);
  if (host === null) {
    throw new Error(
      'Could not read a host from the connection string, so it cannot be ' +
        'confirmed to be local. Refusing to run.',
    );
  }
  if (isLocalHost(host) || allowRemote) return host;
  throw new Error(
    `Refusing to modify the database at "${host}": it is not on this machine. ` +
      'These commands default to local databases so that a production ' +
      'connection string left in .env.local cannot be changed by accident. ' +
      `If you really mean to change "${host}", run the command again with ` +
      `${ALLOW_REMOTE_FLAG}.`,
  );
}
