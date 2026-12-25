/** @jest-environment node */

import { fileSpoken, type SpokenInput } from '@/lib/filing/file-spoken';
import {
  listComerciosByPrintedName,
  listLastEntriesAt,
  listPairsAt,
  listUsedComercios,
  otherExpensesCategory,
} from '@/lib/filing/repo';

jest.mock('@/lib/filing/repo', () => ({
  listComerciosByPrintedName: jest.fn(),
  listLastEntriesAt: jest.fn(),
  listPairsAt: jest.fn(),
  listUsedComercios: jest.fn(),
  otherExpensesCategory: jest.fn(),
}));

const linkedMock = jest.mocked(listComerciosByPrintedName);
const historyMock = jest.mocked(listLastEntriesAt);
const pairsAtMock = jest.mocked(listPairsAt);
const comerciosMock = jest.mocked(listUsedComercios);
const otherMock = jest.mocked(otherExpensesCategory);

interface LedgerEntry {
  comercio: string;
  /** `tipo > que`. */
  par: string;
  pago?: string;
}

const pairOf = (par: string) => {
  const [tipo, que] = par.split(' > ');
  return { tipo, que };
};

const times = (count: number, entry: LedgerEntry) =>
  Array.from({ length: count }, () => entry);

/** Every entry is a Gasto, latest first. */
const LEDGER: LedgerEntry[] = [
  ...times(10, { comercio: 'Mercadona', par: 'Comida > Supermercado' }),
  ...times(8, { comercio: 'Repsol', par: 'Casa > Butano', pago: 'Tarjeta' }),
  ...times(2, { comercio: 'Repsol', par: 'Coche > Gasolina', pago: 'Tarjeta' }),
  ...times(2, { comercio: 'Bazar', par: 'Casa > Limpieza' }),
  ...times(4, { comercio: 'Bazar', par: 'Casa > Menaje' }),
  ...times(2, { comercio: 'Bazar', par: 'Ocio > Juegos' }),
  ...times(2, { comercio: 'Bazar', par: 'Compras > Regalos' }),
  { comercio: 'Ferretería Sol', par: 'Casa > Obras', pago: 'Joyntlanda' },
  { comercio: '24/7', par: 'Comida > Snacks', pago: 'Efectivo' },
  { comercio: 'Amazon', par: 'Compras > Online' },
  { comercio: 'Carrefour', par: 'Comida > Supermercado' },
  // Used once, longer ago than the 10 entries that say what is usual.
  { comercio: 'Mercadona', par: 'Casa > Menaje' },
];

const LINKED: Record<string, string[]> = {
  'amzn mktp': ['Amazon'],
  repsol: ['Cepsa'],
};

beforeEach(() => {
  jest.clearAllMocks();
  otherMock.mockResolvedValue('Otros Gastos');
  linkedMock.mockImplementation(async (printed) => LINKED[printed] ?? []);
  comerciosMock.mockResolvedValue(
    [...new Set(LEDGER.map((entry) => entry.comercio))].map((comercio) => ({
      comercio,
      veces: LEDGER.filter((entry) => entry.comercio === comercio).length,
      orden: LEDGER.findIndex((entry) => entry.comercio === comercio) + 1,
    })),
  );
  historyMock.mockImplementation(async (comercios, _userId, accion) =>
    LEDGER.filter(
      (entry) => comercios.includes(entry.comercio) && accion !== 'Ingreso',
    )
      .slice(0, 10)
      .map((entry) => ({
        ...pairOf(entry.par),
        plataforma_pago: entry.pago ?? 'Revolut',
      })),
  );
  pairsAtMock.mockImplementation(async (comercios) =>
    LEDGER.filter((entry) => comercios.includes(entry.comercio)).map((entry) =>
      pairOf(entry.par),
    ),
  );
});

async function file(said: Partial<SpokenInput>) {
  return await fileSpoken({
    userId: 'user-1',
    comercio: '',
    accion: 'Gasto',
    categoria: null,
    pago: '',
    pagoHabitual: 'Revolut',
    ...said,
  });
}

/** A category that was sent, on the owner's list unless it says new. */
const sent = (par: string, used = true) => ({ pair: pairOf(par), used });

type Row = [
  name: string,
  said: Partial<SpokenInput>,
  filed: [comercio: string, par: string, pago: string],
  review: string[],
];

const ROWS: Row[] = [
  [
    'a known shop, in other letters',
    { comercio: 'MERCADONA' },
    ['Mercadona', 'Comida > Supermercado', 'Revolut'],
    [],
  ],
  [
    'a category used there that is not the usual one',
    { comercio: 'Repsol', categoria: sent('Coche > Gasolina') },
    ['Repsol', 'Coche > Gasolina', 'Tarjeta'],
    [],
  ],
  [
    'a category never used there',
    { comercio: 'Repsol', categoria: sent('Comida > Bocadillos') },
    ['Repsol', 'Comida > Bocadillos', 'Tarjeta'],
    ['categoria'],
  ],
  [
    'a new shop',
    { comercio: 'Bar Luna' },
    ['Bar Luna', 'Otros Gastos > Bar Luna', 'Revolut'],
    ['comercio_nuevo', 'categoria', 'pago'],
  ],
  [
    'a new shop with everything sent',
    {
      comercio: 'Bar Luna',
      categoria: sent('Ocio > Bares'),
      pago: 'Efectivo',
    },
    ['Bar Luna', 'Ocio > Bares', 'Efectivo'],
    ['comercio_nuevo'],
  ],
  [
    'a name that holds the name of the known Carrefour',
    { comercio: 'Carrefour Express' },
    ['Carrefour Express', 'Otros Gastos > Carrefour Express', 'Revolut'],
    ['comercio_nuevo', 'categoria', 'pago'],
  ],
  [
    'a name that holds the name of the known Amazon',
    { comercio: 'Amazon Prime' },
    ['Amazon Prime', 'Otros Gastos > Amazon Prime', 'Revolut'],
    ['comercio_nuevo', 'categoria', 'pago'],
  ],
  [
    'no shop, a category on the list and a payment',
    { categoria: sent('Coche > Parking'), pago: 'Efectivo' },
    ['', 'Coche > Parking', 'Efectivo'],
    [],
  ],
  [
    'no shop and a new category',
    { categoria: sent('Salud > Fisioterapia', false) },
    ['', 'Salud > Fisioterapia', 'Revolut'],
    ['categoria', 'pago'],
  ],
  [
    'only an amount',
    {},
    ['', 'Otros Gastos > Otros', 'Revolut'],
    ['categoria', 'pago'],
  ],
  [
    'a shop filed in many ways',
    { comercio: 'Bazar' },
    ['Bazar', 'Casa > Menaje', 'Revolut'],
    ['categoria'],
  ],
  [
    'a first refund at a known shop',
    { comercio: 'Mercadona', accion: 'Ingreso' },
    ['Mercadona', 'Comida > Supermercado', 'Revolut'],
    ['categoria'],
  ],
  [
    'a shop usually paid from the shared account',
    { comercio: 'Ferretería Sol' },
    ['Ferretería Sol', 'Casa > Obras', 'Joyntlanda'],
    ['compartido'],
  ],
  [
    'the shared account, sent',
    { comercio: 'Mercadona', pago: 'Joyntlanda' },
    ['Mercadona', 'Comida > Supermercado', 'Joyntlanda'],
    [],
  ],
  [
    'a known shop without a letter in its name',
    { comercio: '24/7' },
    ['24/7', 'Comida > Snacks', 'Efectivo'],
    [],
  ],
  [
    'a printed name that an image linked to a shop',
    { comercio: 'AMZN Mktp' },
    ['Amazon', 'Compras > Online', 'Revolut'],
    [],
  ],
  [
    'a shop of the ledger before the shop its name is linked to',
    { comercio: 'Repsol' },
    ['Repsol', 'Casa > Butano', 'Tarjeta'],
    [],
  ],
];

describe('fileSpoken', () => {
  it.each(ROWS)('%s', async (_name, said, [comercio, par, pago], review) => {
    expect(await file(said)).toEqual({
      comercio,
      ...pairOf(par),
      plataforma_pago: pago,
      review,
    });
  });

  it('counts every category ever used at a known shop, also an old one', async () => {
    expect(
      await file({
        comercio: 'Mercadona',
        categoria: sent('Casa > Menaje', false),
      }),
    ).toMatchObject({ tipo: 'Casa', que: 'Menaje', review: [] });
  });

  it('does not halve money that comes in', async () => {
    expect(
      await file({ comercio: 'Ferretería Sol', accion: 'Ingreso' }),
    ).toMatchObject({ plataforma_pago: 'Joyntlanda', review: ['categoria'] });
  });
});
