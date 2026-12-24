import {
  appNotes,
  formatOriginal,
  halfNote,
  hasHalfNote,
  joinNotes,
  originalNote,
  otherEuroNote,
  readOriginal,
} from '@/lib/captures/notes';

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

  it('finds the note anywhere in the text', () => {
    expect(
      readOriginal(
        'Cena con Ana · Importe original: 23,80 USD · mitad de 1,00 €',
      ),
    ).toBe('23,80 USD');
    expect(readOriginal('Ojo, Importe original: 1.500,00 JPY')).toBe(
      '1.500,00 JPY',
    );
  });

  it.each([null, '', 'Pagado con prisa', 'Importe original: mucho'])(
    'ignores %p',
    (note) => {
      expect(readOriginal(note)).toBeNull();
    },
  );
});

describe('the notes in Nota', () => {
  it('joins the parts that are not empty', () => {
    expect(joinNotes(['', originalNote(30, 'USD'), halfNote(40)])).toBe(
      'Importe original: 30,00 USD · mitad de 40,00 €',
    );
    expect(joinNotes(['', ''])).toBe('');
  });

  it('reads back only its own notes, not the words around them', () => {
    const notes = [originalNote(30, 'USD'), otherEuroNote(5), halfNote(40)];
    expect(appNotes(joinNotes(['Leche y pan', ...notes]))).toEqual(notes);
    expect(appNotes('Leche y pan')).toEqual([]);
    expect(appNotes(null)).toEqual([]);
  });

  it('tells the half note from ordinary words', () => {
    expect(hasHalfNote(`Cena joyntlanda · ${halfNote(1040)}`)).toBe(true);
    expect(hasHalfNote(halfNote(40))).toBe(true);
    expect(hasHalfNote('la mitad de 40,00 € es de Ana')).toBe(false);
    expect(hasHalfNote('mitad de la compra')).toBe(false);
    expect(hasHalfNote(null)).toBe(false);
  });
});
