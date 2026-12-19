import {
  SQL_FOLD_FROM,
  SQL_FOLD_TO,
  foldSql,
  foldText,
  matchesSearch,
  parseTagMatch,
  parseTagParams,
  searchWords,
} from '@/lib/search-text';

describe('foldText', () => {
  it('lowers case and removes accents', () => {
    expect(foldText('Café ÉXITO Niño')).toBe('cafe exito nino');
  });
});

describe('searchWords', () => {
  it('splits on whitespace and drops empties', () => {
    expect(searchWords('  Mercadona   enero ')).toEqual(['mercadona', 'enero']);
    expect(searchWords('   ')).toEqual([]);
    expect(searchWords(undefined)).toEqual([]);
  });

  it('keeps at most 8 words', () => {
    expect(searchWords('a b c d e f g h i j')).toHaveLength(8);
  });
});

describe('matchesSearch', () => {
  it('needs every word somewhere in the fields', () => {
    expect(
      matchesSearch(['Café Central', null, 'Viaje'], ['cafe', 'viaje']),
    ).toBe(true);
    expect(matchesSearch(['Café Central'], ['cafe', 'japon'])).toBe(false);
  });

  it('matches everything with no words', () => {
    expect(matchesSearch(['x'], [])).toBe(true);
  });
});

describe('parseTagParams', () => {
  it('trims, drops empties and exact duplicates', () => {
    expect(parseTagParams(['Viaje', ' ', 'Viaje', 'Japón'])).toEqual([
      'Viaje',
      'Japón',
    ]);
    expect(parseTagParams('Viaje')).toEqual(['Viaje']);
    expect(parseTagParams('')).toEqual([]);
    expect(parseTagParams(undefined)).toEqual([]);
  });

  it('keeps at most 20 tags', () => {
    expect(
      parseTagParams(Array.from({ length: 25 }, (_, i) => `t${i}`)),
    ).toHaveLength(20);
  });
});

describe('parseTagMatch', () => {
  it('is any only for exactly any', () => {
    expect(parseTagMatch('any')).toBe('any');
    expect(parseTagMatch('ANY')).toBe('all');
    expect(parseTagMatch('all')).toBe('all');
    expect(parseTagMatch(null)).toBe('all');
  });
});

describe('SQL fold', () => {
  it('maps every letter the same way as foldText', () => {
    expect(SQL_FOLD_FROM).toHaveLength(SQL_FOLD_TO.length);
    SQL_FOLD_FROM.split('').forEach((ch, i) =>
      expect(foldText(ch)).toBe(SQL_FOLD_TO[i]),
    );
  });

  it('covers upper-case accented letters', () => {
    expect(SQL_FOLD_FROM).toContain('É');
    expect(SQL_FOLD_FROM).toContain('Á');
    expect(SQL_FOLD_FROM).toContain('Ñ');
  });

  it('wraps an expression in translate(lower(...))', () => {
    expect(foldSql('que')).toBe(
      `translate(lower(que), '${SQL_FOLD_FROM}', '${SQL_FOLD_TO}')`,
    );
  });
});
