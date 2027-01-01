import type { CountedEntry } from '@/lib/entries/payments';
import { storedOf } from '@/lib/recurring/amount';
import type { EntryToMatch } from '@/lib/recurring/match';
import { buildMonth } from '@/lib/recurring/month';
import type { Payment } from '@/lib/recurring/repo';
import { monthSums, rowKey } from '@/lib/recurring/sums';
import type { Month, MonthRow } from '@/types/recurring';

import { YEAR_LIST } from './year-list';

type Entry = EntryToMatch & { tipo: string };
type Built = Omit<Month, 'payments'>;

const PAYMENTS: readonly Payment[] = YEAR_LIST.map(
  ({ importe, ...listed }, index) => ({
    ...listed,
    id: `p${index}`,
    tipo: 'Casa',
    detalle2: '',
    quien: 'Yo',
    tags: [],
    amount: storedOf(importe, listed),
    cuenta_pagos: listed.name === 'Robot de cocina',
    plan_total: listed.name === 'Robot de cocina' ? 1200 : null,
    refused_entries: [],
    lines: [],
  }),
);
const idOf = (name: string) => PAYMENTS.find((p) => p.name === name)?.id ?? '';

/** The list of the year, with other fields for one payment. */
const withPayment = (name: string, fields: Partial<Payment>) =>
  PAYMENTS.map((p) => (p.name === name ? { ...p, ...fields } : p));

const entry = (
  id: string,
  que: string,
  dia: string,
  cantidad: number,
  more: Partial<Entry> = {},
): Entry => ({
  id,
  que,
  dia,
  cantidad,
  accion: 'Gasto',
  tipo: 'Casa',
  plataforma_pago: 'Banco',
  detalle1: null,
  detalle2: null,
  ...more,
});

const ENTRIES = [
  entry('alquiler', 'Alquiler', '2027-01-01', 850),
  entry('internet', 'Internet', '2027-01-04', 42),
];
/** Ten parts of 2026 with 100 each. */
const TEN: CountedEntry[] = Array.from({ length: 10 }, (_, i) => ({
  id: `r${i}`,
  dia: `2026-${String(i + 3).padStart(2, '0')}-07`,
  whole: 100,
}));

const month = (
  mes: string,
  {
    payments = PAYMENTS,
    entries = ENTRIES,
    robot = TEN,
    today = '2027-01-05',
  }: {
    payments?: readonly Payment[];
    entries?: readonly Entry[];
    robot?: readonly CountedEntry[];
    today?: string;
  } = {},
): Built =>
  buildMonth({
    mes,
    today,
    payments,
    entries,
    counted: new Map([[idOf('Robot de cocina'), robot]]),
  });

function row(built: Built, name: string): MonthRow {
  // Undefined when it is not there; the tests ask for that too.
  return built.rows.find((r) => r.record_id === idOf(name)) as MonthRow;
}

const line = (due_date: string, entry_id: string | null, found = false) => ({
  due_date,
  entry_id,
  found,
});

describe('the list of the year, on 5 January', () => {
  const january = month('2027-01');

  it('shows what is open and what is there already', () => {
    const states: Record<string, number> = {};
    for (const { state } of january.rows) {
      states[state] = (states[state] ?? 0) + 1;
    }
    expect(states).toEqual({ open: 19, found: 2 });
    expect(january).toMatchObject({ begun: true, before: null });
  });

  it('adds up the five sums', () => {
    expect(monthSums(january.rows)).toEqual({
      ingresos: 2200,
      gastos: 2184.88,
      ahorro: 15.12,
      inversion: 400,
      libre: -384.88,
    });
  });

  it('follows what is typed', () => {
    const luz = rowKey(row(january, 'Luz'));
    expect(monthSums(january.rows, new Map([[luz, 51.37]])).gastos).toBe(
      2188.25,
    );
    expect(monthSums(january.rows, new Map([[luz, NaN]])).gastos).toBe(2136.88);
  });

  it('says what is late', () => {
    expect(
      january.rows.filter((r) => r.late).map((r) => `${r.due_date} ${r.name}`),
    ).toEqual(['2027-01-02 Fondo indexado', '2027-01-04 Cripto']);
  });

  it('sorts by day and then by name', () => {
    expect(
      january.rows.slice(-4).map((r) => `${r.due_date} ${r.name}`),
    ).toEqual([
      '2027-01-30 IVA',
      '2027-01-31 Cuota autónomo',
      '2027-01-31 Gimnasio',
      '2027-01-31 Nómina',
    ]);
  });

  it('names the entry that is there, and the whole of a shared payment', () => {
    expect(row(january, 'Internet').entry).toEqual({
      id: 'internet',
      dia: '2027-01-04',
      was_there: true,
    });
    expect(row(january, 'Súper compartido')).toMatchObject({
      importe: 200,
      shared: true,
    });
  });

  it('numbers the parts of a plan, and ends it', () => {
    expect(row(january, 'Robot de cocina').plan).toEqual({
      numero: 11,
      left: 100,
    });
    expect(row(january, 'Luz').plan).toBeNull();
    expect(row(month('2027-02'), 'Robot de cocina').plan).toEqual({
      numero: 12,
      left: 0,
    });
    expect(row(month('2027-03'), 'Robot de cocina')).toBeUndefined();
  });

  it('says in February what is open in January', () => {
    expect(month('2027-02')).toMatchObject({
      begun: false,
      before: { mes: '2027-01', missing: 19, unconfirmed: 2 },
    });
  });

  it('says nothing of a month before that has not begun', () => {
    expect(month('2027-03').before).toBeNull();
  });
});

it('proposes the rest for the last part of a plan', () => {
  const payments = withPayment('Robot de cocina', { plan_total: 1050 });
  expect(row(month('2027-01', { payments }), 'Robot de cocina')).toMatchObject({
    importe: 50,
    plan: { numero: 11, left: 0 },
  });
});

it('numbers a payment without a known end', () => {
  const payments = withPayment('Robot de cocina', { plan_total: null });
  expect(row(month('2027-03', { payments }), 'Robot de cocina').plan).toEqual({
    numero: 13,
    left: null,
  });
});

it('proposes whole cents for an old amount with more decimals', () => {
  const payments = withPayment('Luz', { amount: 33.333 });
  expect(row(month('2027-01', { payments }), 'Luz').importe).toBe(33.33);
});

describe('"este mes no"', () => {
  it('counts nothing', () => {
    const payments = withPayment('Agua', { lines: [line('2027-01-20', null)] });
    const january = month('2027-01', { payments });
    expect(row(january, 'Agua')).toMatchObject({
      state: 'skipped',
      importe: 36,
      entry: null,
      late: false,
    });
    expect(monthSums(january.rows).gastos).toBe(2148.88);
  });

  it('moves the end of a plan by one due date', () => {
    const payments = withPayment('Robot de cocina', {
      lines: [line('2027-01-07', null)],
    });
    const plan = (mes: string) =>
      (row(month(mes, { payments }), 'Robot de cocina') as MonthRow | undefined)
        ?.plan;
    expect(plan('2027-02')).toEqual({ numero: 11, left: 100 });
    expect(plan('2027-03')).toEqual({ numero: 12, left: 0 });
    expect(plan('2027-04')).toBeUndefined();
  });
});

it('keeps the last part of a plan that came by screenshot', () => {
  const payments = withPayment('Robot de cocina', {
    lines: [line('2027-01-07', 'r10')],
  });
  const shown = {
    payments,
    // Its name is not the one that "Contar pagos" looks for.
    entries: [entry('shot', 'ROBOT DE COCINA', '2027-02-08', 100)],
    robot: [...TEN, { id: 'r10', dia: '2027-01-07', whole: 100 }],
  };
  expect(row(month('2027-02', shown), 'Robot de cocina')).toMatchObject({
    state: 'found',
    name: 'ROBOT DE COCINA',
    plan: { numero: 12, left: 0 },
  });
  expect(row(month('2027-03', shown), 'Robot de cocina')).toBeUndefined();
});

it('shows a saved row as its entry is now', () => {
  const payments = withPayment('Cripto', {
    lines: [line('2027-01-04', 'extra')],
  });
  const entries = [
    ...ENTRIES,
    entry('extra', 'Cripto extra', '2027-01-04', 30, { tipo: 'Ocio' }),
  ];
  const { rows } = month('2027-01', { payments, entries });
  const saved = rows.filter((r) => r.state === 'saved');
  expect(saved).toMatchObject([
    {
      name: 'Cripto extra',
      accion: 'Gasto',
      tipo: 'Ocio',
      importe: 30,
      entry: { id: 'extra', dia: '2027-01-04', was_there: false },
    },
  ]);
  expect(monthSums(saved)).toMatchObject({ gastos: 30, inversion: 0 });
});

it('shows the line of a paused payment, and no new due date', () => {
  const payments = withPayment('Películas', {
    lines: [line('2027-01-18', 'cine', true)],
  });
  const entries = [entry('cine', 'Películas', '2027-01-18', 13.99)];
  const shown = { payments, entries };
  expect(row(month('2027-01', shown), 'Películas')).toMatchObject({
    state: 'saved',
    entry: { was_there: true },
  });
  expect(row(month('2027-02', shown), 'Películas')).toBeUndefined();
});

it('names the entry that "No es este" refused', () => {
  const payments = withPayment('Cripto', {
    unit: 'month',
    first_dates: ['2027-01-12'],
    refused_entries: ['deleted', 'bitcoin'],
  });
  const entries = [
    entry('bitcoin', 'Cripto', '2027-01-04', 25, { accion: 'Inversión' }),
  ];
  expect(row(month('2027-01', { payments, entries }), 'Cripto')).toMatchObject({
    state: 'open',
    refused: { id: 'bitcoin', dia: '2027-01-04' },
  });
});

it('gives an entry of February to February, also when January is on screen', () => {
  const rent = entry('rent', 'Alquiler', '2027-02-01', 850);
  const january = month('2027-01', { entries: [rent] });
  expect(row(january, 'Alquiler').state).toBe('open');
  expect(row(month('2027-02', { entries: [rent] }), 'Alquiler').state).toBe(
    'found',
  );
});
