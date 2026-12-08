/**
 * Resolve and check the database a script is about to use, before it
 * connects. Shared by scripts/db/cli.ts, scripts/seed-db.ts and
 * scripts/reset-test-user-data.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseEnv } from 'node:util';

import { Client } from '@neondatabase/serverless';

import { configureLocalDatabase } from '../../lib/db-local';

import {
  checkConnection,
  checkTarget,
  confirmProductionHost,
  decideProtection,
  parseProtectedHosts,
  PROTECTED_HOSTS_VARIABLE,
  resolveConnection,
  type ResolvedConnection,
  type TargetPolicy,
} from './guard';

export interface Target extends ResolvedConnection {
  host: string;
}

/**
 * The host the Neon driver will connect to for this URL. It parses the URL
 * with its own bundled pg parser, which honours `?host=` overrides; asking it
 * directly is what keeps the guard and the connection in agreement.
 */
function driverHost(url: string): string | null {
  try {
    const client = new Client({ connectionString: url }) as unknown as {
      host?: string;
    };
    return client.host ?? null;
  } catch {
    return null;
  }
}

/**
 * PROTECTED_DB_HOSTS from the environment and from .env.local, combined.
 * Reading the file here as well means the protection holds when a script is
 * started without --env-file (a copied `pnpm tsx ...` line, `reset:test`),
 * and a different or empty value in the shell cannot remove a fragment the
 * file lists.
 */
function protectedFragments(): string[] {
  let fromFile: string | undefined;
  try {
    const text = readFileSync(join(process.cwd(), '.env.local'), 'utf8');
    fromFile = parseEnv(text)[PROTECTED_HOSTS_VARIABLE];
  } catch {
    // No .env.local: the environment alone decides.
  }
  return [
    ...new Set([
      ...parseProtectedHosts(process.env[PROTECTED_HOSTS_VARIABLE]),
      ...parseProtectedHosts(fromFile),
    ]),
  ];
}

async function askOnTerminal(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await rl.question(question);
  } catch {
    // Ctrl+C, Ctrl+D or end of input: no answer, so the confirmation fails.
    return '';
  } finally {
    rl.close();
  }
}

/**
 * Pick the connection string from the first set variable, check it against
 * PROTECTED_DB_HOSTS and `policy`, ask for confirmation on a deliberate
 * production run, print which database is targeted and why, and route the
 * driver through the local proxy when it is local. Throws before anything
 * connects.
 */
export async function resolveTarget(
  variables: readonly string[],
  policy: TargetPolicy,
): Promise<Target> {
  const resolved = resolveConnection(process.env, variables);
  const resolvedDriverHost = driverHost(resolved.url);
  const decision = decideProtection({
    host: checkConnection(resolved, resolvedDriverHost),
    variable: resolved.variable,
    fragments: protectedFragments(),
    policy,
    // isTTY is typed boolean but is undefined when stdin is not a terminal.
    // oxlint-disable-next-line typescript/no-unnecessary-boolean-literal-compare
    interactive: process.stdin.isTTY === true,
  });
  if (decision.action === 'refuse') throw new Error(decision.reason);
  const host = checkTarget(resolved, resolvedDriverHost, policy);
  console.log(`Target: ${host} (from ${resolved.variable})`);
  if (decision.action === 'proceed' && decision.warning) {
    console.warn(decision.warning);
  }
  if (decision.action === 'confirm') {
    await confirmProductionHost(host, askOnTerminal);
  }
  configureLocalDatabase(resolved.url);
  return { ...resolved, host };
}
