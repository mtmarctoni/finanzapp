/**
 * Local-database support for the Neon serverless driver.
 *
 * `@vercel/postgres` sits on `@neondatabase/serverless`, which never opens a
 * plain TCP connection: queries go over WebSocket (`Client`, `Pool`) or HTTP
 * (`pool.sql`, the `sql` export). A stock Postgres container speaks neither, so
 * local work runs the `neon-proxy` service from `docker-compose.yml`, which
 * accepts both on one port and forwards to the `db` container.
 *
 * `configureLocalDatabase` points the driver at that proxy, and only when the
 * connection string names a local host. Against Neon it returns without
 * touching anything, so production keeps the driver's defaults.
 */
import { neonConfig } from '@neondatabase/serverless';

import { isLocalConnectionString } from '@/lib/db-host.mjs';

const DEFAULT_PROXY_PORT = '4444';

/**
 * Route the Neon driver through the local proxy when `connectionString`
 * targets this machine. Returns whether it did, so callers can log it.
 *
 * The settings live on a process-wide singleton, so one call before the first
 * query covers every `createClient`, `createPool` and `sql` in the process.
 */
export function configureLocalDatabase(
  connectionString: string | undefined = process.env.POSTGRES_URL,
  proxyPort: string = process.env.LOCAL_NEON_PROXY_PORT ?? DEFAULT_PROXY_PORT,
): boolean {
  if (!connectionString || !isLocalConnectionString(connectionString)) {
    return false;
  }
  neonConfig.wsProxy = (host) => `${host}:${proxyPort}/v2`;
  neonConfig.useSecureWebSocket = false;
  neonConfig.pipelineTLS = false;
  neonConfig.pipelineConnect = false;
  neonConfig.fetchEndpoint = (host) => `http://${host}:${proxyPort}/sql`;
  return true;
}

/**
 * For scripts and tests that write invented rows: throws unless both variables
 * name the database on this computer. `withClient` connects through one and the
 * pool of the app through the other, so one remote address would be enough to
 * write there.
 */
export function requireLocalDatabase(): void {
  for (const variable of ['POSTGRES_URL', 'POSTGRES_URL_NON_POOLING']) {
    if (!configureLocalDatabase(process.env[variable] ?? '')) {
      throw new Error(
        `${variable} is not the database on this computer. This command ` +
          'writes invented rows, so it runs on no other one. See ' +
          'docs/local-database.md.',
      );
    }
  }
}
