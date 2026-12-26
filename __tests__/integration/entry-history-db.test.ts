/**
 * @jest-environment node
 */
/**
 * The history of an entry, read from a real Postgres through the same Neon
 * driver and local proxy the app uses. Opt-in, and only ever against this
 * machine:
 *
 *   ENTRY_CHANGES_DB_TEST=1 pnpm exec jest __tests__/integration/entry-history-db.test.ts
 *
 * with POSTGRES_URL and POSTGRES_URL_NON_POOLING (both required, both local)
 * and LOCAL_NEON_PROXY_PORT pointing at a throwaway local database
 * (docs/local-database.md). Each run uses fresh random user ids and deletes
 * only their rows afterwards.
 */
import { randomUUID } from 'node:crypto';

import { neonConfig } from '@neondatabase/serverless';

import { getPool, withClient } from '@/lib/db';
import { isLocalConnectionString } from '@/lib/db-host.mjs';
import { configureLocalDatabase } from '@/lib/db-local';
import { readEntryHistory } from '@/lib/entries/history';
import {
  insertEntry,
  promoteCapture,
  updateEntryById,
  type EntryInput,
} from '@/lib/entries/repo';

/*
 * Both variables must be set and local: `withClient` connects through one
 * and the app's pool through the other, so one local and one remote would
 * split the test across two databases and write to the remote one.
 */
const pooled = process.env.POSTGRES_URL;
const url = process.env.POSTGRES_URL_NON_POOLING;
const enabled =
  process.env.ENTRY_CHANGES_DB_TEST === '1' &&
  pooled !== undefined &&
  url !== undefined &&
  isLocalConnectionString(pooled) &&
  isLocalConnectionString(url);
const describeDb = enabled ? describe : describe.skip;

const USER = `entry-history-it-${randomUUID()}`;
const OTHER_USER = `entry-history-it-${randomUUID()}`;

const SENT = '{"comercio":"Bar Luna"}';
const ENTRY: EntryInput = {
  fecha: '2026-12-26T12:05:00.000Z',
  tipo: 'Ocio',
  accion: 'Gasto',
  que: 'Bares',
  plataforma_pago: 'Revolut',
  cantidad: 12.5,
  detalle2: 'Bar Luna',
  tags: ['viaje'],
  origen: 'agente_revisar:n',
};

describeDb('the history of an entry on a real database', () => {
  beforeAll(() => {
    configureLocalDatabase(url);
    // Node's own WebSocket; jest's node environment does not expose it.
    neonConfig.webSocketConstructor ??= globalThis.WebSocket;
  });

  afterEach(async () => {
    await withClient(async (client) => {
      for (const table of ['finance_entries', 'entry_changes']) {
        await client.query(
          `DELETE FROM ${table} WHERE user_id = ANY($1::text[])`,
          [[USER, OTHER_USER]],
        );
      }
    });
  });

  afterAll(async () => {
    await getPool().end();
  });

  it('gives the lines of the entry, oldest first', async () => {
    const id = await insertEntry(ENTRY, USER, {
      via: 'agent',
      key: { id: randomUUID(), name: 'Atlas' },
      sent: SENT,
    });
    // Another entry of the same user, whose line must not be in the answer.
    await insertEntry(ENTRY, USER, { via: 'app' });
    // At 0 € it keeps waiting, so the confirmation comes on its own.
    await updateEntryById(id, { ...ENTRY, cantidad: 0 }, USER, { via: 'app' });
    await withClient(async (client) => {
      await client.query(
        'UPDATE finance_entries SET cantidad = 9 WHERE id = $1',
        [id],
      );
    });
    expect(await promoteCapture(id, USER, { via: 'app' })).toBe(true);

    const history = await readEntryHistory(id, USER);

    expect(history?.created_at).toEqual(expect.stringMatching(/^\d{4}-.*Z$/));
    expect(history?.lines).toMatchObject([
      {
        action: 'created',
        via: 'agent',
        actor_name: 'Atlas',
        before: null,
        after: { cantidad: 12.5, tags: ['viaje'], origen: 'agente_revisar:n' },
        sent: SENT,
      },
      {
        action: 'changed',
        via: 'app',
        actor_name: null,
        before: { cantidad: 12.5 },
        after: { cantidad: 0 },
        sent: null,
      },
      {
        action: 'confirmed',
        before: { origen: 'agente_revisar:n' },
        after: { origen: 'agente' },
      },
    ]);
    for (const line of history?.lines ?? []) {
      expect(line).toMatchObject({
        id: expect.any(String),
        created_at: expect.stringMatching(/^\d{4}-.*Z$/),
      });
      expect(line).not.toHaveProperty('api_key_id');
    }
  });

  it('gives an entry from before the history its date and no lines', async () => {
    const id = randomUUID();
    await withClient(async (client) => {
      await client.query(
        `INSERT INTO finance_entries (
           id, fecha, tipo, accion, que, plataforma_pago, cantidad, user_id,
           created_at
         ) VALUES ($1, now(), 'Ocio', 'Gasto', 'Bares', 'Revolut', 12, $2,
                   '2026-11-12T10:00:00Z')`,
        [id, USER],
      );
    });

    expect(await readEntryHistory(id, USER)).toEqual({
      created_at: '2026-11-12T10:00:00.000Z',
      lines: [],
    });
  });

  it('gives nothing for the entry of another user', async () => {
    const id = await insertEntry(ENTRY, OTHER_USER, { via: 'app' });

    expect(await readEntryHistory(id, USER)).toBeNull();
    expect(await readEntryHistory(randomUUID(), USER)).toBeNull();
  });
});
