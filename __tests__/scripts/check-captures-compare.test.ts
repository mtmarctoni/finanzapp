import {
  compareRead,
  describePair,
  expectedSchema,
  toPairs,
  totals,
  type ExpectedRow,
} from '@/scripts/check-captures-compare';

const ROW: ExpectedRow = {
  file: '1.jpg',
  impreso: 'MERCADONA AVDA DIAGONAL 0412',
  comercio: 'Mercadona',
  cantidad: 43.2,
  fecha: '2026-12-06',
  hora: '14:32',
  categoria: 'Comida',
  que: 'Supermercado',
};

const FACTS = {
  comercio: 'Mercadona  Avda Diagonal 0412 ',
  comercioCorto: 'MERCADONA S.A.',
  cantidad: 43.2,
  cantidadEur: 43.2,
  fecha: '2026-12-06',
  hora: '14:32',
  clase: 'comida > supermercado',
};

const wrong = (row: ExpectedRow, facts: Partial<typeof FACTS> | object) =>
  compareRead(row, { ...FACTS, ...facts })
    .filter((result) => !result.ok)
    .map(({ field, expected, read }) => ({ field, expected, read }));

describe('compareRead', () => {
  it('ignores case, extra spaces and the shop noise', () => {
    expect(compareRead(ROW, FACTS).map((result) => result.field)).toEqual([
      'impreso',
      'comercio',
      'cantidad',
      'fecha',
      'hora',
    ]);
    expect(wrong(ROW, {})).toEqual([]);
  });

  it('says what was expected and what was read', () => {
    expect(
      wrong(ROW, {
        comercio: 'MERCADNA',
        comercioCorto: 'Frutería Paco',
        cantidad: 432,
        cantidadEur: 432,
        fecha: '2025-12-06',
        hora: null,
      }),
    ).toEqual([
      { field: 'impreso', expected: ROW.impreso, read: 'MERCADNA' },
      { field: 'comercio', expected: 'Mercadona', read: 'Frutería Paco' },
      { field: 'cantidad', expected: '43.2', read: '432' },
      { field: 'fecha', expected: '2026-12-06', read: '2025-12-06' },
      { field: 'hora', expected: '14:32', read: '(nada)' },
    ]);
  });

  it('reads an empty text as "not on the screen"', () => {
    const row = { ...ROW, fecha: '', hora: '' };
    expect(wrong(row, { fecha: null, hora: null })).toEqual([]);
    expect(wrong(row, { fecha: null })).toEqual([
      { field: 'hora', expected: '(nada)', read: '14:32' },
    ]);
  });

  it('does not check a field the file leaves out', () => {
    expect(compareRead({ file: '1.jpg', cantidad: 43.2 }, FACTS)).toHaveLength(
      1,
    );
  });

  it('compares the euro charge of a foreign payment', () => {
    expect(wrong(ROW, { cantidad: 47.1, cantidadEur: 43.2 })).toEqual([]);
    expect(wrong(ROW, { cantidad: 43.2, cantidadEur: null })).toEqual([]);
  });

  it('tells two names of only digits apart', () => {
    expect(
      wrong({ file: '1.jpg', comercio: '24/7' }, { comercioCorto: '365' }),
    ).toHaveLength(1);
  });
});

describe('the pair', () => {
  it('is described but never counted', () => {
    expect(describePair(ROW, FACTS)).toBe('comida > supermercado (igual)');
    expect(describePair(ROW, { ...FACTS, clase: '' })).toBe(
      'esperado Comida > Supermercado, leído (nada)',
    );
    expect(describePair({ file: '1.jpg' }, FACTS)).toBe(
      'leído comida > supermercado',
    );
  });

  it('comes from the rows, once each, without the incomplete ones', () => {
    expect(
      toPairs([ROW, { ...ROW, file: '2.jpg' }, { categoria: 'Ocio' }]),
    ).toEqual([{ tipo: 'Comida', que: 'Supermercado' }]);
  });
});

describe('totals', () => {
  it('counts each field over the pictures that give it', () => {
    const results = [
      ...compareRead(ROW, FACTS),
      ...compareRead({ file: '2.jpg', cantidad: 1 }, FACTS),
    ];
    expect(totals(results)).toEqual([
      'impreso: 1 de 1',
      'comercio: 1 de 1',
      'cantidad: 1 de 2',
      'fecha: 1 de 1',
      'hora: 1 de 1',
    ]);
  });
});

describe('expectedSchema', () => {
  it('ignores keys it does not know', () => {
    const { rows } = expectedSchema.parse({
      nota: 'x',
      rows: [{ ...ROW, tarjeta: '0000' }],
    });
    expect(rows).toEqual([ROW]);
  });
});
