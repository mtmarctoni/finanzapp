import type { CountedEntry } from '@/lib/entries/payments';
import { toRecord } from '@/lib/recurring/record';
import type { Payment } from '@/lib/recurring/repo';

const today = '2027-02-05';

/** An invented payment of every month. */
function payment(fields: Partial<Payment>): Payment {
  return {
    id: 'p1',
    name: 'Gimnasio',
    accion: 'Gasto',
    tipo: 'Salud',
    detalle1: '',
    detalle2: '',
    quien: 'Yo',
    tags: [],
    plataforma_pago: 'Banco',
    amount: 35,
    cuenta_pagos: false,
    plan_total: null,
    refused_entries: [],
    lines: [],
    every_n: 1,
    unit: 'month',
    first_dates: ['2027-01-14'],
    active: true,
    starts_on: null,
    ends_on: null,
    ...fields,
  };
}

const saved = (due_date: string, entry_id = `entry ${due_date}`) => ({
  due_date,
  entry_id,
  found: false,
});
const skipped = (due_date: string) => ({
  due_date,
  entry_id: null,
  found: false,
});

/** Entries of 2026 with 100 each. */
const entries = (count: number): CountedEntry[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `r${i}`,
    dia: `2026-${String(i + 1).padStart(2, '0')}-07`,
    whole: 100,
  }));

const gym = payment({
  first_dates: ['2027-01-31'],
  lines: [saved('2027-01-31')],
});
const robot = payment({
  name: 'Robot de cocina',
  amount: 100,
  cuenta_pagos: true,
  plan_total: 1200,
  first_dates: ['2027-01-07'],
});

it('shows the next date, and what is saved', () => {
  const record = toRecord(gym, [], today);
  expect(record).toMatchObject({
    first_dates: ['2027-01-31'],
    next_dates: ['2027-02-28'],
    saved_until: '2027-01-31',
    last_date: null,
    paid: 0,
  });
  expect(record).not.toHaveProperty('lines');
  expect(record).not.toHaveProperty('refused_entries');
});

it('gives each of two dates its own next one', () => {
  const salary = payment({
    accion: 'Ingreso',
    first_dates: ['2027-01-02', '2027-01-16'],
    lines: [saved('2027-01-02')],
  });
  expect(toRecord(salary, [], today).next_dates).toEqual([
    '2027-02-02',
    '2027-01-16',
  ]);
});

it('ends a plan when it is paid', () => {
  // 7 January is open, but before this month.
  expect(toRecord(robot, entries(10), today)).toMatchObject({
    next_dates: ['2027-01-07'],
    last_date: '2027-02-07',
    paid: 1000,
    year_total: 100,
  });
  expect(toRecord(robot, entries(12), today)).toMatchObject({
    next_dates: [null],
    paid: 1200,
    year_total: 0,
  });
});

it('ends a plan on its last day when that comes first', () => {
  const ends = { ...robot, ends_on: '2027-06-30' };
  expect(toRecord(ends, [], today).last_date).toBe('2027-06-07');
  expect(
    toRecord(payment({ ends_on: '2027-06-30' }), [], today).last_date,
  ).toBe('2027-06-30');
});

it('finds the next date of a payment of every 5 years', () => {
  const rare = payment({
    every_n: 60,
    first_dates: ['2027-02-28'],
    lines: [saved('2027-02-28')],
  });
  expect(toRecord(rare, [], '2027-02-01').next_dates).toEqual(['2032-02-28']);
});

it('has no next date without a first one', () => {
  const insurance = payment({ every_n: 12, first_dates: [], amount: 420 });
  expect(toRecord(insurance, [], today)).toMatchObject({
    first_dates: [],
    next_dates: [],
    year_total: 0,
  });
});

it('shows a paused payment as if it went on today, and adds nothing', () => {
  const music = payment({ amount: 10.99, active: false });
  expect(toRecord(music, [], today)).toMatchObject({
    next_dates: ['2027-02-14'],
    year_total: 0,
  });
});

describe('the next 12 months', () => {
  it('counts the half of a shared payment', () => {
    const shared = payment({ plataforma_pago: 'Joyntlanda', amount: 100 });
    expect(toRecord(shared, [], today).year_total).toBe(1200);
    // 12.51 a month: twelve halves of 6.255.
    expect(toRecord({ ...shared, amount: 6.255 }, [], today).year_total).toBe(
      75.06,
    );
  });

  it('counts a saved month, and not "este mes no"', () => {
    const lines = [saved('2027-02-14'), skipped('2027-03-14')];
    expect(toRecord(payment({ lines }), [], today).year_total).toBe(35 * 11);
  });

  it('counts what is saved before the date changed', () => {
    const moved = payment({
      first_dates: ['2027-03-22'],
      lines: [saved('2027-02-20')],
    });
    expect(toRecord(moved, [], today).year_total).toBe(35 * 12);
  });

  it('counts the last part of a plan with what it cost', () => {
    const last = {
      ...robot,
      plan_total: 1050,
      lines: [saved('2027-02-07', 'l')],
    };
    const counted = [...entries(10), { id: 'l', dia: '2027-02-07', whole: 50 }];
    expect(toRecord(last, counted, today)).toMatchObject({
      next_dates: [null],
      year_total: 50,
    });
  });
});
