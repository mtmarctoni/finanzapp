import {
  SQL_FOLD_FROM,
  SQL_FOLD_TO,
  dropTypedWord,
  foldSql,
  foldText,
  matchesSearch,
  parseTagMatch,
  parseTagParams,
  searchWords,
  suggestTags,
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

describe('suggestTags', () => {
  const tags = ['Butano', 'Gasolina', 'Gas natural', 'Japón', 'Recibos'];

  it('starts at 2 characters', () => {
    expect(suggestTags('g', tags, [])).toEqual([]);
    expect(suggestTags('ga', tags, [])).toEqual(['Gasolina', 'Gas natural']);
    expect(suggestTags('', tags, [])).toEqual([]);
  });

  it('ignores accents and case on both sides', () => {
    expect(suggestTags('JAPON', tags, [])).toEqual(['Japón']);
    expect(suggestTags('japón', ['JAPON'], [])).toEqual(['JAPON']);
  });

  it('puts names that start with the word before names that contain it', () => {
    expect(suggestTags('as', ['Casa', 'Asador', 'Gas', 'Asia'], [])).toEqual([
      'Asador',
      'Asia',
      'Casa',
      'Gas',
    ]);
  });

  it('matches only the last word', () => {
    expect(suggestTags('repsol but', tags, [])).toEqual(['Butano']);
    expect(suggestTags('butano re', tags, [])).toEqual(['Recibos']);
  });

  it('suggests nothing when the text ends with a space', () => {
    expect(suggestTags('butano ', tags, [])).toEqual([]);
  });

  it('leaves out tags already picked, compared exactly', () => {
    expect(suggestTags('ga', tags, ['Gasolina'])).toEqual(['Gas natural']);
    expect(suggestTags('ga', tags, ['gasolina'])).toEqual([
      'Gasolina',
      'Gas natural',
    ]);
  });

  it('keeps at most 5', () => {
    const many = Array.from({ length: 8 }, (_, i) => `viaje ${i}`);
    expect(suggestTags('vi', many, [])).toEqual(many.slice(0, 5));
  });

  it('suggests nothing once 20 tags are picked', () => {
    const picked = Array.from({ length: 20 }, (_, i) => `t${i}`);
    expect(suggestTags('bu', tags, picked)).toEqual([]);
    expect(suggestTags('bu', tags, picked.slice(1))).toEqual(['Butano']);
  });
});

describe('dropTypedWord', () => {
  it('removes the last word and keeps the others', () => {
    expect(dropTypedWord('repsol but')).toBe('repsol');
    expect(dropTypedWord('  luz   enero  gas')).toBe('luz enero');
  });

  it('gives an empty text for a single word', () => {
    expect(dropTypedWord('but')).toBe('');
  });

  it('keeps every word when the text ends with a space', () => {
    expect(dropTypedWord('repsol ')).toBe('repsol');
  });
});
