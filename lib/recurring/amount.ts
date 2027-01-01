/**
 * The two amounts of a payment: the whole one, which the screens show, and the
 * stored one, which an entry gets. On the shared account the stored one is the
 * owner's half.
 */

import { halfOf, shouldSplitTransaction } from '@/lib/utils';

interface OnAccount {
  accion: string;
  plataforma_pago: string;
  detalle1: string | null;
}

export function isShared(row: OnAccount): boolean {
  return shouldSplitTransaction(row.plataforma_pago, row.detalle1, row.accion);
}

/** The whole payment of a stored amount: twice as much on the shared account. */
export function wholeOf(stored: number, row: OnAccount): number {
  return isShared(row) ? stored * 2 : stored;
}

/** What an entry gets of a whole payment: the half on the shared account. */
export function storedOf(whole: number, row: OnAccount): number {
  return isShared(row) ? halfOf(whole) : whole;
}

/** The same stored amount, up to half a cent: old halves were rounded to cents. */
export function sameStored(a: number, b: number): boolean {
  return Math.abs(Math.round(a * 200) - Math.round(b * 200)) <= 1;
}
