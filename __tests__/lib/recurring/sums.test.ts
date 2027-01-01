import {
  monthSums,
  monthToShow,
  rowKey,
  shiftMonth,
} from '@/lib/recurring/sums';
import type { MonthRow } from '@/types/recurring';

// Today is 2027-02-01.
it.each([
  [undefined, '2027-02'],
  ['abc', '2027-02'],
  ['2027-13', '2027-02'],
  [['2027-01'], '2027-02'],
  ['2026-12', '2027-01'],
  ['2027-01', '2027-01'],
  ['2032-02', '2032-02'],
  ['2032-03', '2027-02'],
  ['2021-01', '2027-02'],
])('opens %j as %s', (raw, mes) =>
  expect(monthToShow(raw, '2027-02-01')).toBe(mes),
);

it('opens January 2027 before it has begun', () => {
  expect(monthToShow(undefined, '2026-12-31')).toBe('2027-01');
});

it.each([
  ['2027-01', -1, '2026-12'],
  ['2027-12', 1, '2028-01'],
  ['2027-02', 60, '2032-02'],
])('moves %s by %i to %s', (mes, months, moved) => {
  expect(shiftMonth(mes, months)).toBe(moved);
});

describe('monthSums', () => {
  const row = (fields: Partial<MonthRow>): MonthRow => ({
    record_id: 'p1',
    due_date: '2027-01-12',
    state: 'open',
    name: 'Luz',
    accion: 'Gasto',
    tipo: 'Casa',
    plataforma_pago: 'Banco',
    shared: false,
    importe: 48,
    late: false,
    plan: null,
    entry: null,
    refused: null,
    ...fields,
  });

  it('counts the half of a shared payment, also of what is typed', () => {
    const shared = row({ shared: true, importe: 12.51 });
    expect(monthSums([shared]).gastos).toBe(6.255);
    const typed = new Map([[rowKey(shared), 20.01]]);
    expect(monthSums([shared], typed).gastos).toBe(10.005);
  });

  it('takes what is typed only for an open row', () => {
    const rows = [
      row({ state: 'saved' }),
      row({ record_id: 'p2', state: 'skipped' }),
    ];
    const typed = new Map(rows.map((r) => [rowKey(r), 1000]));
    expect(monthSums(rows, typed).gastos).toBe(48);
  });

  it('is exact where euros are not', () => {
    const rows = [
      row({ accion: 'Ingreso', importe: 0.3 }),
      row({ importe: 0.1 }),
      row({ accion: 'Inversión', importe: 0.2 }),
    ];
    expect(monthSums(rows)).toEqual({
      ingresos: 0.3,
      gastos: 0.1,
      ahorro: 0.2,
      inversion: 0.2,
      libre: 0,
    });
  });
});
