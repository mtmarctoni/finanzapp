/** @jest-environment node */

import {
  loadGuide,
  loadOwnerLists,
  pickCategory,
  pickPayment,
  pickPerson,
  type OwnerLists,
} from '@/lib/agent/lists';
import { listActiveCategories, listPeople } from '@/lib/agent/repo';
import { guideSchema } from '@/lib/agent/schema';
import {
  countPendingCaptures,
  listPaymentPlatforms,
} from '@/lib/captures/repo';
import { STANDARD_CATEGORIES } from '@/lib/categories';
import { listUserTags } from '@/lib/entries/repo';
import type { UsedPair } from '@/lib/filing/pairs';
import { listUsedComercios, listUsedPairs } from '@/lib/filing/repo';

jest.mock('@/lib/agent/repo', () => ({
  listActiveCategories: jest.fn(),
  listPeople: jest.fn(),
}));
jest.mock('@/lib/captures/repo', () => ({
  countPendingCaptures: jest.fn(),
  listPaymentPlatforms: jest.fn(),
}));
jest.mock('@/lib/entries/repo', () => ({ listUserTags: jest.fn() }));
jest.mock('@/lib/filing/repo', () => ({
  listUsedComercios: jest.fn(),
  listUsedPairs: jest.fn(),
}));

const categoriesMock = jest.mocked(listActiveCategories);
const peopleMock = jest.mocked(listPeople);
const pendingMock = jest.mocked(countPendingCaptures);
const paymentsMock = jest.mocked(listPaymentPlatforms);
const tagsMock = jest.mocked(listUserTags);
const comerciosMock = jest.mocked(listUsedComercios);
const pairsMock = jest.mocked(listUsedPairs);

/** A Friday, 18:30 in Madrid. */
const NOW = new Date('2026-12-25T17:30:00Z');

const LISTS: OwnerLists = {
  pairs: [
    { tipo: 'Comida', que: 'Supermercado' },
    { tipo: 'Coche', que: 'Gasolina' },
    { tipo: 'Coche', que: 'Parking' },
  ],
  categories: ['Comida', 'Coche', 'Salud'],
  payments: ['Efectivo', 'Revolut'],
  people: ['Yo', 'Marta'],
};

const used = (
  tipo: string,
  que: string,
  veces: number,
  orden: number,
): UsedPair => ({ tipo, que, veces, orden, deImagen: false, comercio: null });

/** A new account: every query answers with no rows. */
beforeEach(() => {
  jest.clearAllMocks();
  categoriesMock.mockResolvedValue([]);
  peopleMock.mockResolvedValue([]);
  pendingMock.mockResolvedValue(0);
  paymentsMock.mockResolvedValue([]);
  tagsMock.mockResolvedValue([]);
  comerciosMock.mockResolvedValue([]);
  pairsMock.mockResolvedValue([]);
});

describe('pickCategory', () => {
  it.each(['Coche > Gasolina', 'coche>gasolina', 'COCHE >  Gasolina'])(
    'gives a known line in the spelling of the owner: %j',
    (text) => {
      expect(pickCategory(text, LISTS)).toEqual({
        ok: true,
        value: { pair: { tipo: 'Coche', que: 'Gasolina' }, used: true },
      });
    },
  );

  it('allows a new Qué under a Categoría of the owner', () => {
    expect(pickCategory('salud > Fisioterapia', LISTS)).toEqual({
      ok: true,
      value: { pair: { tipo: 'Salud', que: 'Fisioterapia' }, used: false },
    });
  });

  it('knows a Categoría and a Qué that hold the sign', () => {
    const lists = {
      ...LISTS,
      pairs: [{ tipo: 'Casa > Playa', que: 'Luz' }],
      categories: ['Casa > Playa', 'Coche'],
    };
    expect(pickCategory('casa > playa>luz', lists)).toEqual({
      ok: true,
      value: { pair: { tipo: 'Casa > Playa', que: 'Luz' }, used: true },
    });
    expect(pickCategory('Coche > Taller > Ruedas', lists)).toEqual({
      ok: true,
      value: { pair: { tipo: 'Coche', que: 'Taller > Ruedas' }, used: false },
    });
  });

  it.each([
    [
      'Cosas > Varias',
      'No conozco la categoría «Cosas». No se ha guardado nada. Usa una de estas, seguida de «> Qué»: Comida, Coche, Salud.',
      LISTS.categories,
    ],
    [
      'Cosas',
      'No conozco la categoría «Cosas». No se ha guardado nada. Usa una de estas, seguida de «> Qué»: Comida, Coche, Salud.',
      LISTS.categories,
    ],
    [
      'Coche',
      '«Coche» no es «Categoría > Qué». No se ha guardado nada. Usa una de estas: Coche > Gasolina, Coche > Parking.',
      ['Coche > Gasolina', 'Coche > Parking'],
    ],
    [
      'Coche >',
      '«Coche >» no es «Categoría > Qué». No se ha guardado nada. Usa una de estas: Coche > Gasolina, Coche > Parking.',
      ['Coche > Gasolina', 'Coche > Parking'],
    ],
    [
      'gasolina',
      '«gasolina» no es «Categoría > Qué». No se ha guardado nada. Usa una de estas: Coche > Gasolina.',
      ['Coche > Gasolina'],
    ],
    // On the list, but without any line to offer.
    [
      'Salud',
      '«Salud» no es «Categoría > Qué». No se ha guardado nada. Usa una de estas, seguida de «> Qué»: Comida, Coche, Salud.',
      LISTS.categories,
    ],
  ])('refuses %j with what to send', (text, message, allowed) => {
    expect(pickCategory(text, LISTS)).toEqual({
      ok: false,
      refusal: { field: 'categoria', message, allowed },
    });
  });

  it('takes a new Qué of 255 letters and refuses a longer one', () => {
    expect(pickCategory(`Salud > ${'x'.repeat(255)}`, LISTS).ok).toBe(true);
    expect(pickCategory(`Salud > ${'x'.repeat(256)}`, LISTS)).toEqual({
      ok: false,
      refusal: {
        field: 'categoria',
        message:
          'El Qué de «categoria» debe ser un texto de 255 letras como mucho. No se ha guardado nada.',
      },
    });
  });

  it('cuts a long list in the sentence, never in `allowed`', () => {
    const categories = Array.from({ length: 12 }, (_, i) => `C${i + 1}`);
    expect(pickCategory('Cosas > Varias', { ...LISTS, categories })).toEqual({
      ok: false,
      refusal: {
        field: 'categoria',
        message:
          'No conozco la categoría «Cosas». No se ha guardado nada. Usa una de estas, seguida de «> Qué»: C1, C2, C3, C4, C5, C6, C7, C8 y 4 más.',
        allowed: categories,
      },
    });
  });
});

describe('pickPayment and pickPerson', () => {
  it('give the spelling of the owner', () => {
    expect(pickPayment(' REVOLUT', LISTS)).toEqual({
      ok: true,
      value: 'Revolut',
    });
    expect(pickPerson('marta', LISTS)).toEqual({ ok: true, value: 'Marta' });
  });

  it('refuse a name that is not on the lists', () => {
    expect(pickPayment('cash', LISTS)).toEqual({
      ok: false,
      refusal: {
        field: 'pago',
        allowed: ['Efectivo', 'Revolut'],
        message:
          'No conozco la forma de pago «cash». No se ha guardado nada. Usa una de estas: Efectivo, Revolut.',
      },
    });
    expect(pickPerson('Ana', LISTS)).toEqual({
      ok: false,
      refusal: {
        field: 'quien',
        allowed: ['Yo', 'Marta'],
        message:
          'No conozco a «Ana». No se ha guardado nada. Usa uno de estos nombres: Yo, Marta.',
      },
    });
  });
});

describe('loadOwnerLists', () => {
  it('has lists for a new account', async () => {
    expect(await loadOwnerLists('u-1', NOW)).toEqual({
      pairs: [],
      categories: [...STANDARD_CATEGORIES],
      payments: ['Tarjeta', 'Efectivo'],
      people: ['Yo'],
    });
  });

  it('puts the most used first and has two spellings of one name once', async () => {
    pairsMock.mockResolvedValue([
      used('Comida', 'Supermercado', 9, 1),
      used('Coche', 'Gasolina', 6, 2),
      used('coche', 'Parking', 5, 3),
    ]);
    categoriesMock.mockResolvedValue(['COMIDA', 'Salud']);
    paymentsMock.mockResolvedValue(['Revolut', 'Efectivo', 'revolut', ' ']);
    peopleMock.mockResolvedValue(['Marta', 'yo']);

    expect(await loadOwnerLists('u-1', NOW)).toEqual({
      pairs: [
        { tipo: 'Comida', que: 'Supermercado' },
        { tipo: 'Coche', que: 'Gasolina' },
        { tipo: 'coche', que: 'Parking' },
      ],
      // Coche was used 11 times in all.
      categories: ['Coche', 'Comida', 'Salud'],
      payments: ['Revolut', 'Efectivo'],
      people: ['Marta', 'yo'],
    });
  });

  it('keeps every line of the 24 months and adds the owner to the people', async () => {
    pairsMock.mockResolvedValue(
      Array.from({ length: 400 }, (_, i) =>
        used('Compras', `Una cosa cualquiera ${i}`, 1, i + 1),
      ),
    );
    peopleMock.mockResolvedValue(['Marta']);
    const lists = await loadOwnerLists('u-1', NOW);
    expect(lists.pairs).toHaveLength(400);
    expect(lists.people).toEqual(['Marta', 'Yo']);
  });
});

describe('loadGuide', () => {
  it('gives today in Madrid, names only, and how many wait', async () => {
    pairsMock.mockResolvedValue([used('Coche', 'Gasolina', 6, 1)]);
    categoriesMock.mockResolvedValue(['Salud']);
    paymentsMock.mockResolvedValue(['Revolut', 'revolut', 'Efectivo']);
    peopleMock.mockResolvedValue(['Yo', 'Marta']);
    tagsMock.mockResolvedValue(['viaje']);
    comerciosMock.mockResolvedValue([
      { comercio: 'Repsol', veces: 3, orden: 1 },
      { comercio: 'Mercadona', veces: 2, orden: 2 },
      { comercio: 'MERCADONA', veces: 2, orden: 3 },
      { comercio: '24/7', veces: 1, orden: 4 },
      { comercio: '365', veces: 1, orden: 5 },
    ]);
    pendingMock.mockResolvedValue(2);

    const guide = await loadGuide('u-1', NOW);
    expect(guideSchema.parse(guide)).toEqual({
      status: 'ok',
      message: 'Hoy es viernes, 2026-12-25, y son las 18:30 en Madrid.',
      hoy: { dia: '2026-12-25', dia_semana: 'viernes', hora: '18:30' },
      categorias: ['Coche > Gasolina'],
      categorias_base: ['Coche', 'Salud'],
      pagos: ['Revolut', 'Efectivo'],
      comercios: ['Mercadona', 'Repsol', '24/7'],
      etiquetas: ['viaje'],
      personas: ['Yo', 'Marta'],
      por_revisar: 2,
    });
  });

  it('gives the day of Madrid just after midnight', async () => {
    const guide = await loadGuide('u-1', new Date('2026-12-25T23:05:00Z'));
    expect(guide.hoy).toEqual({
      dia: '2026-12-26',
      dia_semana: 'sábado',
      hora: '00:05',
    });
  });

  it('has at most 300 lines, 200 shops and 100 tags', async () => {
    const names = (count: number) =>
      Array.from({ length: count }, (_, i) => `n/${i}`);
    pairsMock.mockResolvedValue(
      names(400).map((name, i) => used('Compras', name, 1, i + 1)),
    );
    comerciosMock.mockResolvedValue(
      names(250).map((_, i) => ({
        comercio: `${i}/7`,
        veces: 1,
        orden: i + 1,
      })),
    );
    tagsMock.mockResolvedValue(names(150));
    const guide = await loadGuide('u-1', NOW);
    expect(guide.categorias).toHaveLength(300);
    expect(guide.comercios).toHaveLength(200);
    expect(guide.etiquetas).toHaveLength(100);
  });
});
