import { normalizeFacts, type PaymentFacts } from '@/lib/receipts/extract';

jest.mock('ai', () => ({ generateObject: jest.fn() }));
jest.mock('@/lib/ai/fallback', () => ({ raceFreeProviders: jest.fn() }));

const BASE: PaymentFacts = {
  documento: 'movimiento',
  movimiento_destacado: false,
  comercio: ' Mercadona ',
  cantidad: 43.2,
  moneda: 'EUR',
  cantidad_eur: 43.2,
  fecha: '2026-12-06',
  hora: '14:32',
  direccion: 'gasto',
  banco: 'Revolut',
  plataforma_pago: '',
  tipo: 'Supermercado',
  detalle1: '',
  confianza: 0.9,
};

describe('normalizeFacts', () => {
  it('trims and keeps a clean single-movement read', () => {
    const facts = normalizeFacts(BASE);
    expect(facts).toMatchObject({
      documento: 'movimiento',
      comercio: 'Mercadona',
      cantidad: 43.2,
      moneda: 'EUR',
      cantidadEur: 43.2,
      fecha: '2026-12-06',
      hora: '14:32',
      direccion: 'gasto',
    });
  });

  it.each([
    ['Lista de movimientos', 'lista'],
    ['receipt', 'recibo'],
    ['Ticket', 'recibo'],
    ['otro', 'otro'],
    ['Transacción', 'movimiento'],
    ['something new', 'movimiento'],
  ])('maps documento %p to %p', (raw, expected) => {
    expect(normalizeFacts({ ...BASE, documento: raw }).documento).toBe(
      expected,
    );
  });

  it.each([
    ['ingreso', 'ingreso'],
    ['Reembolso', 'ingreso'],
    ['refund', 'ingreso'],
    ['Devolución', 'ingreso'],
    ['gasto', 'gasto'],
    ['expense', 'gasto'],
    ['', 'gasto'],
  ])('maps direccion %p to %p', (raw, expected) => {
    expect(normalizeFacts({ ...BASE, direccion: raw }).direccion).toBe(
      expected,
    );
  });

  it('treats a missing currency and the euro sign as EUR', () => {
    expect(normalizeFacts({ ...BASE, moneda: '' }).moneda).toBe('EUR');
    expect(normalizeFacts({ ...BASE, moneda: '€' }).moneda).toBe('EUR');
    expect(normalizeFacts({ ...BASE, moneda: 'usd' }).moneda).toBe('USD');
  });

  it('in euros, the shown amount is the charge whatever cantidad_eur says', () => {
    const facts = normalizeFacts({ ...BASE, cantidad_eur: 0 });
    expect(facts.cantidadEur).toBe(43.2);
  });

  it('in another currency, only an euro amount read off the screen counts', () => {
    expect(
      normalizeFacts({ ...BASE, moneda: 'USD', cantidad: 12, cantidad_eur: 0 })
        .cantidadEur,
    ).toBeNull();
    expect(
      normalizeFacts({
        ...BASE,
        moneda: 'USD',
        cantidad: 12,
        cantidad_eur: 11.05,
      }).cantidadEur,
    ).toBe(11.05);
  });

  it('drops a date or time that is not real', () => {
    const facts = normalizeFacts({ ...BASE, fecha: 'Hoy', hora: '2 PM' });
    expect(facts.fecha).toBeNull();
    expect(facts.hora).toBeNull();
  });

  it('clamps confidence and rounds amounts to cents', () => {
    const facts = normalizeFacts({
      ...BASE,
      cantidad: 10.005,
      cantidad_eur: 10.005,
      confianza: 1.4,
    });
    expect(facts.confianza).toBe(1);
    expect(facts.cantidad).toBe(10.01);
  });
});
