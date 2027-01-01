/**
 * @jest-environment node
 */
/**
 * A month of Recurrentes on a real Postgres (see real-database.ts): what it
 * shows, what "Guardar" stores, and what "Deshacer" takes back.
 */
import { randomUUID } from 'node:crypto';

import { withClient } from '@/lib/db';
import { insertEntry, type EntryInput } from '@/lib/entries/repo';
import { readMonth } from '@/lib/recurring/load-month';
import { createPayment } from '@/lib/recurring/repo';
import type { MonthRow, PaymentInput } from '@/types/recurring';

import { describeDb } from './real-database';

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
});
