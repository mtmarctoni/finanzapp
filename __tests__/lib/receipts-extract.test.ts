import { generateObject } from 'ai';

import { raceFreeProviders } from '@/lib/ai/fallback';
import {
  normalizeFacts,
  parsePaymentFacts,
  readPaymentImage,
  type PaymentFacts,
} from '@/lib/receipts/extract';
import type { GuardedImage } from '@/lib/receipts/image';

jest.mock('ai', () => ({ generateObject: jest.fn() }));
jest.mock('@/lib/ai/fallback', () => ({ raceFreeProviders: jest.fn() }));

const BASE: PaymentFacts = {
  documento: 'movimiento',
  movimiento_destacado: false,
  comercio: ' Mercadona ',
  cantidad: 43.2,
  moneda: 'EUR',
  cantidad_eur: 43.2,
  fecha: '2026-12-06',
  anio_visible: true,
  hora: '14:32',
  signo: '',
  direccion: 'gasto',
  banco: 'Revolut',
  plataforma_pago: '',
  comercio_corto: ' Mercadona ',
  clase: ' Comida > Supermercado ',
  detalle1: '',
  confianza: 0.9,
};

describe('normalizeFacts', () => {
  it('trims and keeps a clean single-movement read', () => {
    const facts = normalizeFacts(BASE);
    expect(facts).toMatchObject({
      documento: 'movimiento',
      comercio: 'Mercadona',
      cantidad: 43.2,
      moneda: 'EUR',
      cantidadEur: 43.2,
      fecha: '2026-12-06',
      hora: '14:32',
      direccion: 'gasto',
    });
  });

  it.each([
    ['Lista de movimientos', 'lista'],
    ['receipt', 'recibo'],
    ['Ticket', 'recibo'],
    ['otro', 'otro'],
    ['Transacción', 'movimiento'],
  ])('maps the known documento %p to %p', (raw, expected) => {
    const facts = normalizeFacts({ ...BASE, documento: raw });
    expect(facts.documento).toBe(expected);
    expect(facts.documentoDudoso).toBe(false);
  });

  it.each(['no es un pago', 'saldo', 'something new', ''])(
    'flags the unknown documento %p instead of assuming a movement',
    (raw) => {
      const facts = normalizeFacts({ ...BASE, documento: raw });
      expect(facts.documentoDudoso).toBe(true);
    },
  );

  it.each([
    ['ingreso', 'ingreso'],
    ['Reembolso', 'ingreso'],
    ['refund', 'ingreso'],
    ['Devolución', 'ingreso'],
    ['gasto', 'gasto'],
    ['expense', 'gasto'],
  ])('maps the known direccion %p to %p', (raw, expected) => {
    const facts = normalizeFacts({ ...BASE, direccion: raw });
    expect(facts.direccion).toBe(expected);
    expect(facts.direccionDudosa).toBe(false);
  });

  it.each(['incoming', 'deposit', 'inflow', ''])(
    'flags the unknown direccion %p instead of assuming an expense',
    (raw) => {
      expect(normalizeFacts({ ...BASE, direccion: raw }).direccionDudosa).toBe(
        true,
      );
    },
  );

  it('takes the printed sign as the direction when the label is unknown', () => {
    const facts = normalizeFacts({
      ...BASE,
      direccion: 'incoming',
      signo: '+',
    });
    expect(facts.direccion).toBe('ingreso');
    expect(facts.direccionDudosa).toBe(true);
  });

  it('accepts a sign that agrees with the direction', () => {
    expect(
      normalizeFacts({ ...BASE, direccion: 'gasto', signo: '-' })
        .direccionDudosa,
    ).toBe(false);
    expect(
      normalizeFacts({ ...BASE, direccion: 'ingreso', signo: '+' })
        .direccionDudosa,
    ).toBe(false);
  });

  it.each([
    ['gasto', '+'],
    ['ingreso', '-'],
    ['ingreso', '−'],
  ])('flags direccion %p printed with %p', (direccion, signo) => {
    const facts = normalizeFacts({ ...BASE, direccion, signo });
    expect(facts.direccion).toBe(direccion);
    expect(facts.direccionDudosa).toBe(true);
  });

  it('flags a sign it does not recognise', () => {
    expect(normalizeFacts({ ...BASE, signo: 'menos' }).direccionDudosa).toBe(
      true,
    );
  });

  it('reads a negative amount as its absolute value and a minus sign', () => {
    const expense = normalizeFacts({ ...BASE, cantidad: -43.2 });
    expect(expense.cantidad).toBe(43.2);
    expect(expense.direccionDudosa).toBe(false);

    const income = normalizeFacts({
      ...BASE,
      cantidad: -43.2,
      direccion: 'ingreso',
    });
    expect(income.cantidad).toBe(43.2);
    expect(income.direccionDudosa).toBe(true);

    const contradicted = normalizeFacts({
      ...BASE,
      cantidad: -43.2,
      signo: '+',
    });
    expect(contradicted.direccionDudosa).toBe(true);
  });

  it('counts only explicit euro markers as euros', () => {
    for (const marker of ['EUR', 'eur', '€', 'Euro', 'euros']) {
      expect(normalizeFacts({ ...BASE, moneda: marker }).divisa).toBe('eur');
    }
  });

  it.each(['', 'XYZ', 'pesos', '$', '¥'])(
    'never reads the currency %p as euros',
    (moneda) => {
      const facts = normalizeFacts({
        ...BASE,
        moneda,
        cantidad: 1500,
        cantidad_eur: 1500,
      });
      expect(facts.divisa).toBe('unknown');
      expect(facts.moneda).toBe('');
      // Not even when the model claims a euro amount for it.
      expect(facts.cantidadEur).toBeNull();
    },
  );

  it('recognises real ISO codes and the pound sign as foreign', () => {
    expect(normalizeFacts({ ...BASE, moneda: 'usd' })).toMatchObject({
      divisa: 'foreign',
      moneda: 'USD',
    });
    expect(normalizeFacts({ ...BASE, moneda: 'JPY' }).moneda).toBe('JPY');
    expect(normalizeFacts({ ...BASE, moneda: '£' }).moneda).toBe('GBP');
  });

  it('in euros, an absent or matching cantidad_eur raises no doubt', () => {
    for (const cantidad_eur of [0, 43.2, 43.21, 43.19]) {
      const facts = normalizeFacts({ ...BASE, cantidad_eur });
      expect(facts.cantidadEur).toBe(43.2);
      expect(facts.otroImporteEur).toBeNull();
    }
  });

  it('in euros, keeps a second euro amount that disagrees by more than a cent', () => {
    const facts = normalizeFacts({
      ...BASE,
      cantidad: 23.8,
      cantidad_eur: 21.95,
    });
    expect(facts.cantidadEur).toBe(23.8);
    expect(facts.otroImporteEur).toBe(21.95);
    expect(
      normalizeFacts({ ...BASE, cantidad: 10, cantidad_eur: 10.02 })
        .otroImporteEur,
    ).toBe(10.02);
  });

  it('in another currency, only an euro amount read off the screen counts', () => {
    expect(
      normalizeFacts({ ...BASE, moneda: 'USD', cantidad: 12, cantidad_eur: 0 })
        .cantidadEur,
    ).toBeNull();
    expect(
      normalizeFacts({
        ...BASE,
        moneda: 'USD',
        cantidad: 12,
        cantidad_eur: 11.05,
      }).cantidadEur,
    ).toBe(11.05);
  });

  it('drops a date or time that is not real', () => {
    const facts = normalizeFacts({ ...BASE, fecha: 'Hoy', hora: '2 PM' });
    expect(facts.fecha).toBeNull();
    expect(facts.hora).toBeNull();
  });

  // "29 nov" on screen, read on 8 December 2026.
  it.each([
    ['the year before', '2025-11-29', '2026-11-29'],
    ['the right year', '2026-11-29', '2026-11-29'],
    ['a day still to come this year', '2026-12-29', '2025-12-29'],
    ['today', '2025-12-08', '2026-12-08'],
    // A payment abroad can already be tomorrow in Madrid. It stays in the
    // future, which the saving rules flag and store as today.
    ['tomorrow', '2025-12-09', '2026-12-09'],
  ])(
    'gives a date without a printed year the last one that has passed: %s',
    (_name, read, expected) => {
      const facts = normalizeFacts(
        { ...BASE, fecha: read, anio_visible: false },
        '2026-12-08',
      );
      expect(facts.fecha).toBe(expected);
    },
  );

  it('keeps a printed year, however old', () => {
    const facts = normalizeFacts(
      { ...BASE, fecha: '2025-11-29', anio_visible: true },
      '2026-12-08',
    );
    expect(facts.fecha).toBe('2025-11-29');
  });

  it('still drops an unreadable date when no year was printed', () => {
    const facts = normalizeFacts(
      { ...BASE, fecha: '', anio_visible: false },
      '2026-12-08',
    );
    expect(facts.fecha).toBeNull();
  });

  it('clamps confidence and rounds amounts to cents', () => {
    const facts = normalizeFacts({
      ...BASE,
      cantidad: 10.005,
      cantidad_eur: 10.005,
      confianza: 1.4,
    });
    expect(facts.confianza).toBe(1);
    expect(facts.cantidad).toBe(10.01);
  });
});

describe('parsePaymentFacts', () => {
  it('requires only the merchant and the amount', () => {
    const parsed = parsePaymentFacts({ comercio: 'Farmacia', cantidad: 8.4 });
    expect(parsed.success).toBe(true);
    expect(parsed.data).toMatchObject({
      documento: '',
      moneda: '',
      direccion: '',
      signo: '',
      fecha: '',
      confianza: 0,
      movimiento_destacado: false,
    });
  });

  it('falls back to "not seen" for a malformed optional field', () => {
    const parsed = parsePaymentFacts({
      comercio: 'Farmacia',
      cantidad: 8.4,
      confianza: 1.4,
      moneda: 7,
    });
    expect(parsed.data).toMatchObject({ confianza: 0, moneda: '' });
  });

  it('fails without a merchant or an amount', () => {
    expect(parsePaymentFacts({ comercio: 'Farmacia' }).success).toBe(false);
    expect(parsePaymentFacts({ cantidad: 8.4 }).success).toBe(false);
  });

  it('turns a missing currency and direction into review reasons, not euros and an expense', () => {
    const parsed = parsePaymentFacts({ comercio: 'Farmacia', cantidad: 8.4 });
    if (!parsed.success) throw new Error('parse failed');
    const facts = normalizeFacts(parsed.data);
    expect(facts.divisa).toBe('unknown');
    expect(facts.direccionDudosa).toBe(true);
    expect(facts.documentoDudoso).toBe(true);
  });
});

describe('readPaymentImage', () => {
  const raceMock = raceFreeProviders as jest.MockedFunction<
    typeof raceFreeProviders
  >;
  // oxlint-disable-next-line typescript/no-deprecated -- mocks the call the code still makes
  const generateMock = generateObject as jest.MockedFunction<
    // oxlint-disable-next-line typescript/no-deprecated
    typeof generateObject
  >;
  const IMAGE: GuardedImage = {
    bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    mediaType: 'image/png',
    contentHash: 'hash',
    byteLength: 4,
  };

  beforeEach(() => {
    generateMock.mockResolvedValue({
      object: BASE,
      usage: { inputTokens: 100, outputTokens: 20 },
    } as never);
    raceMock.mockImplementation((async (
      operation: (model: unknown) => Promise<{ result: unknown }>,
    ) => ({
      success: true,
      provider: 'groq',
      model: 'test-model',
      ...(await operation({})),
    })) as never);
  });

  it("caps the answer so that three reads a minute fit Groq's 1000 free output tokens", async () => {
    await readPaymentImage(IMAGE, { endpoint: 'test', clases: [] });

    const [options] = generateMock.mock.calls[0];
    expect(options.maxOutputTokens).toBeLessThanOrEqual(333);
  });

  it('asks for the likeliest answer, so one picture reads the same twice', async () => {
    await readPaymentImage(IMAGE, { endpoint: 'test', clases: [] });

    const [options] = generateMock.mock.calls[0];
    expect(options.temperature).toBe(0);
  });

  it('works out a missing year from the day the capture arrives', async () => {
    generateMock.mockResolvedValue({
      object: { ...BASE, fecha: '2025-11-29', anio_visible: false },
      usage: { inputTokens: 100, outputTokens: 20 },
    } as never);

    const read = await readPaymentImage(IMAGE, {
      clases: [],
      endpoint: 'test',
      now: new Date('2026-12-08T09:05:00Z'),
    });

    expect(read.success && read.facts.fecha).toBe('2026-11-29');
  });
});
