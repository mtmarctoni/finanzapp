/**
 * @jest-environment node
 */
/**
 * Every write of an entry and the line it leaves in `entry_changes`, against a
 * real Postgres, through the same Neon driver and local proxy the app uses.
 * Opt-in, and only ever against this machine:
 *
 *   ENTRY_CHANGES_DB_TEST=1 pnpm exec jest __tests__/integration/entry-changes-db.test.ts
 *
 * with POSTGRES_URL and POSTGRES_URL_NON_POOLING (both required, both local)
 * and LOCAL_NEON_PROXY_PORT pointing at a throwaway local database
 * (docs/local-database.md). Each run uses fresh random user ids and deletes
 * only their rows afterwards.
 */
import { randomUUID } from 'node:crypto';

import { neonConfig } from '@neondatabase/serverless';
import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';

import { POST as duplicate } from '@/app/api/entries/[id]/duplicate/route';
import { POST as createEntries } from '@/app/api/v1/entries/route';
import { createFinanceEntryTool } from '@/lib/ai/tools';
import { createApiKey } from '@/lib/api-keys';
import { withClient } from '@/lib/db';
import { isLocalConnectionString } from '@/lib/db-host.mjs';
import { configureLocalDatabase } from '@/lib/db-local';
import type { Author } from '@/lib/entries/author';
import {
  deleteEntriesByIds,
  duplicateEntryById,
  insertEntry,
  insertEntryRows,
  promoteCapture,
  updateEntryById,
  type EntryInput,
} from '@/lib/entries/repo';
import {
  createRecurringRecord,
  generateFinanceEntries,
} from '@/lib/recurringActions';

// Automock: the auth route also needs next-auth's default export.
jest.mock('next-auth');
jest.mock('ai', () => ({ tool: <T>(config: T) => config }));

const sessionMock = getServerSession as jest.MockedFunction<
  typeof getServerSession
>;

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

const USER = `entry-changes-it-${randomUUID()}`;
const OTHER_USER = `entry-changes-it-${randomUUID()}`;

const APP: Author = { via: 'app' };
const ATLAS_KEY = { id: randomUUID(), name: 'Atlas' };
const ATLAS: Author = {
  via: 'agent',
  key: ATLAS_KEY,
  sent: '{"importe":12,"comercio":"Bar Luna"}',
};

const BASE: EntryInput = {
  fecha: '2026-12-26T12:05:00.000Z',
  tipo: 'Ocio',
  accion: 'Gasto',
  que: 'Bares',
  plataforma_pago: 'Revolut',
  cantidad: 12,
  detalle2: 'Bar Luna',
};
/** What the form sends: every field, also the empty ones. */
const FORM: EntryInput = {
  ...BASE,
  detalle1: '',
  quien: 'Yo',
  tags: [],
  dato_valor: null,
  dato_unidad: null,
};

interface Line {
  entry_id: string | null;
  action: string;
  via: string;
  actor_name: string | null;
  api_key_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  sent: string | null;
  reason: string | null;
}

/** The lines of a user, oldest first. */
async function lines(userId = USER): Promise<Line[]> {
  return await withClient(async (client) => {
    const result = await client.query(
      `SELECT entry_id, action, via, actor_name, api_key_id, before, after,
              sent, reason
         FROM entry_changes WHERE user_id = $1 ORDER BY id`,
      [userId],
    );
    return result.rows as Line[];
  });
}

/** The row as Postgres writes it into a line. */
async function stored(id: string): Promise<Record<string, unknown> | null> {
  return await withClient(async (client) => {
    const result = await client.query(
      `SELECT to_jsonb(e) - 'updated_at' AS entry
         FROM finance_entries e WHERE id = $1`,
      [id],
    );
    const row = (result.rows as { entry: Record<string, unknown> }[]).at(0);
    return row?.entry ?? null;
  });
}

async function cleanUp() {
  await withClient(async (client) => {
    for (const table of [
      'finance_entries',
      'entry_changes',
      'recurring_records',
      'api_keys',
    ]) {
      await client.query(
        `DELETE FROM ${table} WHERE user_id = ANY($1::text[])`,
        [[USER, OTHER_USER]],
      );
    }
    await client.query('DELETE FROM users WHERE id = $1', [USER]);
  });
}

/** Wait until `count` connections wait for a lock, for at most 5 seconds. */
async function untilWaiting(count: number) {
  await withClient(async (client) => {
    for (let i = 0; i < 100; i++) {
      const result = await client.query(
        `SELECT COUNT(*)::int AS count FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND query LIKE '%entry_changes%'
            AND pid <> pg_backend_pid() AND datname = current_database()`,
      );
      if (result.rows[0].count >= count) return;
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });
    }
    throw new Error('the changes never waited for the row');
  });
}

describeDb('the line of each write on a real database', () => {
  beforeAll(() => {
    configureLocalDatabase(url);
    // Node's own WebSocket; jest's node environment does not expose it.
    neonConfig.webSocketConstructor ??= globalThis.WebSocket;
  });

  afterEach(cleanUp);

  it('a save leaves one line with the whole entry', async () => {
    const id = await insertEntry({ ...FORM, tags: ['viaje'] }, USER, APP);
    const after = await stored(id);
    expect(after).toMatchObject({ que: 'Bares', tags: ['viaje'] });
    expect(after).not.toHaveProperty('updated_at');
    expect(await lines()).toEqual([
      {
        entry_id: id,
        action: 'created',
        via: 'app',
        actor_name: null,
        api_key_id: null,
        before: null,
        after,
        sent: null,
        reason: null,
      },
    ]);
  });

  it("an agent's save keeps its name, its key and its text", async () => {
    await insertEntry(BASE, USER, ATLAS);
    expect(await lines()).toMatchObject([
      {
        action: 'created',
        via: 'agent',
        actor_name: 'Atlas',
        api_key_id: ATLAS_KEY.id,
        sent: '{"importe":12,"comercio":"Bar Luna"}',
      },
    ]);
  });

  it('several entries at once leave a line each', async () => {
    const rows = await insertEntryRows(
      [3, 1, 2].map((cantidad) => ({
        fecha: BASE.fecha,
        tipo: BASE.tipo,
        accion: BASE.accion,
        que: BASE.que,
        plataforma_pago: BASE.plataforma_pago,
        cantidad,
        detalle1: '',
        detalle2: null,
        quien: 'Yo',
        tags: [],
        dato_valor: null,
        dato_unidad: null,
      })),
      USER,
      { via: 'recurring' },
    );
    expect(rows.map((row) => Number(row.cantidad))).toEqual([3, 1, 2]);
    expect(Object.keys(rows[0])).toEqual([
      'id',
      'fecha',
      'tipo',
      'accion',
      'que',
      'plataforma_pago',
      'cantidad',
      'detalle1',
      'detalle2',
      'quien',
      'tags',
      'dato_valor',
      'dato_unidad',
    ]);
    expect(rows.map((row) => row.detalle1)).toEqual(['', '', '']);

    const kept = await lines();
    expect(new Set(kept.map((line) => line.entry_id))).toEqual(
      new Set(rows.map((row) => row.id)),
    );
    expect(kept.map((line) => line.after?.detalle1)).toEqual(['', '', '']);

    expect(await insertEntryRows([], USER, APP)).toEqual([]);
    expect(await lines()).toHaveLength(3);
  });

  it('a change keeps both sides', async () => {
    const id = await insertEntry(FORM, USER, APP);
    await updateEntryById(id, { ...FORM, cantidad: 21.4 }, USER, APP);
    expect((await lines()).slice(1)).toMatchObject([
      {
        entry_id: id,
        action: 'changed',
        via: 'app',
        before: { cantidad: 12 },
        after: { cantidad: 21.4 },
      },
    ]);
  });

  it('a save without a change leaves no line', async () => {
    const same = {
      ...FORM,
      tags: ['viaje', 'roma'],
      dato_valor: 45.2,
      dato_unidad: 'L',
    };
    const id = await insertEntry(same, USER, APP);
    await updateEntryById(id, same, USER, APP);
    expect(await lines()).toHaveLength(1);
  });

  describe('an entry that waits', () => {
    const waiting = async (change: Partial<EntryInput> = {}) =>
      await insertEntry(
        { ...FORM, origen: 'agente_revisar:n', ...change },
        USER,
        ATLAS,
      );

    it('editing it is one line', async () => {
      const id = await waiting();
      await updateEntryById(id, { ...FORM, cantidad: 21.4 }, USER, APP);
      expect((await lines()).slice(1)).toMatchObject([
        {
          action: 'changed',
          before: { cantidad: 12, origen: 'agente_revisar:n' },
          after: { cantidad: 21.4, origen: 'agente' },
        },
      ]);
    });

    it('saving it unchanged confirms it', async () => {
      const id = await waiting();
      await updateEntryById(id, FORM, USER, APP);
      expect((await lines()).slice(1)).toMatchObject([
        { action: 'confirmed', via: 'app', after: { origen: 'agente' } },
      ]);
    });

    it('at 0 € it keeps waiting after an edit', async () => {
      const id = await waiting({ cantidad: 0, origen: 'agente_revisar:i' });
      await updateEntryById(
        id,
        { ...FORM, cantidad: 0, detalle1: 'Viaje a Roma' },
        USER,
        APP,
      );
      expect((await lines()).slice(1)).toMatchObject([
        {
          action: 'changed',
          before: { detalle1: null, origen: 'agente_revisar:i' },
          after: { detalle1: 'Viaje a Roma', origen: 'agente_revisar:i' },
        },
      ]);
    });

    it('confirming it leaves a line once, and only when it can be confirmed', async () => {
      const id = await waiting();
      const empty = await waiting({ cantidad: 0 });
      expect(await promoteCapture(id, OTHER_USER, APP)).toBe(false);
      expect(await promoteCapture(empty, USER, APP)).toBe(false);
      expect(await lines()).toHaveLength(2);

      expect(await promoteCapture(id, USER, APP)).toBe(true);
      expect(await promoteCapture(id, USER, APP)).toBe(false);
      expect((await lines()).slice(2)).toMatchObject([
        {
          entry_id: id,
          action: 'confirmed',
          before: { origen: 'agente_revisar:n' },
          after: { origen: 'agente' },
        },
      ]);
      expect(await lines(OTHER_USER)).toEqual([]);
    });
  });

  it('a delete keeps the entry in its line', async () => {
    const ids = [
      await insertEntry(FORM, USER, APP),
      await insertEntry({ ...FORM, cantidad: 5 }, USER, APP),
    ];
    const entries = [await stored(ids[0]), await stored(ids[1])];
    await deleteEntriesByIds(ids, USER, APP);

    const gone = (await lines()).slice(2);
    expect(gone.map((line) => line.action)).toEqual(['deleted', 'deleted']);
    for (const [index, id] of ids.entries()) {
      const line = gone.find((each) => each.entry_id === id);
      expect(line).toMatchObject({ before: entries[index], after: null });
      expect(await stored(id)).toBeNull();
    }
  });

  it('nothing happens to the entry of another user', async () => {
    const id = await insertEntry(FORM, USER, APP);
    const before = await stored(id);
    await updateEntryById(id, { ...FORM, cantidad: 1 }, OTHER_USER, APP);
    await deleteEntriesByIds([id], OTHER_USER, APP);
    expect(
      await duplicateEntryById(id, OTHER_USER, { via: 'duplicate' }),
    ).toBeNull();
    expect(await stored(id)).toEqual(before);
    expect(await lines()).toHaveLength(1);
    expect(await lines(OTHER_USER)).toEqual([]);
  });

  it('of two changes at once, the second starts where the first ended', async () => {
    const id = await insertEntry(FORM, USER, APP);
    await withClient(async (holder) => {
      await holder.query('BEGIN');
      let changes: Promise<PromiseSettledResult<void>[]> | undefined;
      try {
        await holder.query(
          'SELECT 1 FROM finance_entries WHERE id = $1 FOR UPDATE',
          [id],
        );
        changes = Promise.allSettled(
          [20, 30].map(
            async (cantidad) =>
              await updateEntryById(id, { ...FORM, cantidad }, USER, APP),
          ),
        );
        await untilWaiting(2);
      } finally {
        await holder.query('COMMIT');
        await changes;
      }
      expect((await changes).map((change) => change.status)).toEqual([
        'fulfilled',
        'fulfilled',
      ]);
    });

    const [, first, second] = await lines();
    expect(first.before?.cantidad).toBe(12);
    expect(second.before).toEqual(first.after);
    expect(second.after).toEqual(await stored(id));
  });

  it('there is no entry without its line', async () => {
    await expect(
      insertEntry(BASE, USER, {
        via: 'api',
        key: { id: 'no-uuid', name: 'Importador' },
      }),
    ).rejects.toThrow('uuid');
    const count = await withClient(
      async (client) =>
        await client.query('SELECT 1 FROM finance_entries WHERE user_id = $1', [
          USER,
        ]),
    );
    expect(count.rows).toEqual([]);
    expect(await lines()).toEqual([]);
  });

  it('half an emoji and a NUL do not stop a save', async () => {
    const half = String.raw`{"frase":"a\ud83d"}`;
    await insertEntry(BASE, USER, {
      ...ATLAS,
      sent: `${half}\0`,
    });
    expect((await lines())[0].sent).toBe(half);
  });

  it('a duplicate is a new entry with the same fields and its own line', async () => {
    const id = await insertEntry(
      {
        ...FORM,
        detalle1: 'Viaje a Roma',
        quien: 'Marta',
        tags: ['viaje'],
        dato_valor: 45.2,
        dato_unidad: 'L',
        origen: 'agente',
      },
      USER,
      ATLAS,
    );
    const copy = await duplicateEntryById(id, USER, { via: 'duplicate' });
    if (!copy) throw new Error('no copy');
    const { id: _, created_at: __, ...fields } = (await stored(id)) ?? {};
    const after = await stored(copy.id);
    expect(copy.id).not.toBe(id);
    expect(after).toMatchObject({ ...fields, origen: 'manual' });
    expect((await lines()).slice(1)).toMatchObject([
      {
        entry_id: copy.id,
        action: 'created',
        via: 'duplicate',
        actor_name: null,
        api_key_id: null,
        before: null,
        after,
        sent: null,
      },
    ]);
  });

  it('Recurrentes leaves a line for each entry of the month', async () => {
    for (const [name, dia] of [
      ['Gimnasio', 1],
      ['Luz', 15],
    ] as const) {
      await createRecurringRecord({
        name,
        accion: 'Gasto',
        tipo: 'Hogar',
        detalle1: '',
        detalle2: '',
        quien: '',
        amount: 30,
        frequency: 'monthly',
        active: true,
        dia,
        plataforma_pago: 'Transferencia',
        user_id: USER,
        tags: ['Fijo'],
        cuenta_pagos: false,
        plan_total: null,
      });
    }
    expect(await generateFinanceEntries(USER, '2026-12-01', 2026, 12)).toEqual({
      generated: 2,
    });

    const kept = await lines();
    expect(kept).toHaveLength(2);
    expect(new Set(kept.map((line) => line.after?.que))).toEqual(
      new Set(['Gimnasio', 'Luz']),
    );
    for (const line of kept) {
      expect(line).toMatchObject({
        action: 'created',
        via: 'recurring',
        actor_name: null,
        api_key_id: null,
        after: { detalle1: '', detalle2: '', quien: 'Yo', tags: ['Fijo'] },
      });
      expect(line.after).toEqual(await stored(line.entry_id ?? ''));
    }
  });

  it('the duplicate route leaves one line and answers with the whole row', async () => {
    sessionMock.mockResolvedValue({ user: { id: USER } });
    const press = async (id: string) =>
      await duplicate(
        new NextRequest(`http://localhost/api/entries/${id}/duplicate`, {
          method: 'POST',
        }),
        { params: Promise.resolve({ id }) },
      );
    const id = await insertEntry(FORM, USER, APP);
    const response = await press(id);
    const copy = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(copy).toMatchObject({
      user_id: USER,
      origen: 'manual',
      que: 'Bares',
      cantidad: '12',
      updated_at: expect.any(String),
    });
    expect((await lines()).slice(1)).toMatchObject([
      { entry_id: copy.id, action: 'created', via: 'duplicate' },
    ]);

    const missing = await press(randomUUID());
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({
      error: 'Entry not found or access denied',
    });
    expect(await lines()).toHaveLength(2);
  });

  it('the assistant leaves one line', async () => {
    const { execute } = createFinanceEntryTool(USER) as unknown as {
      execute: (input: unknown) => Promise<{ entryId: string }>;
    };
    const { entryId } = await execute({
      fecha: '2026-12-26',
      tipo: 'Ocio',
      accion: 'Gasto',
      que: 'Bares',
      plataforma_pago: 'Efectivo',
      cantidad: 8,
    });
    expect(await lines()).toMatchObject([
      {
        entry_id: entryId,
        action: 'created',
        via: 'chat',
        actor_name: null,
        api_key_id: null,
        after: await stored(entryId),
      },
    ]);
  });

  describe('POST /api/v1/entries', () => {
    const post = async (entries: Record<string, unknown>[]) => {
      await withClient(
        async (client) =>
          await client.query(
            'INSERT INTO users (id, name, email) VALUES ($1, $1, $1)',
            [USER],
          ),
      );
      const key = await createApiKey(USER, 'Importador');
      const response = await createEntries(
        new NextRequest('http://localhost/api/v1/entries', {
          method: 'POST',
          headers: { 'X-API-Key': key.plaintext },
          body: JSON.stringify({ entries }),
        }),
      );
      return { key, response };
    };
    const SENT = {
      fecha: '2026-12-26T12:05:00.000Z',
      tipo: 'Ocio',
      accion: 'Gasto',
      que: 'Bares',
      plataforma_pago: 'Revolut',
      cantidad: 12,
    };

    it('leaves a line for each entry with the name of the key', async () => {
      const { key, response } = await post([
        { ...SENT, detalle1: '' },
        { ...SENT, cantidad: 5 },
      ]);
      expect(response.status).toBe(201);
      const { data } = (await response.json()) as {
        data: Record<string, unknown>[];
      };
      expect(
        data.map(({ cantidad, detalle1 }) => [cantidad, detalle1]),
      ).toEqual([
        ['12', ''],
        ['5', null],
      ]);

      const kept = await lines();
      expect(kept).toHaveLength(2);
      for (const { id } of data) {
        expect(kept.find((line) => line.entry_id === id)).toMatchObject({
          action: 'created',
          via: 'api',
          actor_name: 'Importador',
          api_key_id: key.id,
          after: await stored(id as string),
          sent: null,
        });
      }
    });

    it('stores nothing of a batch that Postgres refuses', async () => {
      const error = jest.spyOn(console, 'error').mockImplementation();
      // Postgres takes no NUL in a text.
      const { response } = await post([SENT, { ...SENT, que: 'Bares\0' }]);
      error.mockRestore();
      expect(response.status).toBe(500);

      const entries = await withClient(
        async (client) =>
          await client.query(
            'SELECT 1 FROM finance_entries WHERE user_id = $1',
            [USER],
          ),
      );
      expect(entries.rows).toEqual([]);
      expect(await lines()).toEqual([]);
    });
  });
});
