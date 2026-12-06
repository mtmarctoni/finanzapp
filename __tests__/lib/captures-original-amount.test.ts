import {
  formatOriginal,
  originalNote,
  readOriginal,
} from '@/lib/captures/original-amount';

describe('original amount note', () => {
  it('writes the amount in Spanish format with its currency', () => {
    expect(originalNote(150000, 'JPY')).toBe(
      'Importe original: 150.000,00 JPY',
    );
    expect(formatOriginal(4.2, 'GBP')).toBe('4,20 GBP');
  });

  it('says when no currency was shown', () => {
    expect(formatOriginal(12.5, '')).toBe('12,50 (moneda no indicada)');
  });

  it('reads back what it wrote', () => {
    expect(readOriginal(originalNote(1500, 'JPY'))).toBe('1.500,00 JPY');
    expect(readOriginal(originalNote(12.5, ''))).toBe(
      '12,50 (moneda no indicada)',
    );
  });

  it('stops at the next note', () => {
    expect(readOriginal('Importe original: 23,80 USD · mitad de 22,10 €')).toBe(
      '23,80 USD',
    );
  });

  it.each([null, '', 'Pagado con prisa', 'Importe original: mucho'])(
    'ignores %p',
    (note) => {
      expect(readOriginal(note)).toBeNull();
    },
  );
});
