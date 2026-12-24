import { shopName, usableComercio } from '@/lib/filing/comercio';
import { mostUsed } from '@/lib/filing/most-used';
import { keptDescription } from '@/lib/filing/nota';

describe('usableComercio', () => {
  it('takes a shop, without the spaces around it', () => {
    expect(usableComercio(' Mercadona ')).toBe('Mercadona');
    expect(usableComercio('24/7')).toBe('24/7');
    expect(usableComercio('Bar 33')).toBe('Bar 33');
  });

  it.each([
    null,
    undefined,
    '',
    '  ',
    '12',
    '12,50',
    '-3.5',
    'Importe original: 12,00 USD',
    'Otro importe leído: 21,95 EUR',
    'mitad de 40,00 €',
    ' mitad de 40,00 €',
  ])('refuses %p', (value) => {
    expect(usableComercio(value)).toBe('');
  });
});

describe('shopName', () => {
  it('is the shop, or Qué when the entry names none', () => {
    expect(shopName({ detalle2: 'Mercadona', que: 'Supermercado' })).toBe(
      'Mercadona',
    );
    expect(shopName({ detalle2: '12', que: 'Frutería Paco' })).toBe(
      'Frutería Paco',
    );
  });
});

describe('mostUsed', () => {
  const same = (value: string) => value;

  it('counts, and takes the latest on a tie', () => {
    expect(mostUsed(['a', 'b', 'b'], same)).toEqual({ item: 'b', count: 2 });
    expect(mostUsed(['a', 'b', 'b', 'a'], same)).toEqual({
      item: 'a',
      count: 2,
    });
    expect(mostUsed([], same)).toBeNull();
  });
});

describe('keptDescription', () => {
  it('keeps a paper receipt, and a screen that names the shared account', () => {
    expect(keptDescription('recibo', 'Leche y pan')).toBe('Leche y pan');
    expect(keptDescription('movimiento', 'Online')).toBe('');
    expect(keptDescription('lista', 'Online')).toBe('');
    expect(keptDescription('movimiento', 'Cena JOYNTLANDA')).toBe(
      'Cena JOYNTLANDA',
    );
  });
});
