/** @jest-environment node */

import { fileEntry, type FilingInput } from '@/lib/filing/file-entry';
import {
  listComerciosByPrintedName,
  listLastEntriesAt,
  listUsedComercios,
  otherExpensesCategory,
  type FiledEntry,
} from '@/lib/filing/repo';

jest.mock('@/lib/filing/repo', () => ({
  listComerciosByPrintedName: jest.fn(),
  listLastEntriesAt: jest.fn(),
  listUsedComercios: jest.fn(),
  otherExpensesCategory: jest.fn(),
}));

const linkedMock = listComerciosByPrintedName as jest.MockedFunction<
  typeof listComerciosByPrintedName
>;
const historyMock = listLastEntriesAt as jest.MockedFunction<
  typeof listLastEntriesAt
>;
const comerciosMock = listUsedComercios as jest.MockedFunction<
  typeof listUsedComercios
>;
const otherMock = otherExpensesCategory as jest.MockedFunction<
  typeof otherExpensesCategory
>;

const PAIRS = [
  { tipo: 'Comida', que: 'Supermercado' },
  { tipo: 'Ocio', que: 'Suscripciones' },
  { tipo: 'Compras', que: 'Online' },
];

interface LedgerEntry {
  comercio: string;
  /** `tipo > que`. */
  par: string;
  plataforma?: string;
  accion?: 'Gasto' | 'Ingreso';
}

/** A small ledger, latest entry first, behind the mocked queries. */
function ledger(entries: LedgerEntry[]) {
  comerciosMock.mockResolvedValue(
    [...new Set(entries.map((entry) => entry.comercio))].map((comercio) => ({
      comercio,
      veces: entries.filter((entry) => entry.comercio === comercio).length,
      orden: entries.findIndex((entry) => entry.comercio === comercio) + 1,
    })),
  );
  historyMock.mockImplementation(async (comercios, _userId, accion) =>
    entries
      .filter(
        (entry) =>
          comercios.includes(entry.comercio) &&
          (accion === undefined || (entry.accion ?? 'Gasto') === accion),
      )
      .slice(0, 10)
      .map((entry): FiledEntry => {
        const [tipo, que] = entry.par.split(' > ');
        return { tipo, que, plataforma_pago: entry.plataforma ?? 'Revolut' };
      }),
  );
}

const times = (count: number, entry: LedgerEntry) =>
  Array.from({ length: count }, () => entry);

async function file(
  facts: Partial<FilingInput['facts']>,
  overrides: Partial<FilingInput> = {},
) {
  return await fileEntry({
    userId: 'user-1',
    accion: 'Gasto',
    pairs: PAIRS,
    ...overrides,
    facts: { comercio: '', comercioCorto: '', clase: '', ...facts },
  });
}

const SUPER = 'Comida > Supermercado';

beforeEach(() => {
  jest.clearAllMocks();
  linkedMock.mockResolvedValue([]);
  otherMock.mockResolvedValue('Otros Gastos');
  ledger([]);
});

describe('fileEntry: the shop', () => {
  it('1. takes the Comercio last confirmed for the same print, as written', async () => {
    ledger([
      { comercio: 'Merca del barrio', par: SUPER },
      ...times(5, { comercio: 'Mercadona', par: 'Compras > Online' }),
    ]);
    linkedMock.mockResolvedValue(['12', 'Merca del barrio', 'Mercadona']);
    const filing = await file({
      comercio: 'MERCADONA AVDA DIAGONAL 0412',
      comercioCorto: 'Mercadona',
    });
    expect(linkedMock).toHaveBeenCalledWith(
      'mercadona avda diagonal',
      'user-1',
    );
    expect(filing).toMatchObject({
      comercio: 'Merca del barrio',
      tipo: 'Comida',
      que: 'Supermercado',
      review: [],
    });
  });

  it('1. knows a confirmed shop whose name is only digits', async () => {
    ledger([{ comercio: '24/7', par: SUPER }]);
    linkedMock.mockResolvedValue(['24/7']);
    expect(await file({ comercio: 'TIENDA 24/7 SL' })).toMatchObject({
      comercio: '24/7',
      que: 'Supermercado',
      review: [],
    });
  });

  it('2. finds the printed name before the short one', async () => {
    ledger([
      { comercio: 'Amazon', par: 'Compras > Online' },
      { comercio: 'Amazon Prime', par: 'Ocio > Suscripciones' },
    ]);
    expect(
      await file({ comercio: 'AMAZON PRIME', comercioCorto: 'Amazon' }),
    ).toMatchObject({ comercio: 'Amazon Prime', que: 'Suscripciones' });
  });

  it('2. finds the short name when the printed one is unknown', async () => {
    ledger([{ comercio: 'Mercadona', par: SUPER }]);
    expect(
      await file({
        comercio: 'MERCADONA AVDA DIAGONAL 0412',
        comercioCorto: 'mercadona s.a.',
      }),
    ).toMatchObject({ comercio: 'Mercadona', review: [] });
  });

  it('2. takes the spelling used most, then the latest, and reads all of them', async () => {
    ledger([
      { comercio: 'mercadona', par: 'Compras > Online' },
      ...times(2, { comercio: 'Mercadona', par: SUPER }),
      { comercio: 'MERCADONA', par: SUPER },
    ]);
    expect(await file({ comercio: 'Mercadona' })).toMatchObject({
      comercio: 'Mercadona',
      que: 'Supermercado',
    });
    expect(historyMock.mock.calls[0]?.[0]).toEqual([
      'Mercadona',
      'mercadona',
      'MERCADONA',
    ]);

    ledger([
      { comercio: 'MERCADONA', par: SUPER },
      { comercio: 'Mercadona', par: SUPER },
    ]);
    expect((await file({ comercio: 'Mercadona' })).comercio).toBe('MERCADONA');
  });

  it('3. finds a name inside the printed one when the category agrees', async () => {
    ledger(times(3, { comercio: 'Carrefour', par: SUPER }));
    expect(
      await file({
        comercio: 'CARREFOUR EXPRESS',
        comercioCorto: 'Carrefour Express',
        clase: SUPER,
      }),
    ).toMatchObject({ comercio: 'Carrefour', review: [] });
  });

  it('3. is another shop when the category does not agree', async () => {
    ledger([{ comercio: 'Amazon', par: 'Compras > Online' }]);
    expect(
      await file({
        comercio: 'AMAZON PRIME',
        comercioCorto: 'Amazon Prime',
        clase: 'Ocio > Suscripciones',
      }),
    ).toMatchObject({
      comercio: 'Amazon Prime',
      tipo: 'Ocio',
      que: 'Suscripciones',
      review: ['comercio_nuevo'],
    });
  });

  it('3. needs a pick, and an entry of this kind', async () => {
    ledger([{ comercio: 'Carrefour', par: SUPER }]);
    const facts = { comercio: 'CARREFOUR EXPRESS', comercioCorto: '' };
    expect((await file(facts)).comercio).toBe('CARREFOUR EXPRESS');
    expect(
      (await file({ ...facts, clase: SUPER }, { accion: 'Ingreso' })).comercio,
    ).toBe('CARREFOUR EXPRESS');
  });

  it('3. needs every word, whole', async () => {
    ledger([
      { comercio: 'Bar Sol', par: SUPER },
      { comercio: 'Carre', par: SUPER },
    ]);
    expect(
      (await file({ comercio: 'CARREFOUR SOL', clase: SUPER })).review,
    ).toEqual(['comercio_nuevo']);
  });

  it('3. tries the longest name first, then the most used', async () => {
    ledger([
      ...times(9, { comercio: 'Sol', par: SUPER }),
      { comercio: 'Librería Sol', par: SUPER },
    ]);
    const facts = { comercio: 'LIBRERIA SOL MADRID', clase: SUPER };
    expect((await file(facts)).comercio).toBe('Librería Sol');

    // The longest does not pass, so the next one is tried.
    ledger([
      ...times(2, { comercio: 'Paco', par: SUPER }),
      { comercio: 'Librería', par: 'Ocio > Suscripciones' },
      { comercio: 'Tito', par: SUPER },
    ]);
    expect(
      (await file({ comercio: 'LIBRERIA TITO PACO', clase: SUPER })).comercio,
    ).toBe('Paco');
  });

  it('4. files a new shop under its short name, else the printed one', async () => {
    expect(
      await file({
        comercio: 'SUMUP *FRUTERIA PACO',
        comercioCorto: 'Frutería Paco',
        clase: SUPER,
      }),
    ).toMatchObject({
      comercio: 'Frutería Paco',
      tipo: 'Comida',
      que: 'Supermercado',
      plataformaHabitual: '',
      review: ['comercio_nuevo'],
    });
    expect((await file({ comercio: 'FRUTERIA PACO' })).comercio).toBe(
      'FRUTERIA PACO',
    );
  });

  it('never matches two names of only digits and signs', async () => {
    ledger([{ comercio: '24/7', par: SUPER }]);
    expect((await file({ comercio: '365', clase: SUPER })).review).toEqual([
      'comercio_nuevo',
    ]);
    expect(linkedMock).not.toHaveBeenCalled();
  });

  it('does not take an old note or a number in Comercio for a shop', async () => {
    ledger([
      { comercio: 'Importe original: 12,00 USD', par: SUPER },
      { comercio: 'mitad de 40,00 €', par: SUPER },
    ]);
    expect(
      (await file({ comercio: 'IMPORTE ORIGINAL USD', clase: SUPER })).review,
    ).toEqual(['comercio_nuevo']);
  });
});

describe('fileEntry: Categoría and Qué', () => {
  const MERCADONA = { comercio: 'Mercadona', comercioCorto: 'Mercadona' };

  it('uses the pair used most in the last 10 entries, not the pick', async () => {
    ledger([
      ...times(4, { comercio: 'Mercadona', par: 'Compras > Online' }),
      ...times(6, { comercio: 'Mercadona', par: SUPER }),
      ...times(9, { comercio: 'Mercadona', par: 'Compras > Online' }),
    ]);
    expect(
      await file({ ...MERCADONA, clase: 'Ocio > Suscripciones' }),
    ).toMatchObject({ tipo: 'Comida', que: 'Supermercado', review: [] });
  });

  it('takes the latest on a tie, and exactly half is enough', async () => {
    ledger([
      { comercio: 'Mercadona', par: 'Compras > Online' },
      { comercio: 'Mercadona', par: SUPER },
    ]);
    expect(await file(MERCADONA)).toMatchObject({
      tipo: 'Compras',
      que: 'Online',
      review: [],
    });
  });

  it('asks to check the category when fewer than half agree', async () => {
    ledger([
      { comercio: 'Mercadona', par: 'Compras > Online' },
      { comercio: 'Mercadona', par: SUPER },
      { comercio: 'Mercadona', par: 'Ocio > Suscripciones' },
    ]);
    expect((await file(MERCADONA)).review).toEqual(['categoria']);
  });

  it('files a first refund by the pick, and asks to check it', async () => {
    ledger([{ comercio: 'Mercadona', par: SUPER, plataforma: 'BBVA' }]);
    const refund = { accion: 'Ingreso' as const };
    expect(
      await file({ ...MERCADONA, clase: 'Compras > Online' }, refund),
    ).toEqual({
      comercio: 'Mercadona',
      tipo: 'Compras',
      que: 'Online',
      // From its entries of any kind.
      plataformaHabitual: 'BBVA',
      review: ['categoria'],
    });
    expect(await file(MERCADONA, refund)).toMatchObject({
      tipo: 'Otros Gastos',
      que: 'Mercadona',
      review: ['categoria'],
    });
  });

  it('files a new shop with no usable pick under Otros Gastos', async () => {
    expect(
      await file({ comercio: 'LIBRERIA SOL', clase: 'Ocio > Libros' }),
    ).toMatchObject({
      tipo: 'Otros Gastos',
      que: 'LIBRERIA SOL',
      review: ['comercio_nuevo', 'categoria'],
    });
  });

  describe('for an owner with no entries', () => {
    const NEW_OWNER = { pairs: [] };

    it('takes a category of the standard list, and the shop as Qué', async () => {
      expect(
        await file({ ...MERCADONA, clase: 'supermercado' }, NEW_OWNER),
      ).toMatchObject({
        tipo: 'Supermercado',
        que: 'Mercadona',
        review: ['comercio_nuevo'],
      });
    });

    it('does not store a category it does not know', async () => {
      expect(
        await file({ ...MERCADONA, clase: 'Cosas varias' }, NEW_OWNER),
      ).toMatchObject({
        tipo: 'Otros Gastos',
        review: ['comercio_nuevo', 'categoria'],
      });
    });
  });
});

describe('fileEntry: Plataforma', () => {
  it('is the one used most in the last 10 entries of any kind', async () => {
    ledger([
      { comercio: 'Mercadona', par: SUPER, plataforma: 'BBVA' },
      ...times(5, {
        comercio: 'Mercadona',
        par: SUPER,
        plataforma: 'Revolut',
        accion: 'Ingreso',
      }),
      ...times(4, { comercio: 'Mercadona', par: SUPER, plataforma: 'BBVA' }),
    ]);
    // Five each: the latest wins.
    expect((await file({ comercio: 'Mercadona' })).plataformaHabitual).toBe(
      'BBVA',
    );
  });
});
