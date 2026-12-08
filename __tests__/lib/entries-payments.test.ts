import { paymentLabel, paymentRemaining } from '@/lib/entries/payments';
import { formatCurrency } from '@/lib/utils';

describe('paymentLabel', () => {
  it('names the payment, the paid amount and the plan total', () => {
    expect(paymentLabel({ numero: 12, pagado: 424.8, total: 1750 })).toBe(
      `Pago 12 · ${formatCurrency(424.8)} de ${formatCurrency(1750)}`,
    );
  });

  it('says what has been paid when the plan has no total', () => {
    expect(paymentLabel({ numero: 39, pagado: 19222.47, total: null })).toBe(
      `Pago 39 · ${formatCurrency(19222.47)} pagados`,
    );
  });
});

describe('paymentRemaining', () => {
  it('is the total minus what has been paid', () => {
    expect(
      paymentRemaining({ numero: 12, pagado: 424.8, total: 1750 }),
    ).toBeCloseTo(1325.2, 2);
  });

  it('never goes below zero', () => {
    expect(paymentRemaining({ numero: 60, pagado: 1800, total: 1750 })).toBe(0);
  });

  it('is null without a total', () => {
    expect(
      paymentRemaining({ numero: 39, pagado: 19222.47, total: null }),
    ).toBeNull();
  });
});
