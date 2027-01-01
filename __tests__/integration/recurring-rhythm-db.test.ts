/**
 * @jest-environment node
 */
/**
 * When a payment of Recurrentes comes, and its lines in `recurring_due_dates`,
 * on a real Postgres (see real-database.ts). The version that is live writes
 * `frequency` and `dia`, and the new one writes the rhythm. A trigger keeps both
 * the same.
 */
import { randomUUID } from 'node:crypto';

import { withClient } from '@/lib/db';
import { insertEntry } from '@/lib/entries/repo';

import { describeDb } from './real-database';

const USER = `recurring-rhythm-it-${randomUUID()}`;

async function query<T>(text: string, values: unknown[]): Promise<T[]> {
  return await withClient(
    async (client) => (await client.query(text, values)).rows as T[],
  );
}

/** A payment as the version that is live saves it. */
async function saveOld(name: string, frequency: string, dia: number) {
  await query(
    `INSERT INTO recurring_records (name, amount, frequency, dia, user_id)
     VALUES ($1, 42, $2, $3, $4)`,
    [name, frequency, dia, USER],
  );
}

/** A payment as the new version saves it. */
async function saveNew(
  name: string,
  every: number,
  unit: string,
  dates: string[],
): Promise<string> {
  const [{ id }] = await query<{ id: string }>(
    `INSERT INTO recurring_records (name, amount, every_n, unit, first_dates, user_id)
     VALUES ($1, 42, $2, $3, $4::date[], $5) RETURNING id`,
    [name, every, unit, dates, USER],
  );
  return id;
}

async function row(name: string): Promise<unknown[]> {
  const [found] = await query<{
    frequency: string;
    dia: number;
    every_n: number;
    unit: string;
    first_dates: string[];
  }>(
    `SELECT frequency, dia, every_n, unit, first_dates::text[] AS first_dates
       FROM recurring_records WHERE user_id = $1 AND name = $2`,
    [USER, name],
  );
  const { frequency, dia, every_n, unit, first_dates } = found;
  return [frequency, dia, every_n, unit, first_dates];
}

async function saveEntry(): Promise<string> {
  return await insertEntry(
    {
      fecha: '2027-01-12T12:00:00.000Z',
      tipo: 'Ocio',
      accion: 'Gasto',
      que: 'Gimnasio',
      plataforma_pago: 'Tarjeta',
      cantidad: 42,
    },
    USER,
    { via: 'app' },
  );
}

async function link(recordId: string, dueDate: string, entryId: string | null) {
  await query(
    `INSERT INTO recurring_due_dates (record_id, due_date, entry_id)
     VALUES ($1, $2, $3)`,
    [recordId, dueDate, entryId],
  );
}

async function dueDatesOf(recordId: string): Promise<string[]> {
  const lines = await query<{ due_date: string }>(
    `SELECT due_date::text AS due_date FROM recurring_due_dates
      WHERE record_id = $1 ORDER BY recurring_due_dates.due_date`,
    [recordId],
  );
  return lines.map((line) => line.due_date);
}

describeDb('the dates of a payment', [USER], () => {
  afterEach(async () => {
    for (const table of [
      'recurring_records',
      'finance_entries',
      'entry_changes',
    ]) {
      await query(`DELETE FROM ${table} WHERE user_id = $1`, [USER]);
    }
  });

  it('takes what the old version saves', async () => {
    await saveOld('monthly 12', 'monthly', 12);
    await saveOld('yearly 9', 'yearly', 9);
    expect(await row('monthly 12')).toEqual([
      'monthly',
      12,
      1,
      'month',
      ['2027-01-12'],
    ]);
    expect(await row('yearly 9')).toEqual(['yearly', 9, 12, 'month', []]);

    // As after a step back to that version.
    await query(
      'UPDATE recurring_records SET dia = 15 WHERE user_id = $1 AND name = $2',
      [USER, 'monthly 12'],
    );
    expect(await row('monthly 12')).toEqual([
      'monthly',
      15,
      1,
      'month',
      ['2027-01-15'],
    ]);
  });

  it.each([
    [3, 'month', ['2027-01-20'], 'monthly', 20],
    [12, 'month', ['2027-03-14'], 'yearly', 14],
    [1, 'month', ['2027-01-02', '2027-01-16'], 'biweekly', 2],
    [1, 'week', ['2027-01-04'], 'weekly', 4],
  ])(
    'gives the old version the nearest word: %s %s',
    async (every, unit, dates, frequency, dia) => {
      await saveNew('Agua', every, unit, dates);
      expect(await row('Agua')).toEqual([frequency, dia, every, unit, dates]);
    },
  );

  it('keeps the rhythm when the old version saves only another name', async () => {
    await saveNew('Agua', 3, 'month', ['2027-01-20']);
    // That version sends all its fields, also the ones that stay the same.
    await query(
      `UPDATE recurring_records SET name = 'Agua y luz', frequency = 'monthly', dia = 20
        WHERE user_id = $1`,
      [USER],
    );
    expect(await row('Agua y luz')).toEqual([
      'monthly',
      20,
      3,
      'month',
      ['2027-01-20'],
    ]);
  });

  it('asks for no saved month again when the old version changes the day', async () => {
    const payment = await saveNew('Gimnasio', 1, 'month', ['2027-01-12']);
    await link(payment, '2027-01-12', await saveEntry());
    await link(payment, '2027-02-12', null);
    await saveNew('Agua', 1, 'month', ['2027-01-20']);

    await query('UPDATE recurring_records SET dia = 15 WHERE user_id = $1', [
      USER,
    ]);

    // Otherwise 15 January is open, next to the saved 12 January.
    expect(
      await query(
        `SELECT name, first_dates::text[] AS first_dates, starts_on::text AS starts_on
           FROM recurring_records WHERE user_id = $1 ORDER BY name`,
        [USER],
      ),
    ).toEqual([
      { name: 'Agua', first_dates: ['2027-01-15'], starts_on: null },
      {
        name: 'Gimnasio',
        first_dates: ['2027-01-15'],
        starts_on: '2027-03-01',
      },
    ]);
  });

  it('refuses a second entry for a due date, and a second due date for an entry', async () => {
    const payment = await saveNew('Gimnasio', 1, 'month', ['2027-01-12']);
    const first = await saveEntry();
    const second = await saveEntry();
    await link(payment, '2027-01-12', first);

    await expect(link(payment, '2027-01-12', second)).rejects.toMatchObject({
      code: '23505',
    });
    await expect(link(payment, '2027-02-12', first)).rejects.toMatchObject({
      code: '23505',
    });
    expect(await dueDatesOf(payment)).toEqual(['2027-01-12']);
  });

  it('drops the line with its entry, and the lines with their payment', async () => {
    const payment = await saveNew('Gimnasio', 1, 'month', ['2027-01-12']);
    const gone = await saveEntry();
    const stays = await saveEntry();
    await link(payment, '2027-01-12', gone);
    await link(payment, '2027-02-12', stays);
    await link(payment, '2027-03-12', null);

    await query('DELETE FROM finance_entries WHERE id = $1', [gone]);
    expect(await dueDatesOf(payment)).toEqual(['2027-02-12', '2027-03-12']);

    await query('DELETE FROM recurring_records WHERE id = $1', [payment]);
    expect(await dueDatesOf(payment)).toEqual([]);
    expect(
      await query('SELECT id FROM finance_entries WHERE user_id = $1', [USER]),
    ).toEqual([{ id: stays }]);
  });
});
