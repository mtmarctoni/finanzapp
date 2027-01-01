/**
 * @jest-environment node
 */
/**
 * A month of Recurrentes on a real Postgres (see real-database.ts): what it
 * shows, what "Guardar" stores, and what "Deshacer" takes back.
 */
import { randomUUID } from 'node:crypto';

import { withClient } from '@/lib/db';
import type * as EntriesRepo from '@/lib/entries/repo';
import {
  deleteEntriesByIds,
  insertEntry,
  insertEntryRows,
  updateEntryById,
  type EntryInput,
} from '@/lib/entries/repo';
import type * as Follow from '@/lib/recurring/follow';
import { followEntry } from '@/lib/recurring/follow';
import { readMonth } from '@/lib/recurring/load-month';
import { createPayment, listPayments } from '@/lib/recurring/repo';
import { changeRow, saveMonth, undoMonth } from '@/lib/recurring/save-month';
import type {
  MonthRow,
  PaymentInput,
  SavedMonth,
  SaveRequest,
} from '@/types/recurring';

import { describeDb } from './real-database';

// The real functions, which one test lets fail after they have stored.
jest.mock('@/lib/entries/repo', () => {
  const actual = jest.requireActual<typeof EntriesRepo>('@/lib/entries/repo');
  return { ...actual, insertEntryRows: jest.fn(actual.insertEntryRows) };
});

jest.mock('@/lib/recurring/follow', () => {
  const actual = jest.requireActual<typeof Follow>('@/lib/recurring/follow');
  return { followEntry: jest.fn(actual.followEntry) };
});

const USER = `recurring-month-it-${randomUUID()}`;
const OTHER_USER = `recurring-month-it-${randomUUID()}`;
const TODAY = '2027-02-05';
const APP = { via: 'app' } as const;

const LUZ: PaymentInput = {
  name: 'Luz',
  accion: 'Gasto',
  tipo: 'Casa',
  detalle1: '',
  detalle2: '',
  quien: 'Yo',
  importe: 48,
  active: true,
  plataforma_pago: 'Banco',
  tags: ['piso'],
  cuenta_pagos: false,
  plan_total: null,
  every_n: 1,
  unit: 'month',
  first_dates: ['2027-01-12'],
  ends_on: null,
};

async function query<T>(text: string, values: unknown[]): Promise<T[]> {
  return await withClient(
    async (client) => (await client.query(text, values)).rows as T[],
  );
}

const { insertEntryRows: insert } =
  jest.requireActual<typeof EntriesRepo>('@/lib/entries/repo');

/** Stores a payment and gives back its id. */
async function pay(
  fields: Partial<PaymentInput> = {},
  userId = USER,
): Promise<string> {
  const saved = await createPayment({ ...LUZ, ...fields }, userId);
  if ('error' in saved) throw new Error(saved.error);
  return saved.id;
}

/** Stores an entry on a day, and gives back its id. */
async function enter(
  dia: string,
  fields: Partial<EntryInput> = {},
  userId = USER,
): Promise<string> {
  return await insertEntry(
    {
      fecha: `${dia}T00:00:00.000Z`,
      tipo: 'Casa',
      accion: 'Gasto',
      que: 'Luz',
      plataforma_pago: 'Banco',
      cantidad: 48,
      ...fields,
    },
    userId,
    APP,
  );
}

async function link(
  recordId: string,
  dueDate: string,
  entryId: string | null,
  found = false,
) {
  await query(
    `INSERT INTO recurring_due_dates (record_id, due_date, entry_id, found)
     VALUES ($1, $2, $3, $4)`,
    [recordId, dueDate, entryId, found],
  );
}

async function rowsOf(mes = '2027-01', userId = USER): Promise<MonthRow[]> {
  return (await readMonth(userId, mes, TODAY)).month.rows;
}

/** What the page sends when all open rows are ticked. `typed` by name. */
async function asSeen(
  mes = '2027-01',
  typed: Record<string, number> = {},
): Promise<SaveRequest> {
  const rows = await rowsOf(mes);
  return {
    mes,
    rows: rows
      .filter((row) => row.state === 'open')
      .map(({ record_id, due_date, name, importe }) => ({
        record_id,
        due_date,
        seen: importe,
        importe: typed[name] ?? importe,
      })),
    found: rows.flatMap(({ state, record_id, due_date, entry }) =>
      state === 'found' && entry
        ? [{ record_id, due_date, entry_id: entry.id }]
        : [],
    ),
  };
}

/** Saves the month as it is seen, and fails when it cannot. */
async function save(
  mes?: string,
  typed?: Record<string, number>,
): Promise<SavedMonth> {
  const saved = await saveMonth(await asSeen(mes, typed), USER, TODAY);
  if (!saved) throw new Error('the month has changed');
  return saved;
}

const entriesOf = async (userId: string) =>
  await query<{ id: string; cantidad: string }>(
    'SELECT * FROM finance_entries WHERE user_id = $1 ORDER BY fecha, que',
    [userId],
  );
const linesOf = async (userId: string) =>
  (await listPayments(userId)).flatMap((payment) => payment.lines);
async function amountOf(name: string): Promise<number | undefined> {
  return (await listPayments(USER)).find((p) => p.name === name)?.amount;
}

describeDb('a month of Recurrentes', [USER, OTHER_USER], () => {
  afterEach(async () => {
    for (const table of [
      'recurring_records',
      'finance_entries',
      'entry_changes',
    ]) {
      await query(`DELETE FROM ${table} WHERE user_id = ANY($1::text[])`, [
        [USER, OTHER_USER],
      ]);
    }
  });

  describe('reading', () => {
    it('reads the month of one user', async () => {
      const id = await pay();
      const entryId = await enter('2027-01-13');
      const other = await pay({}, OTHER_USER);
      await enter('2027-01-12', {}, OTHER_USER);

      const { month, payments, counted } = await readMonth(
        USER,
        '2027-01',
        TODAY,
      );
      expect(month.rows).toEqual([
        {
          record_id: id,
          due_date: '2027-01-12',
          state: 'found',
          name: 'Luz',
          accion: 'Gasto',
          tipo: 'Casa',
          plataforma_pago: 'Banco',
          shared: false,
          importe: 48,
          late: false,
          plan: null,
          entry: { id: entryId, dia: '2027-01-13', was_there: true },
          refused: null,
        },
      ]);
      expect(month.payments.map((p) => p.id)).toEqual([id]);
      expect(payments.map((p) => p.id)).toEqual([id]);
      expect(counted.size).toBe(0);

      // The other one has no entry of this user, even without its own.
      await query('DELETE FROM finance_entries WHERE user_id = $1', [
        OTHER_USER,
      ]);
      expect(await rowsOf('2027-01', OTHER_USER)).toMatchObject([
        { record_id: other, state: 'open', late: true },
      ]);
    });

    it('finds "CRÍPTO " for "Cripto"', async () => {
      await pay({ name: 'Cripto', accion: 'Inversión', importe: 25 });
      const id = await enter('2027-01-12', {
        que: 'CRÍPTO ',
        accion: 'Inversión',
        cantidad: 25,
      });
      expect(await rowsOf()).toMatchObject([{ state: 'found', entry: { id } }]);
    });

    it('finds a name with a letter that Postgres does not fold', async () => {
      await pay({ name: 'Şalgam' });
      await enter('2027-01-12', { que: 'Şalgam' });
      expect(await rowsOf()).toMatchObject([{ state: 'found' }]);
    });

    it('keeps a saved row when its entry got another day', async () => {
      const id = await pay({ name: 'Agua', first_dates: ['2027-01-20'] });
      const entryId = await enter('2027-03-03', { que: 'Agua' });
      await link(id, '2027-01-20', entryId);
      expect(await rowsOf()).toMatchObject([
        {
          due_date: '2027-01-20',
          state: 'saved',
          entry: { id: entryId, dia: '2027-03-03' },
        },
      ]);
    });

    it('does not take the entry of a due date that is saved in another month', async () => {
      const id = await pay({ first_dates: ['2027-01-31'] });
      const entryId = await enter('2027-02-01');
      await link(id, '2027-01-31', entryId);
      expect(await rowsOf('2027-02')).toMatchObject([
        { due_date: '2027-02-28', state: 'open' },
      ]);
    });
  });

  describe('Guardar', () => {
    it('stores the entries, their links and their lines in Historial', async () => {
      const gym = await pay({
        name: 'Gimnasio',
        importe: 35,
        detalle1: 'cuota',
        plataforma_pago: 'any',
        first_dates: ['2027-01-15'],
      });
      const light = await pay();
      const saved = await save();

      const entries = await entriesOf(USER);
      expect(entries).toMatchObject([
        { que: 'Luz', cantidad: '48', plataforma_pago: 'Banco' },
        {
          fecha: new Date('2027-01-15T00:00:00.000Z'),
          que: 'Gimnasio',
          accion: 'Gasto',
          tipo: 'Casa',
          cantidad: '35',
          plataforma_pago: '',
          detalle1: 'cuota',
          detalle2: null,
          quien: 'Yo',
          tags: ['piso'],
          origen: 'manual',
        },
      ]);
      expect(saved).toEqual({
        saved: 2,
        confirmed: 0,
        new_amounts: [],
        undo: { entries: entries.map((entry) => entry.id), found: [] },
      });
      expect(
        await query(
          `SELECT record_id, due_date::text AS due_date, entry_id, found
             FROM recurring_due_dates
            WHERE record_id = ANY($1::uuid[]) ORDER BY due_date`,
          [[gym, light]],
        ),
      ).toEqual([
        {
          record_id: light,
          due_date: '2027-01-12',
          entry_id: entries[0].id,
          found: false,
        },
        {
          record_id: gym,
          due_date: '2027-01-15',
          entry_id: entries[1].id,
          found: false,
        },
      ]);
      expect(
        await query(
          'SELECT action, via FROM entry_changes WHERE user_id = $1',
          [USER],
        ),
      ).toEqual([
        { action: 'created', via: 'recurring' },
        { action: 'created', via: 'recurring' },
      ]);
      expect((await rowsOf()).map((row) => row.state)).toEqual([
        'saved',
        'saved',
      ]);
    });

    it('stores half cents of a shared payment', async () => {
      await pay({ plataforma_pago: 'Joyntlanda', importe: 12.51 });
      await save();
      expect(await entriesOf(USER)).toMatchObject([{ cantidad: '6.255' }]);
    });

    it('leaves a row without a tick open', async () => {
      await pay();
      await pay({ name: 'Agua', first_dates: ['2027-01-20'] });
      const request = await asSeen();
      await saveMonth({ ...request, rows: [request.rows[0]] }, USER, TODAY);
      expect((await rowsOf()).map((row) => row.state)).toEqual([
        'saved',
        'open',
      ]);
    });

    it('saves nothing the second time', async () => {
      await pay({ first_dates: ['2027-01-02', '2027-01-16'] });
      const request = await asSeen();
      expect(await saveMonth(request, USER, TODAY)).not.toBeNull();
      expect(await saveMonth(request, USER, TODAY)).toBeNull();
      expect(await entriesOf(USER)).toHaveLength(2);
    });

    it('saves once when two requests come at the same moment', async () => {
      await pay({ first_dates: ['2027-01-02', '2027-01-16'] });
      const request = await asSeen();
      const answers = await Promise.all([
        saveMonth(request, USER, TODAY),
        saveMonth(request, USER, TODAY),
      ]);
      expect(answers.filter(Boolean)).toHaveLength(1);
      expect(await entriesOf(USER)).toHaveLength(2);
    });

    it('saves nothing when an agent was there first', async () => {
      await pay();
      await pay({ name: 'Agua', first_dates: ['2027-01-20'] });
      const request = await asSeen();
      await enter('2027-01-13');
      expect(await saveMonth(request, USER, TODAY)).toBeNull();
      expect(await entriesOf(USER)).toHaveLength(1);
      expect(await linesOf(USER)).toEqual([]);
    });

    it.each([
      [
        'a row twice',
        (r: SaveRequest) => ({ ...r, rows: [...r.rows, ...r.rows] }),
      ],
      [
        'another proposed amount, by one cent',
        (r: SaveRequest) => ({
          ...r,
          rows: r.rows.map((row) => ({ ...row, seen: row.seen + 0.01 })),
        }),
      ],
      [
        'a day on which nothing comes',
        (r: SaveRequest) => ({
          ...r,
          rows: r.rows.map((row) => ({ ...row, due_date: '2027-01-13' })),
        }),
      ],
      [
        'a due date of another month',
        (r: SaveRequest) => ({
          ...r,
          rows: r.rows.map((row) => ({ ...row, due_date: '2027-02-12' })),
        }),
      ],
      ['no entry that is there', (r: SaveRequest) => ({ ...r, found: [] })],
      [
        'the entry twice',
        (r: SaveRequest) => ({ ...r, found: [...r.found, ...r.found] }),
      ],
    ])('saves nothing for a request with %s', async (_name, change) => {
      await pay();
      await pay({ name: 'Agua', first_dates: ['2027-01-20'] });
      await enter('2027-01-20', { que: 'Agua' });
      const request = await asSeen();
      expect(request.found).toHaveLength(1);
      expect(await saveMonth(change(request), USER, TODAY)).toBeNull();
      expect(await entriesOf(USER)).toHaveLength(1);
      expect(await linesOf(USER)).toEqual([]);
    });

    it('leaves nothing behind when a later step fails', async () => {
      await pay();
      const request = await asSeen('2027-01', { Luz: 60 });
      jest.mocked(insertEntryRows).mockImplementationOnce(async (...args) => {
        expect(await insert(...args)).toHaveLength(1);
        throw new Error('later');
      });
      await expect(saveMonth(request, USER, TODAY)).rejects.toThrow('later');
      expect(await entriesOf(USER)).toEqual([]);
      expect(
        await query('SELECT 1 FROM entry_changes WHERE user_id = $1', [USER]),
      ).toEqual([]);
      expect(await amountOf('Luz')).toBe(48);
    });

    it('leaves nothing behind when a link cannot be stored', async () => {
      await pay();
      const request = await asSeen('2027-01', { Luz: 60 });
      jest.mocked(insertEntryRows).mockImplementationOnce(async (...args) => {
        const stored = await insert(...args);
        return stored.map((entry) => ({ ...entry, id: 'gone' }));
      });
      await expect(saveMonth(request, USER, TODAY)).rejects.toThrow(
        'Not every entry of Recurrentes got its line',
      );
      expect(await entriesOf(USER)).toEqual([]);
      expect(await amountOf('Luz')).toBe(48);
    });
  });

  describe('the amount for the next time', () => {
    it('takes a corrected amount for the next time', async () => {
      await pay();
      expect(await save('2027-01', { Luz: 51.37 })).toMatchObject({
        new_amounts: [{ name: 'Luz', importe: 51.37 }],
      });
      expect(await amountOf('Luz')).toBe(51.37);
      expect(await rowsOf('2027-02')).toMatchObject([{ importe: 51.37 }]);
    });

    it('takes one cent more of a shared payment', async () => {
      await pay({ plataforma_pago: 'Joyntlanda', importe: 12.51 });
      expect(await save('2027-01', { Luz: 12.52 })).toMatchObject({
        new_amounts: [{ name: 'Luz', importe: 12.52 }],
      });
      expect(await amountOf('Luz')).toBe(6.26);
    });

    it('keeps the amount when a later due date has its entry', async () => {
      await pay();
      await save('2027-02');
      expect(await save('2027-01', { Luz: 60 })).toMatchObject({
        saved: 1,
        new_amounts: [],
      });
      expect(await amountOf('Luz')).toBe(48);
    });

    it('takes the later one of two in a month', async () => {
      await pay({ first_dates: ['2027-01-02', '2027-01-16'] });
      const request = await asSeen();
      request.rows[0].importe = 60;
      const saved = await saveMonth(request, USER, TODAY);
      expect(saved?.new_amounts).toEqual([]);
      expect(await amountOf('Luz')).toBe(48);
    });

    it('does not take the rest of a plan as the new amount', async () => {
      await pay({
        name: 'Robot de cocina',
        importe: 100,
        cuenta_pagos: true,
        plan_total: 250,
        first_dates: ['2027-01-07'],
      });
      const TODAY_MARCH = '2027-03-10';
      for (const mes of ['2027-01', '2027-02', '2027-03']) {
        const saved = await saveMonth(await asSeen(mes), USER, TODAY_MARCH);
        expect(saved).toMatchObject({ saved: 1, new_amounts: [] });
      }
      expect((await entriesOf(USER)).map((e) => Number(e.cantidad))).toEqual([
        100, 100, 50,
      ]);
      expect(await amountOf('Robot de cocina')).toBe(100);
      expect(await rowsOf('2027-04')).toEqual([]);
    });

    it('takes the amount of an entry that was there', async () => {
      await pay({ detalle2: 'Luzia' });
      const id = await enter('2027-01-14', {
        detalle2: 'LUZIA',
        cantidad: 51.37,
      });
      expect(await save()).toEqual({
        saved: 0,
        confirmed: 1,
        new_amounts: [{ name: 'Luz', importe: 51.37 }],
        undo: { entries: [], found: [id] },
      });
      expect(await amountOf('Luz')).toBe(51.37);
      expect(await linesOf(USER)).toEqual([
        { due_date: '2027-01-12', entry_id: id, found: true },
      ]);
    });

    it('agrees with an entry of the old button', async () => {
      const shared = { plataforma_pago: 'Joyntlanda' };
      await pay({ ...shared, importe: 200 });
      await enter('2027-01-12', { ...shared, cantidad: 100 });
      expect(await save()).toMatchObject({ confirmed: 1, new_amounts: [] });
      expect(await amountOf('Luz')).toBe(100);
    });

    it('agrees with the whole of a shared payment on another account', async () => {
      await pay({
        plataforma_pago: 'Joyntlanda',
        importe: 200,
        detalle2: 'Luzia',
      });
      await enter('2027-01-12', { detalle2: 'Luzia', cantidad: 200 });
      expect(await save()).toMatchObject({ confirmed: 1, new_amounts: [] });
      expect(await amountOf('Luz')).toBe(100);
    });

    it('takes nothing from an entry of 0 € that waits', async () => {
      await pay({ detalle2: 'Luzia' });
      await enter('2027-01-12', { detalle2: 'Luzia', cantidad: 0 });
      expect(await save()).toMatchObject({ confirmed: 1, new_amounts: [] });
      expect(await amountOf('Luz')).toBe(48);
    });
  });

  it('opens a payment again when its entry is deleted', async () => {
    await pay();
    const { undo } = await save('2027-01', { Luz: 51.37 });
    await deleteEntriesByIds(undo.entries, USER, APP);
    expect(await rowsOf()).toMatchObject([{ state: 'open', importe: 51.37 }]);
  });

  describe('Deshacer', () => {
    it('undoes a save, also when one of its entries is gone or changed', async () => {
      for (const day of ['05', '12', '19']) {
        await pay({ name: `Pago ${day}`, first_dates: [`2027-01-${day}`] });
      }
      const there = await pay({ name: 'Agua', first_dates: ['2027-01-20'] });
      const water = await enter('2027-01-21', { que: 'Agua' });
      const { undo } = await save();
      expect(undo).toMatchObject({ found: [water] });
      expect(undo.entries).toHaveLength(3);

      await deleteEntriesByIds([undo.entries[0]], USER, APP);
      await updateEntryById(
        undo.entries[1],
        {
          fecha: '2027-01-13T00:00:00.000Z',
          tipo: 'Casa',
          accion: 'Gasto',
          que: 'Otro nombre',
          plataforma_pago: 'Banco',
          cantidad: 48,
        },
        USER,
        APP,
      );
      await undoMonth(undo, USER);

      expect((await entriesOf(USER)).map((entry) => entry.id)).toEqual([water]);
      expect(await linesOf(USER)).toEqual([]);
      const rows = await rowsOf();
      expect(rows.map((row) => row.state)).toEqual([
        'open',
        'open',
        'open',
        'found',
      ]);
      expect(rows[3].record_id).toBe(there);
      // Once more, as from a second tab.
      await undoMonth(undo, USER);
      expect(await entriesOf(USER)).toHaveLength(1);
    });

    it('deletes nothing else with Deshacer', async () => {
      const loose = await enter('2027-01-12', { que: 'Cena' });
      await pay();
      const there = await enter('2027-01-13');
      const { undo } = await save();
      await pay({ name: 'Agua', first_dates: ['2027-01-20'] });
      const made = (await save()).undo.entries;

      // Each id in the wrong list.
      await undoMonth({ entries: [loose, ...undo.found], found: made }, USER);
      expect((await entriesOf(USER)).map((e) => e.id).toSorted()).toEqual(
        [loose, there, ...made].toSorted(),
      );
      expect(await linesOf(USER)).toHaveLength(2);
    });

    it('keeps a new amount', async () => {
      await pay();
      const { undo } = await save('2027-01', { Luz: 51.37 });
      await undoMonth(undo, USER);
      expect(await rowsOf()).toMatchObject([{ state: 'open', importe: 51.37 }]);
    });
  });

  describe('the actions of a row', () => {
    it('remembers "No es este" before and after a save', async () => {
      const record_id = await pay();
      const entry_id = await enter('2027-01-13');
      const refuse = { action: 'refuse', record_id, entry_id } as const;
      const open = [
        { state: 'open', refused: { id: entry_id, dia: '2027-01-13' } },
      ];

      expect(await changeRow(refuse, USER)).toBe(true);
      expect(await changeRow(refuse, USER)).toBe(true);
      expect(await rowsOf()).toMatchObject(open);
      expect((await listPayments(USER))[0].refused_entries).toEqual([entry_id]);

      expect(await changeRow({ ...refuse, action: 'accept' }, USER)).toBe(true);
      expect(await rowsOf()).toMatchObject([{ state: 'found', refused: null }]);

      await save();
      expect(await changeRow(refuse, USER)).toBe(true);
      expect(await rowsOf()).toMatchObject(open);
      expect(await linesOf(USER)).toEqual([]);
      expect(await entriesOf(USER)).toHaveLength(1);
    });

    it('skips a due date and takes it back', async () => {
      const record_id = await pay();
      const skip = {
        action: 'skip',
        record_id,
        due_date: '2027-01-12',
      } as const;
      const unskip = { ...skip, action: 'unskip' } as const;

      expect(await changeRow(unskip, USER)).toBe(false);
      expect(await changeRow({ ...skip, due_date: '2027-01-13' }, USER)).toBe(
        false,
      );
      const request = await asSeen();
      expect(await changeRow(skip, USER)).toBe(true);
      expect(await changeRow(skip, USER)).toBe(false);
      expect(await rowsOf()).toMatchObject([{ state: 'skipped' }]);
      expect(await saveMonth(request, USER, TODAY)).toBeNull();

      expect(await changeRow(unskip, USER)).toBe(true);
      await save();
      // A saved row is no "este mes no".
      expect(await changeRow(skip, USER)).toBe(false);
      expect(await changeRow(unskip, USER)).toBe(false);
      expect(await rowsOf()).toMatchObject([{ state: 'saved' }]);
    });
  });

  it('refuses the payment and the entry of another user', async () => {
    const foreign = await pay({}, OTHER_USER);
    const foreignEntry = await enter('2027-01-12', {}, OTHER_USER);
    await link(foreign, '2027-01-12', foreignEntry);
    const mine = await pay();
    const myEntry = await enter('2027-01-12', { que: 'Cena' });
    const before = await listPayments(OTHER_USER);

    const request = await asSeen();
    for (const change of [
      { rows: [{ ...request.rows[0], record_id: foreign }] },
      {
        found: [
          {
            record_id: mine,
            due_date: '2027-01-12',
            entry_id: foreignEntry,
          },
        ],
      },
    ]) {
      expect(
        await saveMonth({ ...request, ...change }, USER, TODAY),
      ).toBeNull();
    }

    await undoMonth({ entries: [foreignEntry], found: [foreignEntry] }, USER);
    await query(
      'UPDATE recurring_due_dates SET found = true WHERE entry_id = $1',
      [foreignEntry],
    );
    await undoMonth({ entries: [foreignEntry], found: [foreignEntry] }, USER);

    for (const change of [
      { action: 'skip', record_id: foreign, due_date: '2027-02-12' },
      { action: 'unskip', record_id: foreign, due_date: '2027-01-12' },
      { action: 'refuse', record_id: foreign, entry_id: myEntry },
      { action: 'refuse', record_id: mine, entry_id: foreignEntry },
      { action: 'accept', record_id: foreign, entry_id: myEntry },
    ] as const) {
      expect(await changeRow(change, USER)).toBe(false);
    }

    expect(await listPayments(OTHER_USER)).toEqual(
      before.map((payment) => ({
        ...payment,
        lines: payment.lines.map((l) => ({ ...l, found: true })),
      })),
    );
    expect(await entriesOf(OTHER_USER)).toHaveLength(1);
    expect(await entriesOf(USER)).toHaveLength(1);
  });

  describe('the payment follows its newest entry', () => {
    /** Corrects an entry in Registros, as the edit form does. */
    const correct = async (
      id: string,
      fields: Partial<EntryInput>,
      userId = USER,
    ) => {
      await updateEntryById(
        id,
        {
          fecha: '2027-01-12T00:00:00.000Z',
          tipo: 'Casa',
          accion: 'Gasto',
          que: 'Luz',
          plataforma_pago: 'Banco',
          cantidad: 48,
          ...fields,
        },
        userId,
        APP,
      );
    };

    it.each([
      ['a corrected amount', { cantidad: 51.37 }, 51.37],
      ['0 €', { cantidad: 0 }, 48],
      ['only another Nota', { detalle1: 'enero' }, 48],
    ])('the payment of 48 € after %s', async (_name, fields, amount) => {
      await pay();
      const { undo } = await save();
      await correct(undo.entries[0], fields);
      expect(await amountOf('Luz')).toBe(amount);
      expect(await entriesOf(USER)).toMatchObject([
        { cantidad: String({ cantidad: 48, ...fields }.cantidad) },
      ]);
    });

    it('keeps an amount of the form when only the Nota changes', async () => {
      const id = await pay();
      const { undo } = await save();
      await query('UPDATE recurring_records SET amount = 60 WHERE id = $1', [
        id,
      ]);
      await correct(undo.entries[0], { detalle1: 'enero' });
      expect(await amountOf('Luz')).toBe(60);
    });

    it('changes nothing for an older month', async () => {
      await pay();
      const { undo } = await save('2027-01');
      await save('2027-02');
      await correct(undo.entries[0], { cantidad: 51.37 });
      expect(await amountOf('Luz')).toBe(48);
    });

    it('follows the newest entry when a later due date is skipped', async () => {
      const record_id = await pay();
      const { undo } = await save('2027-01');
      await changeRow(
        { action: 'skip', record_id, due_date: '2027-02-12' },
        USER,
      );
      await correct(undo.entries[0], { cantidad: 51.37 });
      expect(await amountOf('Luz')).toBe(51.37);
    });

    it('takes the euros of an entry that waited with 0 €', async () => {
      const id = await pay();
      const entryId = await enter('2027-01-12', { cantidad: 0 });
      await link(id, '2027-01-12', entryId, true);
      await correct(entryId, { cantidad: 43.2 });
      expect(await amountOf('Luz')).toBe(43.2);
    });

    it('does not show the double when an entry leaves the shared account', async () => {
      await pay({
        name: 'Súper compartido',
        plataforma_pago: 'Joyntlanda',
        importe: 200,
      });
      const { undo } = await save();
      await correct(undo.entries[0], {
        plataforma_pago: 'Tarjeta',
        cantidad: 200,
      });
      expect(await amountOf('Súper compartido')).toBe(100);

      // A new whole amount is stored as the half of the payment.
      await correct(undo.entries[0], {
        plataforma_pago: 'Tarjeta',
        cantidad: 210,
      });
      expect(await amountOf('Súper compartido')).toBe(105);
    });

    it('changes nothing for an entry without a link, or of another user', async () => {
      await pay();
      const loose = await enter('2027-01-12');
      await correct(loose, { cantidad: 51.37 });
      expect(await amountOf('Luz')).toBe(48);
      await deleteEntriesByIds([loose], USER, APP);

      const { undo } = await save();
      await correct(undo.entries[0], { cantidad: 51.37 }, OTHER_USER);
      expect(await amountOf('Luz')).toBe(48);
      expect(await entriesOf(USER)).toMatchObject([{ cantidad: '48' }]);
    });

    it('leaves both as they were when the payment cannot be stored', async () => {
      await pay();
      const { undo } = await save();
      jest.mocked(followEntry).mockRejectedValueOnce(new Error('no payment'));
      await expect(
        correct(undo.entries[0], { cantidad: 51.37 }),
      ).rejects.toThrow('no payment');
      expect(await entriesOf(USER)).toMatchObject([{ cantidad: '48' }]);
      expect(await amountOf('Luz')).toBe(48);
      expect(
        await query(
          `SELECT 1 FROM entry_changes WHERE user_id = $1 AND action = 'changed'`,
          [USER],
        ),
      ).toEqual([]);
    });
  });
});
