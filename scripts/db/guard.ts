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
export const PRODUCTION_FLAG = '--production';
export const PROTECTED_HOSTS_VARIABLE = 'PROTECTED_DB_HOSTS';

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
  /** The caller passed --production. */
  production?: boolean;
  /**
   * Refuse a protected host even with --production (reset, ci-reset): these
   * drop every table, which is never part of a deliberate production run.
   */
  neverProtected?: boolean;
}

/**
 * Read the host of a resolved connection and confirm the driver agrees.
 * `driverHost` is the host the database driver itself parsed from the same
 * URL; the check refuses when it differs from ours, so what is checked is what
 * gets connected to. Returns the host; throws with the reason otherwise.
 */
export function checkConnection(
  { url, variable }: ResolvedConnection,
  driverHost: string | null,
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
  return host;
}

/**
 * Check a resolved connection against a policy (see checkConnection for
 * `driverHost`). Returns the host; throws with the reason otherwise.
 */
export function checkTarget(
  resolved: ResolvedConnection,
  driverHost: string | null,
  policy: TargetPolicy,
): string {
  const { variable } = resolved;
  const host = checkConnection(resolved, driverHost);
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
 * The fragments in a PROTECTED_DB_HOSTS value: comma-separated, trimmed,
 * lower-cased, empty entries dropped.
 */
export function parseProtectedHosts(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((fragment) => fragment.trim().toLowerCase())
    .filter((fragment) => fragment.length > 0);
}

/** The first fragment `host` contains, case-insensitive, or null. */
export function matchProtectedHost(
  host: string,
  fragments: readonly string[],
): string | null {
  const lower = host.toLowerCase();
  return fragments.find((fragment) => lower.includes(fragment)) ?? null;
}

export type ProtectionDecision =
  | { action: 'proceed'; warning: string | null }
  | { action: 'confirm'; fragment: string }
  | { action: 'refuse'; reason: string };

/**
 * The second barrier, in front of checkTarget: may a command touch `host`
 * given the protected fragments? A protected host is refused unless the
 * command allows an override, both --allow-remote and --production were
 * passed, and a person is at the terminal (`interactive`) to type the host
 * (action "confirm"). Nothing skips the non-interactive refusal, so CI,
 * scripts and agents can never change a protected database.
 */
export function decideProtection(input: {
  host: string;
  variable: string;
  fragments: readonly string[];
  policy: TargetPolicy;
  interactive: boolean;
}): ProtectionDecision {
  const { host, variable, fragments, policy, interactive } = input;
  if (policy.readOnly) return { action: 'proceed', warning: null };

  const fragment = matchProtectedHost(host, fragments);
  if (fragment === null) {
    if (policy.production) {
      return {
        action: 'refuse',
        reason:
          `${PRODUCTION_FLAG} was passed, but "${host}" (from ${variable}) ` +
          `matches nothing in ${PROTECTED_HOSTS_VARIABLE}. Check which ` +
          `database you meant, and that ${PROTECTED_HOSTS_VARIABLE} lists it.`,
      };
    }
    const warning =
      policy.allowRemote && fragments.length === 0
        ? `warning: ${PROTECTED_HOSTS_VARIABLE} is empty, so no production ` +
          `host is protected. Add your production host to it in .env.local ` +
          '(see docs/local-database.md).'
        : null;
    return { action: 'proceed', warning };
  }

  const protectedTarget =
    `"${host}" (from ${variable}) is a protected database: it matches ` +
    `"${fragment}" in ${PROTECTED_HOSTS_VARIABLE}.`;
  if (policy.neverProtected) {
    return {
      action: 'refuse',
      reason:
        `Refusing to run: ${protectedTarget} This command drops every table ` +
        'and never runs against a protected database, with any flags.',
    };
  }
  if (!policy.production || !policy.allowRemote) {
    return {
      action: 'refuse',
      reason:
        `Refusing to modify ${protectedTarget} ${ALLOW_REMOTE_FLAG} alone is ` +
        'not enough. For a deliberate production run, type the command ' +
        `yourself in a terminal with both ${ALLOW_REMOTE_FLAG} and ` +
        `${PRODUCTION_FLAG}, and confirm by typing the host when asked.`,
    };
  }
  if (!interactive) {
    return {
      action: 'refuse',
      reason:
        `Refusing to modify ${protectedTarget} Standard input is not a ` +
        'terminal, so nobody can confirm the run. Changes to a protected ' +
        'database need a person typing the host at an interactive terminal; ' +
        'there is no flag or variable that skips this.',
    };
  }
  return { action: 'confirm', fragment };
}

/**
 * Ask for the full target host and throw unless the answer is exactly it.
 * `ask` prints the question and resolves with the line typed, so tests drive
 * it without a terminal.
 */
export async function confirmProductionHost(
  host: string,
  ask: (question: string) => Promise<string>,
): Promise<void> {
  const answer = await ask(
    `You are about to change the protected database "${host}".\n` +
      'Type the full host to continue: ',
  );
  if (answer !== host) {
    throw new Error(
      `Confirmation did not match "${host}". Nothing was changed.`,
    );
  }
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
