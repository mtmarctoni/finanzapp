import { formatDato, parseDato } from '@/lib/entries/dato';

describe('parseDato', () => {
  it('reads a comma decimal and trims the unit', () => {
    expect(parseDato('365,573', ' kWh ')).toEqual({
      dato_valor: 365.573,
      dato_unidad: 'kWh',
    });
  });

  it('reads a dot decimal', () => {
    expect(parseDato('365.573', 'kWh')).toEqual({
      dato_valor: 365.573,
      dato_unidad: 'kWh',
    });
  });

  it('accepts a number', () => {
    expect(parseDato(172, 'km')).toEqual({
      dato_valor: 172,
      dato_unidad: 'km',
    });
  });

  it('returns null when either part is missing or blank', () => {
    expect(parseDato('', 'km')).toBeNull();
    expect(parseDato('   ', 'km')).toBeNull();
    expect(parseDato(null, 'km')).toBeNull();
    expect(parseDato('12', '')).toBeNull();
    expect(parseDato('12', '   ')).toBeNull();
    expect(parseDato('12', undefined)).toBeNull();
  });

  it('returns null when the number is not finite', () => {
    expect(parseDato('abc', 'km')).toBeNull();
    expect(parseDato('12abc', 'km')).toBeNull();
    expect(parseDato(Number.NaN, 'km')).toBeNull();
    expect(parseDato(Number.POSITIVE_INFINITY, 'km')).toBeNull();
  });

  it('rejects a unit longer than 32 characters', () => {
    expect(parseDato('1', 'u'.repeat(32))).toEqual({
      dato_valor: 1,
      dato_unidad: 'u'.repeat(32),
    });
    expect(() => parseDato('1', 'u'.repeat(33))).toThrow(
      'Unidad demasiado larga',
    );
  });
});

describe('formatDato', () => {
  it('formats the number for es-ES followed by the unit', () => {
    expect(formatDato('365.573', 'kWh')).toBe('365,573 kWh');
    expect(formatDato(172, 'km')).toBe('172 km');
  });

  it('groups thousands and drops trailing zeros', () => {
    expect(formatDato(12345.5, 'km')).toBe('12.345,5 km');
    expect(formatDato('2.500', 'L')).toBe('2,5 L');
  });

  it('returns null when there is no dato', () => {
    expect(formatDato(null, null)).toBeNull();
    expect(formatDato(172, null)).toBeNull();
    expect(formatDato(null, 'km')).toBeNull();
  });
});
