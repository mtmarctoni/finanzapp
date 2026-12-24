import { NOTE_PREFIXES } from '@/lib/captures/notes';

/** An old habit: an amount or a reading typed where the shop belongs. */
const ONLY_A_NUMBER = /^-?[0-9]+([.,][0-9]+)?$/;

/**
 * The shop an entry names in Comercio (`detalle2`), or `''` when it names
 * none: the field is empty, is only a number, or holds one of the app's own
 * notes (captures saved before December 2026).
 *
 * This is the one place that decides it. The shop's history, the owner's
 * list, the duplicate check, the messages and the review list all ask here.
 */
export function usableComercio(detalle2: string | null | undefined): string {
  const value = detalle2?.trim() ?? '';
  if (ONLY_A_NUMBER.test(value)) return '';
  if (NOTE_PREFIXES.some((prefix) => value.startsWith(prefix))) return '';
  return value;
}

/** What to call an entry: its shop, or Qué for one that names no shop. */
export function shopName(entry: {
  detalle2?: string | null;
  que: string;
}): string {
  return usableComercio(entry.detalle2) || entry.que;
}
