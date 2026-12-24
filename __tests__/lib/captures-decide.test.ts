import { decideCapture } from '@/lib/captures/decide';
import type { NormalizedFacts } from '@/lib/receipts/extract';

const TODAY = '2026-12-06';

const FACTS: NormalizedFacts = {
  documento: 'movimiento',
  documentoDudoso: false,
  destacado: false,
  comercio: 'Mercadona',
  cantidad: 43.2,
  divisa: 'eur',
  moneda: 'EUR',
  monedaLeida: 'EUR',
  cantidadEur: 43.2,
  otroImporteEur: null,
  fecha: '2026-12-06',
  hora: '14:32',
  direccion: 'gasto',
  direccionDudosa: false,
  banco: 'Revolut',
  plataforma_pago: '',
  comercioCorto: 'Mercadona',
  clase: 'Comida > Supermercado',
  detalle1: 'Compra semanal',
  confianza: 0.92,
};

function save(facts: Partial<NormalizedFacts>, today = TODAY) {
  const decision = decideCapture({ ...FACTS, ...facts }, today);
  if (decision.kind !== 'save')
    throw new Error(`not saved: ${decision.reason}`);
  return decision;
}

describe('decideCapture: confident read', () => {
  it('saves without review, at the Madrid time shown on screen', () => {
    const decision = save({});
    expect(decision.review).toEqual([]);
    expect(decision.draft).toEqual({
      fecha: '2026-12-06T13:32:00.000Z',
      dia: '2026-12-06',
      accion: 'Gasto',
      cantidad: 43.2,
      descripcion: '',
      notas: [],
      confianza: 0.92,
      original: null,
    });
  });

  it('stores 00:30 in Madrid on the first of a month as that day, date-only', () => {
    // 00:30 CET is 23:30 UTC on 30 November: kept as a time it would be
    // bucketed into November.
    const decision = save({ fecha: '2026-12-01', hora: '00:30' });
    expect(decision.draft.fecha).toBe('2026-12-01T00:00:00.000Z');
    expect(decision.draft.dia).toBe('2026-12-01');
  });

  it('drops a summer time before 02:00 the same way', () => {
    expect(
      save({ fecha: '2026-07-01', hora: '01:59' }, '2026-07-02').draft.fecha,
    ).toBe('2026-07-01T00:00:00.000Z');
  });

  it('keeps the first time that lands on the same UTC day', () => {
    expect(save({ fecha: '2026-12-01', hora: '01:00' }).draft.fecha).toBe(
      '2026-12-01T00:00:00.000Z',
    );
    expect(save({ fecha: '2026-12-01', hora: '01:05' }).draft.fecha).toBe(
      '2026-12-01T00:05:00.000Z',
    );
  });

  it('stores a date without a time as a date-only entry', () => {
    expect(save({ hora: null }).draft.fecha).toBe('2026-12-06T00:00:00.000Z');
  });

  it('saves a refund or incoming money as Ingreso', () => {
    expect(save({ direccion: 'ingreso' }).draft.accion).toBe('Ingreso');
  });

  it('saves a paper receipt the same way', () => {
    expect(save({ documento: 'recibo' }).review).toEqual([]);
  });
});

describe('decideCapture: the description for Nota', () => {
  it('keeps what a paper receipt says was bought', () => {
    expect(save({ documento: 'recibo' }).draft.descripcion).toBe(
      'Compra semanal',
    );
  });

  it.each(['movimiento', 'lista'] as const)(
    'drops the description of a bank screen (%s)',
    (documento) => {
      expect(save({ documento, destacado: true }).draft.descripcion).toBe('');
    },
  );

  it('keeps a bank screen description that names the shared account', () => {
    expect(save({ detalle1: 'Cena Joyntlanda' }).draft.descripcion).toBe(
      'Cena Joyntlanda',
    );
  });

  it('cuts it to 150 characters, which leaves room for the notes', () => {
    const decision = save({ documento: 'recibo', detalle1: 'a'.repeat(200) });
    expect(decision.draft.descripcion).toBe('a'.repeat(150));
  });

  // The edit form decides the half again from the stored Nota, so a word that
  // did not survive the cut must not decide it here either.
  it('ignores a shared account named after the cut', () => {
    const decision = save({ detalle1: `${'a'.repeat(150)} joyntlanda` });
    expect(decision.draft.descripcion).toBe('');
  });
});

describe('decideCapture: saved for review', () => {
  it('flags a read below the confidence threshold', () => {
    expect(save({ confianza: 0.6 }).review).toEqual(['confianza']);
  });

  it('keeps a read exactly at the threshold confident', () => {
    expect(save({ confianza: 0.7 }).review).toEqual([]);
  });

  it('flags a list where one movement was highlighted', () => {
    expect(save({ documento: 'lista', destacado: true }).review).toEqual([
      'lista',
    ]);
  });

  it('uses the euro charge of a foreign payment, keeps the original and flags it', () => {
    const decision = save({
      divisa: 'foreign',
      moneda: 'USD',
      cantidad: 12,
      cantidadEur: 11.05,
    });
    // Nothing proves the euro figure was on screen; confirming is one tap.
    expect(decision.review).toEqual(['moneda']);
    expect(decision.draft.cantidad).toBe(11.05);
    expect(decision.draft.notas).toEqual(['Importe original: 12,00 USD']);
  });

  it('flags a euro read with a second, different euro amount', () => {
    const decision = save({
      cantidad: 23.8,
      cantidadEur: 23.8,
      otroImporteEur: 21.95,
    });
    expect(decision.review).toEqual(['moneda']);
    expect(decision.draft.cantidad).toBe(23.8);
    expect(decision.draft.notas).toEqual(['Otro importe leído: 21,95 EUR']);
  });

  it('saves a foreign amount with no euro charge at 0 €, keeping the original', () => {
    const decision = save({
      divisa: 'foreign',
      moneda: 'JPY',
      cantidad: 1500,
      cantidadEur: null,
    });
    expect(decision.review).toEqual(['moneda']);
    expect(decision.draft.cantidad).toBe(0);
    expect(decision.draft.notas).toEqual(['Importe original: 1.500,00 JPY']);
    expect(decision.draft.original).toBe('1.500,00 JPY');
  });

  it('uses today and flags a missing date', () => {
    const decision = save({ fecha: null });
    expect(decision.review).toEqual(['fecha']);
    expect(decision.draft.dia).toBe(TODAY);
    // The time belonged to a date that was not read; it is dropped.
    expect(decision.draft.fecha).toBe('2026-12-06T00:00:00.000Z');
  });

  it('replaces and flags a date in the future', () => {
    const decision = save({ fecha: '2026-12-09' });
    expect(decision.review).toEqual(['fecha']);
    expect(decision.draft.dia).toBe(TODAY);
  });

  it('keeps but flags a date far in the past', () => {
    const decision = save({ fecha: '2026-08-01', hora: null });
    expect(decision.review).toEqual(['fecha']);
    expect(decision.draft.dia).toBe('2026-08-01');
  });

  it('accepts yesterday and last month without a flag', () => {
    expect(save({ fecha: '2026-12-05' }).review).toEqual([]);
    expect(save({ fecha: '2026-11-06' }).review).toEqual([]);
  });

  it('collects every reason that applies', () => {
    expect(
      save({
        confianza: 0.3,
        documento: 'lista',
        destacado: true,
        divisa: 'foreign',
        moneda: 'GBP',
        cantidadEur: null,
        fecha: null,
      }).review,
    ).toEqual(['confianza', 'lista', 'moneda', 'fecha']);
  });
});

describe('decideCapture: what the reader did not recognise', () => {
  it('never treats an amount with no currency as euros', () => {
    const decision = save({
      divisa: 'unknown',
      moneda: '',
      monedaLeida: '',
      cantidad: 12.5,
      cantidadEur: null,
    });
    expect(decision.review).toEqual(['sin_moneda']);
    expect(decision.draft.cantidad).toBe(0);
    expect(decision.draft.notas).toEqual([
      'Importe original: 12,50 (moneda no indicada)',
    ]);
  });

  it('keeps an unrecognised currency as read, flagged', () => {
    const decision = save({
      divisa: 'unknown',
      moneda: '',
      monedaLeida: '¥',
      cantidad: 1500,
      cantidadEur: null,
    });
    expect(decision.review).toEqual(['sin_moneda']);
    expect(decision.draft.cantidad).toBe(0);
    expect(decision.draft.original).toBe('1.500,00 ¥');
  });

  it('flags a document label it does not know', () => {
    expect(save({ documentoDudoso: true }).review).toEqual(['documento']);
  });

  it('flags a doubtful direction and keeps the best evidence', () => {
    const decision = save({ direccion: 'ingreso', direccionDudosa: true });
    expect(decision.review).toEqual(['direccion']);
    expect(decision.draft.accion).toBe('Ingreso');
  });
});

describe('decideCapture: amount limits', () => {
  it('saves up to 1000 € without a flag', () => {
    expect(save({ cantidad: 1000, cantidadEur: 1000 }).review).toEqual([]);
  });

  it('flags a payment above 1000 €', () => {
    expect(save({ cantidad: 1500, cantidadEur: 1500 }).review).toEqual([
      'importe_alto',
    ]);
  });

  it('flags a foreign payment whose euro charge is above 1000 €', () => {
    expect(
      save({
        divisa: 'foreign',
        moneda: 'USD',
        cantidad: 1600,
        cantidadEur: 1480,
      }).review,
    ).toEqual(['moneda', 'importe_alto']);
  });

  it('does not flag a large number in a small currency it did not convert', () => {
    expect(
      save({
        divisa: 'foreign',
        moneda: 'JPY',
        cantidad: 150_000,
        cantidadEur: null,
      }).review,
    ).toEqual(['moneda']);
  });

  it.each([
    ['euros above the cap', { cantidad: 50_000.01, cantidadEur: 50_000.01 }],
    [
      'a euro charge above the cap',
      {
        divisa: 'foreign' as const,
        moneda: 'USD',
        cantidad: 60_000,
        cantidadEur: 55_000,
      },
    ],
    [
      'a foreign amount above its cap',
      {
        divisa: 'foreign' as const,
        moneda: 'JPY',
        cantidad: 10_000_001,
        cantidadEur: null,
      },
    ],
    ['an infinite amount', { cantidad: Infinity, cantidadEur: Infinity }],
    ['a NaN amount', { cantidad: Number.NaN, cantidadEur: null }],
  ])('refuses %s as unreadable', (_label, facts) => {
    expect(decideCapture({ ...FACTS, ...facts }, TODAY)).toEqual({
      kind: 'unreadable',
      reason: 'importe_imposible',
    });
  });

  it('saves exactly 50 000 € for review', () => {
    expect(save({ cantidad: 50_000, cantidadEur: 50_000 }).review).toEqual([
      'importe_alto',
    ]);
  });
});

describe('decideCapture: nothing saved', () => {
  it.each([
    [{ documento: 'otro' as const }, 'no_es_pago'],
    [{ documento: 'lista' as const, destacado: false }, 'varios_movimientos'],
    [{ cantidad: 0, cantidadEur: null }, 'sin_importe'],
    [{ comercio: '' }, 'sin_comercio'],
  ])('%p is unreadable (%s)', (facts, reason) => {
    expect(decideCapture({ ...FACTS, ...facts }, TODAY)).toEqual({
      kind: 'unreadable',
      reason,
    });
  });
});
