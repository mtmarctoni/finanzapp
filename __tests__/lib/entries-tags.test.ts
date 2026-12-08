import {
  MAX_TAG_LENGTH,
  MAX_TAGS,
  normalizeTags,
  tagKey,
} from '@/lib/entries/tags';

describe('tagKey', () => {
  it('ignores case, accents and extra whitespace', () => {
    expect(tagKey('  Viaje   Barcelona ')).toBe('viaje barcelona');
    expect(tagKey('VIAJÉ')).toBe('viaje');
  });
});

describe('normalizeTags', () => {
  it('trims, drops empties and keeps the first spelling of each tag', () => {
    expect(normalizeTags(['  Viaje  ', 'viaje', 'VIAJÉ', '', 'GSX'])).toEqual([
      'Viaje',
      'GSX',
    ]);
  });

  it('drops a tag made only of whitespace', () => {
    expect(normalizeTags(['   ', '\t', 'GSX'])).toEqual(['GSX']);
  });

  it('reuses the spelling of a tag that already exists', () => {
    expect(normalizeTags(['viaje barcelona'], ['Viaje Barcelona'])).toEqual([
      'Viaje Barcelona',
    ]);
  });

  it('returns an empty list for no input', () => {
    expect(normalizeTags(undefined)).toEqual([]);
    expect(normalizeTags(null)).toEqual([]);
  });

  it('rejects a tag longer than the limit', () => {
    expect(MAX_TAG_LENGTH).toBe(40);
    expect(normalizeTags(['x'.repeat(40)])).toEqual(['x'.repeat(40)]);
    expect(() => normalizeTags(['x'.repeat(41)])).toThrow(
      'Etiqueta demasiado larga',
    );
  });

  it('rejects more tags than the limit', () => {
    expect(MAX_TAGS).toBe(20);
    expect(
      normalizeTags(Array.from({ length: 20 }, (_, i) => `t${i}`)),
    ).toHaveLength(20);
    expect(() =>
      normalizeTags(Array.from({ length: 21 }, (_, i) => `t${i}`)),
    ).toThrow('Demasiadas etiquetas');
  });
});
