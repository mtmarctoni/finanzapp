/**
 * @jest-environment node
 */
/**
 * Saving a payment of Recurrentes on a real Postgres (see real-database.ts): its
 * dates, its name, and the link to the entry of "Se repite".
 */
import { randomUUID } from 'node:crypto';

import { withClient } from '@/lib/db';
import { withRecurring } from '@/lib/entries/payments';
import {
  duplicateEntryById,
  findEntries,
  insertEntry,
} from '@/lib/entries/repo';
import { toRecord } from '@/lib/recurring/record';
import {
  createPayment,
  deletePayment,
  listPayments,
  updatePayment,
  type Payment,
} from '@/lib/recurring/repo';
import type { PaymentInput } from '@/types/recurring';

import { describeDb } from './real-database';

const USER = `recurring-payments-it-${randomUUID()}`;
const OTHER_USER = `recurring-payments-it-${randomUUID()}`;
const TODAY = '2027-02-05';

const GYM: PaymentInput = {
  name: 'Gimnasio',
  accion: 'Gasto',
  tipo: 'Salud',
  detalle1: '',
  detalle2: '',
  quien: 'Yo',
  importe: 35,
  active: true,
  plataforma_pago: 'Banco',
  tags: ['deporte'],
  cuenta_pagos: false,
  plan_total: null,
  every_n: 1,
  unit: 'month',
  first_dates: ['2027-01-31'],
  ends_on: null,
};

async function query<T>(text: string, values: unknown[]): Promise<T[]> {
  return await withClient(
    async (client) => (await client.query(text, values)).rows as T[],
  );
}

/** Stores a payment and gives back its id. */
async function create(
  fields: Partial<PaymentInput> & { entry_id?: string } = {},
  userId = USER,
): Promise<string> {
  const saved = await createPayment({ ...GYM, ...fields }, userId);
  if ('error' in saved) throw new Error(saved.error);
  return saved.id;
}

async function read(id: string, userId = USER): Promise<Payment> {
  const found = (await listPayments(userId)).find((p) => p.id === id);
  if (!found) throw new Error(`no payment ${id}`);
  return found;
}

async function saveLine(id: string, dueDate: string) {
  await query(
    'INSERT INTO recurring_due_dates (record_id, due_date) VALUES ($1, $2)',
    [id, dueDate],
  );
}

async function saveEntry(fecha: string, userId = USER): Promise<string> {
  return await insertEntry(
    {
      fecha,
      tipo: 'Coche',
      accion: 'Gasto',
      que: 'Seguro coche',
      plataforma_pago: 'Banco',
      cantidad: 420,
    },
    userId,
    { via: 'app' },
  );
}

describeDb('the payments of Recurrentes', [USER, OTHER_USER], () => {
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

  it('stores every field of a payment', async () => {
    const id = await create({ cuenta_pagos: true, plan_total: 350 });
    const { importe, ...fields } = GYM;
    expect(await read(id)).toEqual({
      ...fields,
      id,
      amount: importe,
      cuenta_pagos: true,
      plan_total: 350,
      starts_on: null,
      refused_entries: [],
      lines: [],
    });

    const changed: PaymentInput = {
      name: 'Agua',
      accion: 'Ingreso',
      tipo: 'Casa',
      detalle1: 'Nota',
      detalle2: 'Comercio',
      quien: 'Marta',
      importe: 36,
      active: false,
      plataforma_pago: 'Tarjeta',
      tags: [],
      cuenta_pagos: false,
      plan_total: null,
      every_n: 2,
      unit: 'week',
      first_dates: ['2027-02-15'],
      ends_on: '2027-12-31',
    };
    expect(await updatePayment(id, changed, USER, TODAY)).toEqual({ id });
    const { importe: newAmount, ...newFields } = changed;
    expect(await read(id)).toMatchObject({ ...newFields, amount: newAmount });
  });

  it('stores the half of a shared payment', async () => {
    const shared = { plataforma_pago: 'Joyntlanda', importe: 12.51 };
    const id = await create(shared);
    expect((await read(id)).amount).toBe(6.255);
    await updatePayment(id, { ...GYM, ...shared, importe: 20 }, USER, TODAY);
    expect((await read(id)).amount).toBe(10);
  });

  it('changes nothing of the dates when only the amount is corrected', async () => {
    const id = await create();
    await saveLine(id, '2027-01-31');
    const rhythm = async () =>
      await query(
        `SELECT frequency, dia, every_n, unit, first_dates::text[] AS first_dates,
                starts_on::text AS starts_on, ends_on::text AS ends_on
           FROM recurring_records WHERE id = $1`,
        [id],
      );
    await query(
      `UPDATE recurring_records SET starts_on = '2027-01-10' WHERE id = $1`,
      [id],
    );
    const before = await rhythm();

    expect(
      await updatePayment(id, { ...GYM, importe: 37 }, USER, TODAY),
    ).toEqual({ id });
    expect(await rhythm()).toEqual(before);
    const payment = await read(id);
    expect(payment).toMatchObject({
      amount: 37,
      first_dates: ['2027-01-31'],
      starts_on: '2027-01-10',
    });
    expect(toRecord(payment, [], TODAY).next_dates).toEqual(['2027-02-28']);
  });

  it('counts again from a new date, after what is saved', async () => {
    const id = await create({ name: 'Internet', first_dates: ['2027-01-03'] });
    await saveLine(id, '2027-01-20');
    const move = async (day: string) =>
      await updatePayment(
        id,
        { ...GYM, name: 'Internet', first_dates: [day] },
        USER,
        TODAY,
      );

    expect(await move('2027-01-20')).toEqual({
      error: 'Ya está guardado hasta el 20 ene 2027. Elige un día posterior.',
      status: 422,
    });
    expect((await read(id)).first_dates).toEqual(['2027-01-03']);

    expect(await move('2027-02-22')).toEqual({ id });
    const payment = await read(id);
    expect(payment.lines.map((line) => line.due_date)).toEqual(['2027-01-20']);
    expect(toRecord(payment, [], TODAY).next_dates).toEqual(['2027-02-22']);
  });

  it.each([
    ['no date', { first_dates: [] }, 'Di cuándo es el próximo pago.'],
    [
      'a date before 2027',
      { first_dates: ['2026-12-31'] },
      'Elige un día entre el 1 ene 2027 y el 31 dic 2099.',
    ],
    [
      'two dates on one day',
      { first_dates: ['2027-01-28', '2027-01-31'] },
      'Elige dos días distintos del mes.',
    ],
    [
      'an end before the first date',
      { ends_on: '2027-01-30' },
      'Termina antes del próximo pago.',
    ],
  ])('refuses %s', async (_name, fields, error) => {
    expect(await createPayment({ ...GYM, ...fields }, USER)).toEqual({
      error,
      status: 422,
    });
    expect(await listPayments(USER)).toEqual([]);
  });

  it('leaves an old payment without a date as it is', async () => {
    const [{ id }] = await query<{ id: string }>(
      `INSERT INTO recurring_records (name, amount, every_n, unit, user_id)
       VALUES ('Seguro coche', 400, 12, 'month', $1) RETURNING id`,
      [USER],
    );
    const undated = { ...GYM, every_n: 12, first_dates: [], importe: 420 };
    expect(await updatePayment(id, undated, USER, TODAY)).toEqual({ id });
    expect(await read(id)).toMatchObject({ amount: 420, first_dates: [] });
  });

  it('asks for no month of the pause', async () => {
    const music = { ...GYM, name: 'Música', first_dates: ['2027-01-14'] };
    const id = await create({ ...music, active: false });
    const today = '2027-04-20';
    await updatePayment(id, music, USER, today);
    const payment = await read(id);
    expect(payment.starts_on).toBe(today);
    expect(toRecord(payment, [], today).next_dates).toEqual(['2027-05-14']);

    // A new date counts from itself.
    const moved = { ...music, first_dates: ['2027-05-20'] };
    await updatePayment(id, moved, USER, today);
    expect((await read(id)).starts_on).toBeNull();
  });

  it.each([
    ['a later one', '2027-04-25', '2027-04-20'],
    ['an earlier one', '2027-04-18', '2027-04-18'],
  ])(
    'keeps the pause for the date that stays, next to %s',
    async (_name, day, startsOn) => {
      const salary = { ...GYM, first_dates: ['2027-01-02', '2027-01-16'] };
      const id = await create({ ...salary, active: false });
      await updatePayment(id, salary, USER, '2027-04-20');
      await updatePayment(
        id,
        { ...salary, first_dates: ['2027-01-02', day] },
        USER,
        '2027-04-21',
      );
      expect((await read(id)).starts_on).toBe(startsOn);
    },
  );

  it('refuses the name of a payment that counts', async () => {
    await create({ name: 'Robot de cocina', cuenta_pagos: true });
    const clash = {
      error:
        'Ya hay un pago que se llama «Robot de cocina», y uno de los dos cuenta sus pagos. Dale otro nombre.',
      status: 409,
    };
    expect(
      await createPayment({ ...GYM, name: 'robot de COCINA' }, USER),
    ).toEqual(clash);

    // Another kind is fine, and so is another user.
    await create({ name: 'robot de COCINA', accion: 'Ingreso' });
    await create({ name: 'Robot de cocina' }, OTHER_USER);

    const id = await create();
    expect(
      await updatePayment(id, { ...GYM, name: 'Robot de cocina' }, USER, TODAY),
    ).toEqual(clash);
    expect((await read(id)).name).toBe('Gimnasio');
  });

  it('refuses to count one of two payments with the same name', async () => {
    await create({ active: false });
    const id = await create();
    expect(
      await updatePayment(id, { ...GYM, cuenta_pagos: true }, USER, TODAY),
    ).toMatchObject({ status: 409 });
  });

  it('leaves an old pair with the same name alone when only the amount changes', async () => {
    const id = await create();
    const other = await create();
    await query(
      'UPDATE recurring_records SET cuenta_pagos = true WHERE id = $1',
      [other],
    );
    expect(
      await updatePayment(id, { ...GYM, importe: 40 }, USER, TODAY),
    ).toEqual({ id });
    expect((await read(id)).amount).toBe(40);
  });

  it('stores a payment and the link to its entry, or nothing', async () => {
    const entry_id = await saveEntry('2026-03-14T12:00:00.000Z');
    const car = {
      name: 'Seguro coche',
      every_n: 12,
      first_dates: ['2026-03-14'],
      entry_id,
    };
    const id = await create(car);
    const payment = await read(id);
    expect(payment.lines).toEqual([
      { due_date: '2026-03-14', entry_id, found: true },
    ]);
    expect(toRecord(payment, [], TODAY).next_dates).toEqual(['2027-03-14']);
    await deletePayment(id, USER);

    // The line cannot be stored: the payment must not stay without it. Only for
    // this entry, because other tests use the table at the same time.
    await query(
      `CREATE FUNCTION no_line() RETURNS trigger LANGUAGE plpgsql AS
         $$ BEGIN RAISE EXCEPTION 'no line'; END $$`,
      [],
    );
    try {
      await query(
        `CREATE TRIGGER no_line BEFORE INSERT ON recurring_due_dates
           FOR EACH ROW WHEN (NEW.entry_id = '${entry_id}')
           EXECUTE FUNCTION no_line()`,
        [],
      );
      await expect(create(car)).rejects.toThrow('no line');
    } finally {
      await query('DROP FUNCTION no_line() CASCADE', []);
    }
    expect(await listPayments(USER)).toEqual([]);
  });

  it('links the day of the entry when the payment starts on another one', async () => {
    const entry_id = await saveEntry('2027-01-20T12:00:00.000Z');
    const id = await create({ first_dates: ['2027-02-22'], entry_id });
    expect(await read(id)).toMatchObject({
      first_dates: ['2027-02-22'],
      lines: [{ due_date: '2027-01-20', entry_id, found: true }],
    });
  });

  it('names the payment of each entry, and none for its copy', async () => {
    const entry_id = await saveEntry('2026-03-14T12:00:00.000Z');
    const id = await create({
      every_n: 12,
      first_dates: ['2026-03-14'],
      entry_id,
    });
    await duplicateEntryById(entry_id, USER, { via: 'app' });

    const { entries } = await findEntries({ page: 1, itemsPerPage: 10 }, USER);
    expect(entries).toHaveLength(2);
    for (const entry of entries) {
      expect(entry.recurrente).toEqual(
        entry.id === entry_id ? { id, texto: 'Cada año, 14 mar' } : null,
      );
    }
  });

  it('never names the payment of another user', async () => {
    const entry_id = await saveEntry('2027-01-31T12:00:00.000Z', OTHER_USER);
    await create({ entry_id }, OTHER_USER);
    expect(await withRecurring([{ id: entry_id }], USER)).toEqual([
      { id: entry_id, recurrente: null },
    ]);

    // A line that joins two users names nothing for either of them.
    const own = await saveEntry('2027-01-31T12:00:00.000Z');
    const foreign = await create({}, OTHER_USER);
    await query(
      `INSERT INTO recurring_due_dates (record_id, due_date, entry_id)
       VALUES ($1, '2027-01-31', $2)`,
      [foreign, own],
    );
    for (const user of [USER, OTHER_USER]) {
      expect(await withRecurring([{ id: own }], user)).toEqual([
        { id: own, recurrente: null },
      ]);
    }
  });

  it('refuses the entry of another user, and one that has a link', async () => {
    const foreign = await saveEntry('2027-01-31T12:00:00.000Z', OTHER_USER);
    expect(await createPayment({ ...GYM, entry_id: foreign }, USER)).toEqual({
      error: 'Esta entrada ya no existe.',
      status: 404,
    });
    expect(await listPayments(USER)).toEqual([]);

    const entry_id = await saveEntry('2027-01-31T12:00:00.000Z');
    const id = await create({ entry_id });
    expect(
      await createPayment({ ...GYM, name: 'Otro', entry_id }, USER),
    ).toEqual({
      error: 'Esta entrada ya es de un pago recurrente.',
      status: 409,
    });
    expect((await listPayments(USER)).map((p) => p.id)).toEqual([id]);
  });

  it('cannot change or delete the payment of another user', async () => {
    const id = await create({}, OTHER_USER);
    const before = await read(id, OTHER_USER);
    expect(
      await updatePayment(id, { ...GYM, importe: 1 }, USER, TODAY),
    ).toMatchObject({ status: 404 });
    expect(await deletePayment(id, USER)).toBe(false);
    expect(await read(id, OTHER_USER)).toEqual(before);
  });

  it('leaves the entries when a payment is deleted', async () => {
    const entry_id = await saveEntry('2027-01-31T12:00:00.000Z');
    const id = await create({ entry_id });
    expect(await deletePayment(id, USER)).toBe(true);
    expect(await listPayments(USER)).toEqual([]);
    expect(
      await query('SELECT id FROM finance_entries WHERE user_id = $1', [USER]),
    ).toEqual([{ id: entry_id }]);
    expect(await deletePayment(id, USER)).toBe(false);
  });
});
