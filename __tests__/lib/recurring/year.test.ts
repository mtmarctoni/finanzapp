import { storedOf } from '@/lib/recurring/amount';
import { planPayments } from '@/lib/recurring/plan';
import { dueDates, FIRST_DAY, type Schedule } from '@/lib/recurring/rhythm';

interface ListedPayment extends Schedule {
  name: string;
  accion: 'Ingreso' | 'Gasto' | 'Inversión';
  plataforma_pago: string;
  detalle1: string;
  /** The whole payment. */
  importe: number;
}

const payment = (
  accion: ListedPayment['accion'],
  name: string,
  importe: number,
  first_dates: string[],
  more: Partial<ListedPayment> = {},
): ListedPayment => ({
  name,
  accion,
  importe,
  plataforma_pago: 'Banco',
  detalle1: '',
  every_n: 1,
  unit: 'month',
  first_dates,
  active: true,
  starts_on: null,
  ends_on: null,
  ...more,
});

const EVERY_YEAR = { every_n: 12 };

/** 30 invented payments. */
const YEAR_LIST: readonly ListedPayment[] = [
  payment('Ingreso', 'Nómina', 1100, ['2027-01-15', '2027-01-31']),
  payment('Gasto', 'Alquiler', 850, ['2027-01-01']),
  payment('Gasto', 'Comunidad', 69.9, ['2027-01-05']),
  payment('Gasto', 'Luz', 48, ['2027-01-12']),
  payment('Gasto', 'Internet', 42, ['2027-01-03']),
  payment('Gasto', 'Gimnasio', 35, ['2027-01-31']),
  payment('Gasto', 'Música', 10.99, ['2027-01-08']),
  payment('Gasto', 'Nube', 2.99, ['2027-01-22']),
  payment('Gasto', 'Películas', 13.99, ['2027-01-18'], { active: false }),
  payment('Gasto', 'Cuota autónomo', 230, ['2027-01-31']),
  // A plan: 200 € of it are left on 1 January.
  payment('Gasto', 'Robot de cocina', 100, ['2027-01-07']),
  payment('Gasto', 'Súper compartido', 200, ['2027-01-10'], {
    plataforma_pago: 'Joyntlanda',
  }),
  payment('Inversión', 'Fondo indexado', 300, ['2027-01-02']),
  payment('Gasto', 'Agua', 36, ['2027-01-20'], { every_n: 2 }),
  payment('Gasto', 'Limpieza', 30, ['2027-01-08'], {
    every_n: 2,
    unit: 'week',
  }),
  payment('Inversión', 'Cripto', 25, ['2027-01-04'], { unit: 'week' }),
  payment('Ingreso', 'Paga extra de junio', 1800, ['2027-06-30'], EVERY_YEAR),
  payment(
    'Ingreso',
    'Paga extra de diciembre',
    1800,
    ['2027-12-20'],
    EVERY_YEAR,
  ),
  payment('Gasto', 'IVA', 600, ['2027-01-30'], EVERY_YEAR),
  payment('Gasto', 'IVA', 600, ['2027-04-20'], EVERY_YEAR),
  payment('Gasto', 'IVA', 600, ['2027-07-20'], EVERY_YEAR),
  payment('Gasto', 'IVA', 600, ['2027-10-20'], EVERY_YEAR),
  payment('Gasto', 'Seguro coche', 420, ['2027-03-14'], EVERY_YEAR),
  payment('Gasto', 'Seguro hogar', 185, ['2027-09-02'], EVERY_YEAR),
  payment('Gasto', 'IBI', 310, ['2027-06-01'], EVERY_YEAR),
  payment('Gasto', 'IBI', 310, ['2027-11-01'], EVERY_YEAR),
  payment('Gasto', 'Dominio web', 14, ['2027-10-27'], EVERY_YEAR),
  payment('Gasto', 'Compras Plus', 55, ['2027-07-09'], EVERY_YEAR),
  payment('Inversión', 'Plan de pensiones', 500, ['2027-12-15'], EVERY_YEAR),
  payment('Gasto', 'Antivirus', 60, ['2028-05-05'], { every_n: 24 }),
];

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
