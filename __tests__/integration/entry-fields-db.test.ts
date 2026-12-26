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
import { getServerSession, type Session } from 'next-auth';
import { NextRequest } from 'next/server';

import { POST as duplicate } from '@/app/api/entries/[id]/duplicate/route';
import { GET as getEntry } from '@/app/api/entries/[id]/route';
import { withClient } from '@/lib/db';
import { isLocalConnectionString } from '@/lib/db-host.mjs';
import { configureLocalDatabase } from '@/lib/db-local';
import {
  findEntries,
  insertEntry,
  updateEntryById,
  type EntryInput,
} from '@/lib/entries/repo';
import { getFormOptions } from '@/lib/server-data';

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
const OTHER_USER = `entry-fields-it-${randomUUID()}`;

/** The owner, in the app. */
const APP = { via: 'app' } as const;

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
  return await withClient(async (client) => {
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
    await client.query(
      'DELETE FROM finance_entries WHERE user_id = ANY($1::text[])',
      [[USER, OTHER_USER]],
    );
    await client.query(
      'DELETE FROM entry_changes WHERE user_id = ANY($1::text[])',
      [[USER, OTHER_USER]],
    );
    await client.query(
      'DELETE FROM recurring_records WHERE user_id = ANY($1::text[])',
      [[USER, OTHER_USER]],
    );
  });
}

async function insertRecord(
  name: string,
  options: {
    accion?: string;
    cuentaPagos?: boolean;
    planTotal?: number | null;
    userId?: string;
  } = {},
): Promise<void> {
  await withClient(async (client) => {
    await client.query(
      `INSERT INTO recurring_records (
         name, amount, frequency, accion, user_id, cuenta_pagos, plan_total
       ) VALUES ($1, 17.7, 'monthly', $2, $3, $4, $5::numeric)`,
      [
        name,
        options.accion ?? 'Gasto',
        options.userId ?? USER,
        options.cuentaPagos ?? true,
        options.planTotal ?? null,
      ],
    );
  });
}

/** The 5th of the given month of 2026. */
function monthly(month: number): string {
  return `2026-${String(month).padStart(2, '0')}-05T10:00:00.000Z`;
}

/** Every entry of a Qué, oldest first, with its payment count. */
async function countedEntries(que: string) {
  const result = await findEntries(
    { que, page: 1, itemsPerPage: 50, sortBy: 'fecha', sortOrder: 'asc' },
    USER,
  );
  return result.entries;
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
      APP,
    );
    const second = await insertEntry(
      { ...BASE, tags: ['viaje amsterdam'] },
      USER,
      APP,
    );

    expect((await stored(first)).tags).toEqual(['Viaje Amsterdam']);
    expect((await stored(second)).tags).toEqual(['Viaje Amsterdam']);
  });

  it('keeps the stored tags and dato when an update leaves them out', async () => {
    const id = await insertEntry(
      { ...BASE, tags: ['GSX'], dato_valor: 172, dato_unidad: 'km' },
      USER,
      APP,
    );

    await updateEntryById(id, { ...BASE, cantidad: 45 }, USER, APP);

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
      APP,
    );

    await updateEntryById(
      id,
      { ...BASE, tags: [], dato_valor: null, dato_unidad: null },
      USER,
      APP,
    );

    expect(await stored(id)).toEqual({
      tags: [],
      dato_valor: null,
      dato_unidad: null,
    });
  });

  it('finds only the entries with a tag', async () => {
    const tagged = await insertEntry({ ...BASE, tags: ['GSX'] }, USER, APP);
    await insertEntry({ ...BASE, tags: ['Viaje'] }, USER, APP);
    await insertEntry(BASE, USER, APP);

    const result = await findEntries(
      { tags: ['GSX'], page: 1, itemsPerPage: 10 },
      USER,
    );

    expect(result.total).toBe(1);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({ id: tagged, tags: ['GSX'] });
  });

  it('matches all tags by default and any tag on request', async () => {
    const both = await insertEntry(
      { ...BASE, tags: ['Viaje', 'Japón'], detalle1: 'ÉXITO café' },
      USER,
      APP,
    );
    const one = await insertEntry({ ...BASE, tags: ['Viaje'] }, USER, APP);
    await insertEntry(BASE, USER, APP);

    const all = await findEntries(
      { tags: ['Viaje', 'Japón'], page: 1, itemsPerPage: 10 },
      USER,
    );
    expect(all.entries.map((entry) => entry.id)).toEqual([both]);

    const any = await findEntries(
      { tags: ['Viaje', 'Japón'], tagMatch: 'any', page: 1, itemsPerPage: 10 },
      USER,
    );
    expect(any.entries.map((entry) => entry.id).toSorted()).toEqual(
      [both, one].toSorted(),
    );
  });

  it('searches several words, tag text and upper-case accents', async () => {
    const both = await insertEntry(
      { ...BASE, tags: ['Viaje', 'Japón'], detalle1: 'ÉXITO café' },
      USER,
      APP,
    );
    await insertEntry({ ...BASE, tags: ['Viaje'] }, USER, APP);

    const words = await findEntries(
      { search: 'exito cafe', page: 1, itemsPerPage: 10 },
      USER,
    );
    expect(words.entries.map((entry) => entry.id)).toEqual([both]);

    const tagText = await findEntries(
      { search: 'japon', page: 1, itemsPerPage: 10 },
      USER,
    );
    expect(tagText.entries.map((entry) => entry.id)).toEqual([both]);
  });

  it('copies tags and dato when duplicating an entry', async () => {
    sessionMock.mockResolvedValue({ user: { id: USER } });
    const id = await insertEntry(
      {
        ...BASE,
        tags: ['GSX', 'Viaje'],
        dato_valor: 365.573,
        dato_unidad: 'kWh',
      },
      USER,
      APP,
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

  it('leaves merchants that are only a number out of the Comercio suggestions', async () => {
    for (const detalle2 of [
      'Mercadona',
      '7-Eleven',
      '365,573',
      '172',
      '-3.5',
      ' 12 ',
    ]) {
      await insertEntry({ ...BASE, detalle2 }, USER, APP);
    }

    const options = await getFormOptions({ user: { id: USER } } as Session);

    expect(options.comercio.toSorted()).toEqual(['7-Eleven', 'Mercadona']);
  });

  describe('counted payments', () => {
    const ROBOT: EntryInput = {
      ...BASE,
      tipo: 'Hogar',
      que: 'Robot de cocina',
      plataforma_pago: 'Joyntlanda',
      cantidad: 17.7,
    };

    it('numbers each payment and adds the whole shared payment', async () => {
      await insertRecord(ROBOT.que, { planTotal: 1750 });
      for (let month = 1; month <= 12; month++) {
        await insertEntry({ ...ROBOT, fecha: monthly(month) }, USER, APP);
      }

      const entries = await countedEntries(ROBOT.que);

      expect(entries).toHaveLength(12);
      expect(entries[0].pago).toEqual({ numero: 1, pagado: 35.4, total: 1750 });
      expect(entries[11].pago).toEqual({
        numero: 12,
        pagado: 424.8,
        total: 1750,
      });
    });

    it('neither numbers nor adds an Ingreso with the same Qué', async () => {
      const que = 'Hipoteca';
      await insertRecord(que, { planTotal: 1750 });
      await insertEntry({ ...ROBOT, que, fecha: monthly(1) }, USER, APP);
      const ingreso = await insertEntry(
        { ...ROBOT, que, accion: 'Ingreso', fecha: monthly(2) },
        USER,
        APP,
      );
      await insertEntry({ ...ROBOT, que, fecha: monthly(3) }, USER, APP);

      const entries = await countedEntries(que);

      expect(entries.map((entry) => entry.pago)).toEqual([
        { numero: 1, pagado: 35.4, total: 1750 },
        null,
        { numero: 2, pagado: 70.8, total: 1750 },
      ]);
      expect(entries[1].id).toBe(ingreso);
    });

    it('gives two entries on the same day numbers 1 and 2', async () => {
      const que = 'Gimnasio';
      await insertRecord(que);
      await insertEntry({ ...ROBOT, que, fecha: monthly(1) }, USER, APP);
      await insertEntry({ ...ROBOT, que, fecha: monthly(1) }, USER, APP);

      const entries = await countedEntries(que);

      expect(
        entries
          .map((entry) => entry.pago?.numero ?? 0)
          .toSorted((a, b) => a - b),
      ).toEqual([1, 2]);
      expect(entries.map((entry) => entry.pago?.total)).toEqual([null, null]);
      // Each same-day payment has its own running total. They would both get
      // the 70.8 of the whole day if the window were ordered by date alone.
      const byNumber = entries.toSorted(
        (a, b) => (a.pago?.numero ?? 0) - (b.pago?.numero ?? 0),
      );
      expect(byNumber.map((entry) => entry.pago?.pagado)).toEqual([35.4, 70.8]);
    });

    it('adds the whole payment when the note names Joyntlanda', async () => {
      const que = 'Lavadora';
      await insertRecord(que);
      await insertEntry(
        {
          ...ROBOT,
          que,
          plataforma_pago: 'Revolut',
          detalle1: 'Mitad pagada por JOYNTLANDA',
          fecha: monthly(1),
        },
        USER,
        APP,
      );

      const entries = await countedEntries(que);

      expect(entries[0].pago).toEqual({ numero: 1, pagado: 35.4, total: null });
    });

    it('adds a plain payment with no note once', async () => {
      const que = 'Movil';
      await insertRecord(que);
      const id = await insertEntry(
        { ...ROBOT, que, plataforma_pago: 'Revolut', fecha: monthly(1) },
        USER,
        APP,
      );
      const note = await withClient(async (client) => {
        const result = await client.query(
          'SELECT detalle1 FROM finance_entries WHERE id = $1',
          [id],
        );
        return result.rows[0].detalle1 as string | null;
      });

      const entries = await countedEntries(que);

      expect(note).toBeNull();
      expect(entries[0].pago).toEqual({ numero: 1, pagado: 17.7, total: null });
    });

    it('does not double an Ingreso on Joyntlanda nor count it for the Gasto', async () => {
      const que = 'Alquiler';
      await insertRecord(que, { accion: 'Gasto' });
      await insertRecord(que, { accion: 'Ingreso' });
      const gasto = await insertEntry(
        { ...ROBOT, que, fecha: monthly(1) },
        USER,
        APP,
      );
      const ingreso = await insertEntry(
        { ...ROBOT, que, accion: 'Ingreso', fecha: monthly(2) },
        USER,
        APP,
      );

      const entries = await countedEntries(que);
      const byId = new Map(entries.map((entry) => [entry.id, entry.pago]));

      expect(byId.get(gasto)).toEqual({ numero: 1, pagado: 35.4, total: null });
      expect(byId.get(ingreso)).toEqual({
        numero: 1,
        pagado: 17.7,
        total: null,
      });
    });

    it('keeps one counter when two counting records share a name', async () => {
      const que = 'Seguro';
      await insertRecord(que, { planTotal: 1000 });
      await insertRecord(que, { planTotal: 1750 });
      for (let month = 1; month <= 3; month++) {
        await insertEntry({ ...ROBOT, que, fecha: monthly(month) }, USER, APP);
      }

      const entries = await countedEntries(que);

      expect(entries.map((entry) => entry.pago)).toEqual([
        { numero: 1, pagado: 35.4, total: 1750 },
        { numero: 2, pagado: 70.8, total: 1750 },
        { numero: 3, pagado: 106.2, total: 1750 },
      ]);
    });

    it('does not count when the record does not count payments', async () => {
      const que = 'Netflix';
      await insertRecord(que, { cuentaPagos: false, planTotal: 1750 });
      await insertEntry({ ...ROBOT, que, fecha: monthly(1) }, USER, APP);

      const entries = await countedEntries(que);

      expect(entries).toHaveLength(1);
      expect(entries[0].pago).toBeNull();
    });

    it("does not count another user's entries", async () => {
      const que = 'Coche';
      await insertRecord(que, { planTotal: 1750 });
      await insertRecord(que, { planTotal: 1750, userId: OTHER_USER });
      await insertEntry({ ...ROBOT, que, fecha: monthly(1) }, OTHER_USER, APP);
      await insertEntry({ ...ROBOT, que, fecha: monthly(2) }, USER, APP);

      const entries = await countedEntries(que);

      expect(entries).toHaveLength(1);
      expect(entries[0].pago).toEqual({ numero: 1, pagado: 35.4, total: 1750 });
    });

    it('attaches the payment count to a single entry', async () => {
      sessionMock.mockResolvedValue({ user: { id: USER } });
      const que = 'Placas solares';
      await insertRecord(que, { planTotal: 1750 });
      await insertEntry({ ...ROBOT, que, fecha: monthly(1) }, USER, APP);
      const id = await insertEntry(
        { ...ROBOT, que, fecha: monthly(2) },
        USER,
        APP,
      );

      const response = await getEntry(
        new NextRequest(`http://localhost/api/entries/${id}`),
        { params: Promise.resolve({ id }) },
      );
      const entry = (await response.json()) as { pago: unknown };

      expect(response.status).toBe(200);
      expect(entry.pago).toEqual({ numero: 2, pagado: 70.8, total: 1750 });
    });
  });
});
