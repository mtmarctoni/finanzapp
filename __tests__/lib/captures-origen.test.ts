import {
  captureOrigen,
  parseOrigen,
  PENDING_ORIGEN_PATTERN,
  REVIEW_LABELS,
  type ReviewReason,
} from '@/lib/captures/origen';

const ALL = Object.keys(REVIEW_LABELS) as ReviewReason[];

describe('captureOrigen', () => {
  it('is a plain captura with nothing to review', () => {
    expect(captureOrigen([])).toBe('captura');
  });

  it('stores one letter per reason after the pending prefix', () => {
    expect(captureOrigen(['duplicado', 'moneda'])).toBe('captura_revisar:dm');
  });

  it('fits the VARCHAR(32) column with every reason at once', () => {
    expect(captureOrigen(ALL).length).toBeLessThanOrEqual(32);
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
