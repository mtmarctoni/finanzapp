import type { Schedule } from '@/lib/recurring/rhythm';

export interface ListedPayment extends Schedule {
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

/** 30 invented payments of the year 2027. */
export const YEAR_LIST: readonly ListedPayment[] = [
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
