import {
  captureOrigen,
  parseOrigen,
  PENDING_ORIGEN_PATTERN,
  REVIEW_REASONS,
  reviewLabel,
  type ReviewReason,
} from '@/lib/captures/origen';

const ALL: ReviewReason[] = REVIEW_REASONS;

describe('captureOrigen', () => {
  it('waits for the owner even with nothing to check', () => {
    expect(captureOrigen([])).toBe('captura_revisar');
  });

  it('stores one letter per reason after the pending prefix', () => {
    expect(captureOrigen(['duplicado', 'moneda'])).toBe('captura_revisar:dm');
  });

  it('fits the VARCHAR(32) column with every reason at once', () => {
    expect(captureOrigen(ALL).length).toBeLessThanOrEqual(32);
  });

  it('has a letter for a new shop and for a doubtful category', () => {
    expect(captureOrigen(['comercio_nuevo', 'categoria'])).toBe(
      'captura_revisar:nt',
    );
  });

  it('gives every reason its own letter', () => {
    const codes = ALL.map((reason) => captureOrigen([reason]));
    expect(new Set(codes).size).toBe(ALL.length);
  });
});

describe('parseOrigen', () => {
  it('reads back every reason it wrote, in order', () => {
    expect(parseOrigen(captureOrigen(ALL))).toEqual({
      kind: 'pending',
      reasons: ALL,
    });
  });

  it('reads a reviewed capture', () => {
    expect(parseOrigen('captura')).toEqual({ kind: 'reviewed' });
  });

  it('reads a pending capture saved before reasons were stored', () => {
    expect(parseOrigen('captura_revisar')).toEqual({
      kind: 'pending',
      reasons: [],
    });
  });

  it('skips a letter it does not know', () => {
    expect(parseOrigen('captura_revisar:dz')).toEqual({
      kind: 'pending',
      reasons: ['duplicado'],
    });
  });

  it.each(['manual', 'receipt', '', null, 'captura_revisarx'])(
    'treats %p as not a capture',
    (origen) => {
      expect(parseOrigen(origen)).toEqual({ kind: 'other' });
    },
  );
});

describe('PENDING_ORIGEN_PATTERN', () => {
  /** SQL LIKE with backslash escapes, enough to check the pattern. */
  function like(value: string, pattern: string): boolean {
    const source = pattern.replace(/\\(.)|%|_|[.*+?^${}()|[\]]/g, (m, esc) =>
      esc
        ? esc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        : m === '%'
          ? '.*'
          : m === '_'
            ? '.'
            : `\\${m}`,
    );
    return new RegExp(`^${source}$`).test(value);
  }

  it('matches every pending origen and nothing else', () => {
    expect(like('captura_revisar', PENDING_ORIGEN_PATTERN)).toBe(true);
    expect(like(captureOrigen(['fecha']), PENDING_ORIGEN_PATTERN)).toBe(true);
    expect(like('captura', PENDING_ORIGEN_PATTERN)).toBe(false);
    expect(like('capturaXrevisar', PENDING_ORIGEN_PATTERN)).toBe(false);
  });
});

describe('reviewLabel', () => {
  const plain = { sinEuros: false, mitad: false };

  it('says whether the euro amount is missing or needs checking', () => {
    expect(reviewLabel('moneda', { ...plain, sinEuros: true })).toBe(
      'Falta el importe en euros',
    );
    expect(reviewLabel('moneda', plain)).toBe('Comprueba el importe en euros');
  });

  it('says whether the half was stored or the account is in doubt', () => {
    expect(reviewLabel('compartido', { ...plain, mitad: true })).toBe(
      'Cuenta compartida: guardada la mitad',
    );
    expect(reviewLabel('compartido', plain)).toBe(
      '¿Cuenta compartida? Guardado entero',
    );
  });

  it('names a new shop and a doubtful category', () => {
    expect(reviewLabel('comercio_nuevo', plain)).toBe('Comercio nuevo');
    expect(reviewLabel('categoria', plain)).toBe('Comprueba la categoría');
  });

  it('has a label for every reason', () => {
    for (const reason of ALL) expect(reviewLabel(reason, plain)).toBeTruthy();
  });
});
