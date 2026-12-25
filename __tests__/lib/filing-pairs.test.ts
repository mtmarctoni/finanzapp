import {
  buildPairList,
  matchPair,
  MAX_LIST_CHARS,
  MAX_PAIRS,
  pairLine,
  type UsedPair,
} from '@/lib/filing/pairs';

const used = (overrides: Partial<UsedPair>): UsedPair => ({
  tipo: 'Comida',
  que: 'Supermercado',
  deImagen: false,
  comercio: null,
  veces: 1,
  orden: 1,
  ...overrides,
});

const lines = (rows: UsedPair[]) => buildPairList(rows).map(pairLine);

describe('buildPairList', () => {
  it('puts the most used first, then the latest used', () => {
    expect(
      lines([
        used({ que: 'Pan', veces: 2, orden: 9 }),
        used({ que: 'Fruta', veces: 2, orden: 3 }),
        used({ que: 'Supermercado', veces: 7, orden: 20 }),
      ]),
    ).toEqual(['Comida > Supermercado', 'Comida > Fruta', 'Comida > Pan']);
  });

  it('leaves out entries from an image that name no usable Comercio', () => {
    expect(
      lines([
        used({ que: 'Mercadona', deImagen: true, comercio: null, veces: 9 }),
        used({ que: 'Lidl', deImagen: true, comercio: '', veces: 9 }),
        used({
          que: 'Uber',
          deImagen: true,
          comercio: 'Importe original: 12,00 USD',
          veces: 9,
        }),
        used({ deImagen: true, comercio: 'Mercadona' }),
      ]),
    ).toEqual(['Comida > Supermercado']);
  });

  it('adds up the uses of one pair across typed entries and images', () => {
    expect(
      lines([
        used({ que: 'Pan', veces: 3 }),
        used({ veces: 2 }),
        used({ veces: 2, deImagen: true, comercio: 'Mercadona' }),
      ]),
    ).toEqual(['Comida > Supermercado', 'Comida > Pan']);
  });

  it('offers a pair once, in the spelling used most', () => {
    expect(
      buildPairList([
        used({ tipo: 'comida', veces: 1 }),
        used({ tipo: 'Comida', veces: 5 }),
      ]),
    ).toEqual([{ tipo: 'Comida', que: 'Supermercado' }]);
  });

  it('skips a pair with an empty half', () => {
    expect(buildPairList([used({ que: ' ' }), used({ tipo: '' })])).toEqual([]);
  });

  it('stops at 60 lines', () => {
    const rows = Array.from({ length: 90 }, (_, i) =>
      used({ tipo: 'C', que: `q${i}`, orden: i + 1 }),
    );
    expect(buildPairList(rows)).toHaveLength(MAX_PAIRS);
  });

  it('gives more than 60 lines when it is asked to', () => {
    const seventyPairs = Array.from({ length: 70 }, (_, i) =>
      used({ tipo: 'C', que: `q${i}`, orden: i + 1 }),
    );
    expect(
      buildPairList(seventyPairs, { pairs: 300, chars: Infinity }),
    ).toHaveLength(70);
    expect(buildPairList(seventyPairs)).toHaveLength(60);
  });

  it('stays within 1,600 characters, and one long name costs only itself', () => {
    const rows = [
      used({ que: 'x'.repeat(MAX_LIST_CHARS), veces: 99 }),
      ...Array.from({ length: 50 }, (_, i) =>
        used({ que: `${i}`.padEnd(41, 'y'), orden: i + 2 }),
      ),
      used({ que: 'Pan', orden: 60 }),
    ];
    const list = lines(rows);
    expect(list.join('\n').length).toBeLessThanOrEqual(MAX_LIST_CHARS);
    expect(list).toContain('Comida > Pan');
    expect(list.length).toBeGreaterThan(30);
  });
});

describe('matchPair', () => {
  const PAIRS = [
    { tipo: 'Comida', que: 'Supermercado' },
    { tipo: 'Casa/Hogar', que: 'Luz > Gas' },
    { tipo: 'Educación', que: 'Librería' },
  ];

  it('ignores case, accents and extra spaces, and returns the exact text', () => {
    expect(matchPair('  educacion  >  LIBRERIA ', PAIRS)).toEqual(PAIRS[2]);
  });

  it('compares the whole line, so a name may hold ">" or "/"', () => {
    expect(matchPair('Casa/Hogar > Luz > Gas', PAIRS)).toEqual(PAIRS[1]);
    expect(matchPair('Casa/Hogar > Luz', PAIRS)).toBeNull();
  });

  it.each(['', '  ', 'Comida', 'Supermercado', 'Comida > Pan'])(
    'does not guess from %p',
    (answer) => {
      expect(matchPair(answer, PAIRS)).toBeNull();
    },
  );
});
