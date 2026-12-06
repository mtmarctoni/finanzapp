import { matchPaymentPlatform } from '@/lib/captures/platform';

const OPTIONS = [
  'Tarjeta',
  'Revolut',
  'Caixa',
  'Bizum',
  'Tarjeta BBVA',
  'Efectivo',
];

describe('matchPaymentPlatform', () => {
  it.each([
    ['Revolut', 'Revolut'],
    ['revolut', 'Revolut'],
    ['CaixaBank', 'Caixa'],
    ['BBVA', 'Tarjeta BBVA'],
    ['Tarjeta Revolut', 'Revolut'],
  ])('matches %p to the owner label %p', (bank, expected) => {
    expect(matchPaymentPlatform(bank, OPTIONS)).toBe(expected);
  });

  it.each(['Wirex', 'Monzo', 'Bank', 'Tarjeta de débito', ''])(
    'finds nothing for %p',
    (bank) => {
      expect(matchPaymentPlatform(bank, OPTIONS)).toBeNull();
    },
  );

  it('does not match a short fragment', () => {
    expect(matchPaymentPlatform('ING', ['Ingresos varios'])).toBeNull();
  });

  it('prefers the exact label, then the most used one', () => {
    expect(
      matchPaymentPlatform('Revolut', ['Tarjeta Revolut', 'Revolut']),
    ).toBe('Revolut');
    expect(
      matchPaymentPlatform('Revolut Visa', ['Revolut', 'Visa Revolut card']),
    ).toBe('Revolut');
  });
});
