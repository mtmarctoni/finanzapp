/**
 * The start of every test on a real Postgres. It goes through the same Neon
 * driver and local proxy as the app.
 *
 *   pnpm db:start && pnpm db:migrate && pnpm test:db
 *
 * Without DB_TEST=1 these tests are skipped, so `pnpm test` needs no database.
 */
import { neonConfig } from '@neondatabase/serverless';

import { getPool, withClient } from '@/lib/db';
import { requireLocalDatabase } from '@/lib/db-local';

/**
 * A group of tests on the local database, with the ids of its invented users.
 * They are in the table `users` while the tests run, because an entry belongs to
 * a user. Each test removes the rows that it made.
 */
export function describeDb(
  name: string,
  users: readonly string[],
  tests: () => void,
): void {
  const wanted = process.env.DB_TEST === '1';
  // Not in beforeAll: Jest would still run afterAll, and that connects.
  if (wanted) requireLocalDatabase();
  // Most calls of the app open a connection of their own. Through the local
  // proxy that takes 0.1 seconds, or 0.2 on GitHub, and one test makes many.
  jest.setTimeout(20_000);
  const group = wanted ? describe : describe.skip;
  group(name, () => {
    beforeAll(async () => {
      // Node's own WebSocket; jest's node environment does not expose it.
      neonConfig.webSocketConstructor ??= globalThis.WebSocket;
      await withClient(
        async (client) =>
          await client.query(
            `INSERT INTO users (id, name, email)
             SELECT id, id, id || '@example.com' FROM unnest($1::text[]) AS id`,
            [users],
          ),
      );
    });

    tests();

    afterAll(async () => {
      await withClient(
        async (client) =>
          await client.query('DELETE FROM users WHERE id = ANY($1::text[])', [
            users,
          ]),
      );
      // An idle connection keeps Jest from ending.
      await getPool().end();
    });
  });
}
