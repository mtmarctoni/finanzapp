import { formatCurrency } from '@/lib/utils';
import type { PaymentCount } from '@/types/finance';

/**
 * Display helpers for a payment count. Kept apart from `payments.ts`, which
 * queries the database, so client components can import them.
 */

/** Rounded to cents, as a JS number: NUMERIC arrives as a string. */
export function toCents(value: number | string): number {
  return Math.round(Number(value) * 100) / 100;
}

/** "Pago 12 · 424,80 € de 1.750,00 €", or "Pago 39 · 19.222,47 € pagados". */
export function paymentLabel(pago: PaymentCount): string {
  const paid = formatCurrency(pago.pagado);
  return pago.total === null
    ? `Pago ${pago.numero} · ${paid} pagados`
    : `Pago ${pago.numero} · ${paid} de ${formatCurrency(pago.total)}`;
}

/** What is left of the plan, never below 0; null when it has no total. */
export function paymentRemaining(pago: PaymentCount): number | null {
  if (pago.total === null) return null;
  return Math.max(0, toCents(pago.total - pago.pagado));
}
