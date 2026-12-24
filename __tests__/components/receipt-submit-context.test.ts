import { buildReceiptProvenance } from '@/components/ai/receiptSubmitContext';

const RECEIPT = {
  rcpt: '1',
  fecha: '2026-09-20',
  tipo: 'Supermercado',
  accion: 'Gasto',
  que: 'Mercadona',
  plataforma_pago: 'Visa',
  cantidad: 43.2,
  content_hash: 'a'.repeat(64),
  merchant_id: 'm-1',
  confianza: 0.92,
  comercio: 'Mercadona',
  needs_review: [],
};

describe('buildReceiptProvenance', () => {
  it('sends nothing extra for a manual entry', () => {
    expect(buildReceiptProvenance(undefined)).toEqual({});
    expect(buildReceiptProvenance({ confianza: 0.9 })).toEqual({});
  });

  // `rcpt` is the only marker; anything else is a hand-edited URL and must not
  // be able to fake a receipt confirmation.
  it('ignores an rcpt value that is not exactly "1"', () => {
    expect(buildReceiptProvenance({ ...RECEIPT, rcpt: '0' })).toEqual({});
  });

  // `merchant_id` is what lets the next ticket with this print find the
  // Comercio the owner saves here.
  it('carries the provenance so the row can be traced to the image', () => {
    expect(buildReceiptProvenance(RECEIPT)).toEqual({
      origen: 'receipt',
      content_hash: 'a'.repeat(64),
      merchant_id: 'm-1',
      confianza: 0.92,
    });
  });
});
