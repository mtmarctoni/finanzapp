/**
 * @jest-environment node
 */
/**
 * Tags, the dato and the amount of an entry on a real Postgres (see
 * real-database.ts).
 */
import { randomUUID } from 'node:crypto';

import { getServerSession, type Session } from 'next-auth';
import { NextRequest } from 'next/server';

import { POST as duplicate } from '@/app/api/entries/[id]/duplicate/route';
import { GET as getEntry } from '@/app/api/entries/[id]/route';
import { withClient } from '@/lib/db';
import { countedEntries as countedByPayment } from '@/lib/entries/payments';
import {
  findEntries,
  insertEntry,
  updateEntryById,
  type EntryInput,
} from '@/lib/entries/repo';
import { listPayments } from '@/lib/recurring/repo';
import { getFormOptions } from '@/lib/server-data';

import { describeDb } from './real-database';

jest.mock('next-auth');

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

/** An invented payment, with its lines. Gives back its id. */
async function insertRecord(
  name: string,
  options: {
    accion?: string;
    amount?: number;
    cuentaPagos?: boolean;
    planTotal?: number | null;
    firstDates?: string[];
    refused?: string[];
    lines?: { due_date: string; entry_id: string | null; found?: boolean }[];
    userId?: string;
  } = {},
): Promise<string> {
  return await withClient(async (client) => {
    const result = await client.query(
      `INSERT INTO recurring_records (
         name, amount, every_n, unit, first_dates, accion, user_id,
         cuenta_pagos, plan_total, refused_entries
       ) VALUES ($1, $2::numeric, 1, 'month', $3::text[]::date[], $4, $5, $6,
                 $7::numeric, $8::text[])
       RETURNING id`,
      [
        name,
        options.amount ?? 17.7,
        options.firstDates ?? ['2027-01-05'],
        options.accion ?? 'Gasto',
        options.userId ?? USER,
        options.cuentaPagos ?? true,
        options.planTotal ?? null,
        options.refused ?? [],
      ],
    );
    const { id } = result.rows[0] as { id: string };
    for (const line of options.lines ?? []) {
      await client.query(
        `INSERT INTO recurring_due_dates (record_id, due_date, entry_id, found)
         VALUES ($1, $2::date, $3, $4)`,
        [id, line.due_date, line.entry_id, line.found ?? false],
      );
    }
    return id;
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

async function storedAmount(id: string): Promise<string> {
  return await withClient(async (client) => {
    const result = await client.query(
      'SELECT cantidad FROM finance_entries WHERE id = $1 AND user_id = $2',
      [id, USER],
    );
    return (result.rows[0] as { cantidad: string }).cantidad;
  });
}

describeDb('entry tags and dato on a real database', [USER, OTHER_USER], () => {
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

  describe('the amount', () => {
    // The column takes any number of decimals, and a third of 100 € has many.
    it.each([
      ['a third of 100 €', 'Revolut', 100 / 3, '33.33'],
      ['half of a shared 12.51 €', 'Joyntlanda', 6.255, '6.255'],
      ['half of a shared third', 'Joyntlanda', 100 / 6, '16.665'],
    ])(
      'stores %s in cents, or half a cent when it is shared',
      async (_name, plataforma_pago, cantidad, expected) => {
        const entry = { ...BASE, plataforma_pago, cantidad };
        const id = await insertEntry(entry, USER, APP);
        expect(await storedAmount(id)).toBe(expected);

        await updateEntryById(id, { ...BASE, cantidad: 1 }, USER, APP);
        await updateEntryById(id, entry, USER, APP);
        expect(await storedAmount(id)).toBe(expected);
      },
    );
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

    describe('with a link', () => {
      /** An entry of 100 € with this Qué, in this month of 2026. */
      const entry = async (que: string, month: number, more = {}) =>
        await insertEntry(
          {
            ...ROBOT,
            plataforma_pago: 'Revolut',
            cantidad: 100,
            que,
            fecha: monthly(month),
            ...more,
          },
          USER,
          APP,
        );

      /** The count of each entry, by the name that the test gives it. */
      const counts = async (ids: Record<string, string>) => {
        const all = await findEntries({ page: 1, itemsPerPage: 50 }, USER);
        const byId = new Map(all.entries.map(({ id, pago }) => [id, pago]));
        return Object.fromEntries(
          Object.entries(ids).map(([name, id]) => [name, byId.get(id)]),
        );
      };

      it('counts an entry with a link only for its payment', async () => {
        const r1 = await entry(ROBOT.que, 1);
        const r2 = await entry(ROBOT.que, 2);
        const l1 = await entry('Robot', 3);
        const o1 = await entry(ROBOT.que, 4);
        await insertRecord(ROBOT.que, {
          planTotal: 1200,
          lines: [{ due_date: '2027-01-05', entry_id: l1 }],
        });
        await insertRecord('Otro pago', {
          cuentaPagos: false,
          lines: [{ due_date: '2027-01-05', entry_id: o1 }],
        });

        expect(await counts({ r1, r2, l1, o1 })).toEqual({
          r1: { numero: 1, pagado: 100, total: 1200 },
          r2: { numero: 2, pagado: 200, total: 1200 },
          l1: { numero: 3, pagado: 300, total: 1200 },
          o1: null,
        });
      });

      it('goes on counting the linked entries after the payment gets another name', async () => {
        const r1 = await entry(ROBOT.que, 1);
        const l1 = await entry(ROBOT.que, 2);
        await insertRecord('Robot nuevo', {
          planTotal: 1200,
          lines: [{ due_date: '2027-01-05', entry_id: l1 }],
        });

        expect(await counts({ r1, l1 })).toEqual({
          r1: null,
          l1: { numero: 1, pagado: 100, total: 1200 },
        });
      });

      it('does not count a refused entry', async () => {
        const r1 = await entry(ROBOT.que, 1);
        const r2 = await entry(ROBOT.que, 2);
        await insertRecord(ROBOT.que, { planTotal: 1200, refused: [r1] });

        expect(await counts({ r1, r2 })).toEqual({
          r1: null,
          r2: { numero: 1, pagado: 100, total: 1200 },
        });
      });

      it('never counts an entry twice when two payments share a name and each has a link', async () => {
        const r1 = await entry(ROBOT.que, 1);
        const l1 = await entry(ROBOT.que, 2);
        const l2 = await entry(ROBOT.que, 3);
        const small = await insertRecord(ROBOT.que, {
          planTotal: 600,
          lines: [{ due_date: '2027-01-05', entry_id: l1 }],
        });
        const large = await insertRecord(ROBOT.que, {
          planTotal: 1200,
          lines: [{ due_date: '2027-01-05', entry_id: l2 }],
        });

        expect(await counts({ r1, l1, l2 })).toEqual({
          r1: { numero: 1, pagado: 100, total: 1200 },
          l1: { numero: 1, pagado: 100, total: 600 },
          l2: { numero: 2, pagado: 200, total: 1200 },
        });
        const byPayment = await countedByPayment(USER);
        expect(byPayment.get(small)?.map(({ id }) => id)).toEqual([l1]);
        expect(byPayment.get(large)?.map(({ id }) => id)).toEqual([r1, l2]);
      });

      it('gives each payment its entries with the whole amount', async () => {
        const second = await entry(ROBOT.que, 2);
        const first = await entry(ROBOT.que, 1, {
          plataforma_pago: 'Joyntlanda',
          cantidad: 50,
        });
        const gym = await entry('Gimnasio', 3, { cantidad: 35 });
        const robot = await insertRecord(ROBOT.que);
        const gymPayment = await insertRecord('Gimnasio');
        await insertRecord(ROBOT.que, { userId: OTHER_USER });

        expect(await countedByPayment(USER)).toEqual(
          new Map([
            [
              robot,
              [
                { id: first, dia: '2026-01-05', whole: 100 },
                { id: second, dia: '2026-02-05', whole: 100 },
              ],
            ],
            [gymPayment, [{ id: gym, dia: '2026-03-05', whole: 35 }]],
          ]),
        );
      });

      it('reads a payment with its dates as text and its lines by due date', async () => {
        const l1 = await entry('Gimnasio', 1);
        await insertRecord('Gimnasio', {
          amount: 6.255,
          firstDates: ['2027-01-31'],
          lines: [
            { due_date: '2027-02-28', entry_id: null },
            { due_date: '2027-01-31', entry_id: l1, found: true },
          ],
        });
        await insertRecord('Gimnasio', { userId: OTHER_USER });

        const payments = await listPayments(USER);

        expect(payments).toHaveLength(1);
        expect(payments[0]).toMatchObject({
          amount: 6.255,
          first_dates: ['2027-01-31'],
          starts_on: null,
          lines: [
            { due_date: '2027-01-31', entry_id: l1, found: true },
            { due_date: '2027-02-28', entry_id: null, found: false },
          ],
        });
      });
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
