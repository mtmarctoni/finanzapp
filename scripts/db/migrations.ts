/**
 * Pure logic for the migration runner in scripts/db/cli.ts: which files are
 * migrations, in what order they run, and which are pending. Nothing here
 * touches a database, so all of it is unit tested
 * (__tests__/scripts/db-migrations.test.ts). Target checks live in guard.ts.
 */
import { createHash } from 'node:crypto';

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
  return [...sqlFiles].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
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
    .toSorted();

  const newestApplied = applied
    .map((m) => m.name)
    .filter((name) => fileNames.has(name))
    .toSorted()
    .at(-1);
  const outOfOrder =
    newestApplied === undefined
      ? []
      : pending.filter((f) => f.name < newestApplied).map((f) => f.name);

  return { pending, missingFiles, changedFiles, outOfOrder };
}

/**
 * Strip comments and dollar-quoted bodies (`DO $$ ... $$`, function bodies)
 * so keyword checks only see top-level statements: a PL/pgSQL block's own
 * BEGIN ... END is not transaction control. Good enough for the statements
 * migrations use; it does not try to parse ordinary string literals.
 */
function topLevelCode(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\$([A-Za-z_][A-Za-z0-9_]*)?\$[\s\S]*?\$\1\$/g, ' ');
}

/**
 * Statements that cannot run inside the transaction the runner wraps around
 * every file. Returns a reason per problem; empty means the file is fine.
 */
export function findTransactionConflicts(sql: string): string[] {
  const code = topLevelCode(sql);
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
