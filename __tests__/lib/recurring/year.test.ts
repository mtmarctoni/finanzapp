import { storedOf } from '@/lib/recurring/amount';
import { planPayments } from '@/lib/recurring/plan';
import { dueDates, FIRST_DAY } from '@/lib/recurring/rhythm';

import { YEAR_LIST } from './year-list';

const COLUMN = { Ingreso: 0, Gasto: 1, Inversión: 2 } as const;
const PLAN_LEFT = 200;

it('adds up the year 2027, month by month', () => {
  expect(YEAR_LIST).toHaveLength(30);

  // In half cents, so that the sums are exact.
  const months = Array.from({ length: 12 }, () => [0, 0, 0]);
  for (const row of YEAR_LIST) {
    const days = dueDates(row, FIRST_DAY, '2027-12-31');
    const parts =
      row.name === 'Robot de cocina'
        ? planPayments(days, row.importe, PLAN_LEFT)
        : days.map((due_date) => ({ due_date, importe: row.importe }));
    for (const part of parts) {
      const month = Number(part.due_date.slice(5, 7)) - 1;
      months[month][COLUMN[row.accion]] += Math.round(
        storedOf(part.importe, row) * 200,
      );
    }
  }
  const euros = (sums: number[]) => sums.map((sum) => sum / 200);
  const byMonth = months.map(euros);
  const year = euros(
    [0, 1, 2].map((kind) => months.reduce((sum, m) => sum + m[kind], 0)),
  );

  // Income, expenses, investment.
  expect(byMonth).toEqual([
    [2200, 2184.88, 400],
    [2200, 1548.88, 400],
    [2200, 1904.88, 425],
    [2200, 2078.88, 400],
    [2200, 1484.88, 425],
    [4000, 1758.88, 400],
    [2200, 2139.88, 400],
    [2200, 1448.88, 425],
    [2200, 1669.88, 400],
    [2200, 2092.88, 400],
    [2200, 1794.88, 425],
    [4000, 1448.88, 900],
  ]);
  expect(year).toEqual([30000, 21556.56, 5400]);
});
