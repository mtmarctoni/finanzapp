/**
 * Decides whether a database script may touch the database it was pointed
 * at. Pure, so every rule is unit tested (__tests__/scripts/db-guard.test.ts);
 * scripts/db/target.ts applies it to the real environment and driver.
 */
import {
  isLocalHost,
  isPoolerHost,
  parseConnectionHost,
} from '../../lib/db-host.mjs';

export const ALLOW_REMOTE_FLAG = '--allow-remote';

export interface ResolvedConnection {
  url: string;
  /** The environment variable the URL came from, for messages. */
  variable: string;
}

/**
 * The first of `variables` that is set and non-empty. An empty `FOO=` line in
 * an env file falls through to the next variable.
 */
export function resolveConnection(
  env: Record<string, string | undefined>,
  variables: readonly string[],
): ResolvedConnection {
  for (const variable of variables) {
    const url = env[variable];
    if (url) return { url, variable };
  }
  throw new Error(
    `Set ${variables.join(' or ')}. For local work see docs/local-database.md.`,
  );
}

export interface TargetPolicy {
  /**
   * The command never writes (status). Only the parsing and driver-agreement
   * checks apply.
   */
  readOnly?: boolean;
  /** The caller passed --allow-remote. */
  allowRemote: boolean;
  /** Never allow a remote host, whatever the flags. */
  localOnly?: boolean;
  /**
   * Refuse a Neon pooled endpoint. Commands that hold a session-level
   * advisory lock need a direct connection: through PgBouncer the lock and
   * the unlock can land on different server connections.
   */
  rejectPooler?: boolean;
}

/**
 * Check a resolved connection against a policy. `driverHost` is the host the
 * database driver itself parsed from the same URL; the check refuses when it
 * differs from ours, so what is checked is what gets connected to. Returns the
 * host; throws with the reason otherwise.
 */
export function checkTarget(
  { url, variable }: ResolvedConnection,
  driverHost: string | null,
  policy: TargetPolicy,
): string {
  const parsed = parseConnectionHost(url);
  if (parsed.host === null) {
    throw new Error(`Refusing to use ${variable}: ${parsed.problem}.`);
  }
  const host = parsed.host;
  if ((driverHost ?? '').toLowerCase() !== host) {
    throw new Error(
      `Refusing to use ${variable}: it names "${host}" but the driver would ` +
        `connect to "${driverHost ?? 'nothing'}".`,
    );
  }

  if (policy.readOnly) return host;

  const local = isLocalHost(host);
  if (!local && policy.localOnly) {
    throw new Error(
      `Refusing to run against "${host}" (from ${variable}): this command ` +
        'only ever runs against a database on this machine. There is no ' +
        'override.',
    );
  }
  if (!local && !policy.allowRemote) {
    throw new Error(
      `Refusing to modify the database at "${host}" (from ${variable}): it is ` +
        'not on this machine. These commands default to local databases so ' +
        'that a production connection string left in .env.local cannot be ' +
        `changed by accident. If you really mean to change "${host}", run the ` +
        `command again with ${ALLOW_REMOTE_FLAG}.`,
    );
  }
  if (local && policy.allowRemote) {
    throw new Error(
      `${ALLOW_REMOTE_FLAG} was passed, but ${variable} points at "${host}" on ` +
        'this machine. Stopping so that the database you meant is not ' +
        `silently replaced: check ${variable}, or drop the flag.`,
    );
  }
  if (policy.rejectPooler && isPoolerHost(host)) {
    throw new Error(
      `Refusing to use the pooled endpoint "${host}" (from ${variable}): ` +
        'migrations hold a session lock, which does not survive connection ' +
        'pooling. Use the direct connection string (POSTGRES_URL_NON_POOLING, ' +
        'host without "-pooler").',
    );
  }
  return host;
}

/**
 * The CI-only commands run only inside GitHub Actions, which sets both
 * variables. This keeps a stray flag on a laptop from reaching them.
 */
export function assertCiEnvironment(env: Record<string, string | undefined>) {
  if (env.CI !== 'true' || env.GITHUB_ACTIONS !== 'true') {
    throw new Error(
      'This command only runs in GitHub Actions CI (CI=true and ' +
        'GITHUB_ACTIONS=true). Locally, use "reset".',
    );
  }
}
