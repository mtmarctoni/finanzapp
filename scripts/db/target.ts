/**
 * Resolve and check the database a script is about to use, before it
 * connects. Shared by scripts/db/cli.ts, scripts/seed-db.ts and
 * scripts/reset-test-user-data.ts.
 */
import { Client } from '@neondatabase/serverless';

import { configureLocalDatabase } from '../../lib/db-local';

import {
  checkTarget,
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
 * Pick the connection string from the first set variable, check it against
 * `policy`, print which database is targeted and why, and route the driver
 * through the local proxy when it is local. Throws before anything connects.
 */
export function resolveTarget(
  variables: readonly string[],
  policy: TargetPolicy,
): Target {
  const resolved = resolveConnection(process.env, variables);
  const host = checkTarget(resolved, driverHost(resolved.url), policy);
  console.log(`Target: ${host} (from ${resolved.variable})`);
  configureLocalDatabase(resolved.url);
  return { ...resolved, host };
}
