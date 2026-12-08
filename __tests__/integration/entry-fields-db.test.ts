/**
 * @jest-environment node
 */
/**
 * Tags and the dato of an entry against a real Postgres, through the same
 * Neon driver and local proxy the app uses. Opt-in, and only ever against
 * this machine:
 *
 *   ENTRY_FIELDS_DB_TEST=1 pnpm exec jest __tests__/integration/entry-fields-db.test.ts
 *
 * with POSTGRES_URL and POSTGRES_URL_NON_POOLING (both required, both local)
 * and LOCAL_NEON_PROXY_PORT pointing at a throwaway local database
 * (docs/local-database.md). Each run uses a fresh random user id and deletes
 * only that user's rows afterwards.
 */
import { randomUUID } from 'node:crypto';

import { neonConfig } from '@neondatabase/serverless';
import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';

import { POST as duplicate } from '@/app/api/entries/[id]/duplicate/route';
import { withClient } from '@/lib/db';
import { isLocalConnectionString } from '@/lib/db-host.mjs';
import { configureLocalDatabase } from '@/lib/db-local';
import {
  findEntries,
  insertEntry,
  updateEntryById,
  type EntryInput,
} from '@/lib/entries/repo';

jest.mock('next-auth');

/*
 * Both variables must be set and local: `withClient` connects through one
 * and the app's pool through the other, so one local and one remote would
 * split the test across two databases and write to the remote one.
 */
const pooled = process.env.POSTGRES_URL;
const url = process.env.POSTGRES_URL_NON_POOLING;
const enabled =
  process.env.ENTRY_FIELDS_DB_TEST === '1' &&
  pooled !== undefined &&
  url !== undefined &&
  isLocalConnectionString(pooled) &&
  isLocalConnectionString(url);
const describeDb = enabled ? describe : describe.skip;

const sessionMock = getServerSession as jest.MockedFunction<
  typeof getServerSession
>;

const USER = `entry-fields-it-${randomUUID()}`;

const BASE: EntryInput = {
  fecha: '2026-12-08T10:00:00.000Z',
  tipo: 'Transporte',
  accion: 'Gasto',
  que: 'Gasolina',
  plataforma_pago: 'Revolut',
  cantidad: 40,
};

interface StoredFields {
  tags: string[];
  dato_valor: string | null;
  dato_unidad: string | null;
}

async function stored(id: string): Promise<StoredFields> {
  return withClient(async (client) => {
    const result = await client.query(
      `SELECT tags, dato_valor, dato_unidad
         FROM finance_entries WHERE id = $1 AND user_id = $2`,
      [id, USER],
    );
    return result.rows[0] as StoredFields;
  });
}

async function cleanUp() {
  await withClient(async (client) => {
    await client.query('DELETE FROM finance_entries WHERE user_id = $1', [
      USER,
    ]);
  });
}

describeDb('entry tags and dato on a real database', () => {
  beforeAll(() => {
    configureLocalDatabase(url);
    // Node's own WebSocket; jest's node environment does not expose it.
    neonConfig.webSocketConstructor ??= globalThis.WebSocket;
  });

  afterEach(cleanUp);

  it('stores a new tag in the spelling the user already has', async () => {
    const first = await insertEntry(
      { ...BASE, tags: ['Viaje Amsterdam'] },
      USER,
    );
    const second = await insertEntry(
      { ...BASE, tags: ['viaje amsterdam'] },
      USER,
    );

    expect((await stored(first)).tags).toEqual(['Viaje Amsterdam']);
    expect((await stored(second)).tags).toEqual(['Viaje Amsterdam']);
  });

  it('keeps the stored tags and dato when an update leaves them out', async () => {
    const id = await insertEntry(
      { ...BASE, tags: ['GSX'], dato_valor: 172, dato_unidad: 'km' },
      USER,
    );

    await updateEntryById(id, { ...BASE, cantidad: 45 }, USER);

    expect(await stored(id)).toEqual({
      tags: ['GSX'],
      dato_valor: '172',
      dato_unidad: 'km',
    });
  });

  it('clears tags and dato when an update sends an empty list and nulls', async () => {
    const id = await insertEntry(
      { ...BASE, tags: ['GSX'], dato_valor: 172, dato_unidad: 'km' },
      USER,
    );

    await updateEntryById(
      id,
      { ...BASE, tags: [], dato_valor: null, dato_unidad: null },
      USER,
    );

    expect(await stored(id)).toEqual({
      tags: [],
      dato_valor: null,
      dato_unidad: null,
    });
  });

  it('finds only the entries with a tag', async () => {
    const tagged = await insertEntry({ ...BASE, tags: ['GSX'] }, USER);
    await insertEntry({ ...BASE, tags: ['Viaje'] }, USER);
    await insertEntry(BASE, USER);

    const result = await findEntries(
      { tag: 'GSX', page: 1, itemsPerPage: 10 },
      USER,
    );

    expect(result.total).toBe(1);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({ id: tagged, tags: ['GSX'] });
  });

  it('copies tags and dato when duplicating an entry', async () => {
    sessionMock.mockResolvedValue({ user: { id: USER } } as never);
    const id = await insertEntry(
      {
        ...BASE,
        tags: ['GSX', 'Viaje'],
        dato_valor: 365.573,
        dato_unidad: 'kWh',
      },
      USER,
    );

    const response = await duplicate(
      new NextRequest(`http://localhost/api/entries/${id}/duplicate`, {
        method: 'POST',
      }),
      { params: Promise.resolve({ id }) },
    );
    const copy = (await response.json()) as { id: string };

    expect(response.status).toBe(200);
    expect(copy.id).not.toBe(id);
    expect(await stored(copy.id)).toEqual({
      tags: ['GSX', 'Viaje'],
      dato_valor: '365.573',
      dato_unidad: 'kWh',
    });
  });
});
