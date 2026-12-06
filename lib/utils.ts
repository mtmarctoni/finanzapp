import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * The owner's time zone. Anything that runs on the server (where the process
 * zone is UTC) and needs a calendar day or a wall-clock time uses this
 * explicitly instead of the process zone.
 */
export const OWNER_TIME_ZONE = 'Europe/Madrid';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(
  dateString: string | Date,
  includeTime: boolean = false,
) {
  const date =
    typeof dateString === 'string' ? new Date(dateString) : dateString;

  const dateOptions: Intl.DateTimeFormatOptions = {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  };

  if (includeTime) {
    return date.toLocaleString('es-ES', {
      ...dateOptions,
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  return date.toLocaleDateString('es-ES', dateOptions);
}

/**
 * es-ES skips the thousands dot on 4-digit numbers ("1234,56 €") by default;
 * money reads better grouped consistently ("1.234,56 €").
 */
const EUR = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  useGrouping: 'always',
});

export function formatCurrency(amount: number) {
  return EUR.format(amount);
}

/**
 * Escape `%`, `_` and `\` so a user-supplied string can be safely embedded
 * in a SQL LIKE / ILIKE pattern. Without escaping, end users (or the
 * public API) can inject wildcards that force expensive scans or bypass
 * obvious matching semantics.
 *
 * Use together with the standard `ILIKE $1` parameterized binding, e.g.
 *   `params.push("%" + escapeLikePattern(search) + "%")`.
 */
export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Checks if a transaction should be split (joyntlanda logic)
 * Returns true if the transaction is a 'Gasto' and either:
 * - plataforma_pago equals 'joyntlanda' (case-insensitive)
 * - detalle1 contains 'joyntlanda' (case-insensitive)
 */
/**
 * The owner's half of a shared total, used by both the finance form and
 * screenshot captures. The total is rounded to whole cents, then halved, so
 * the result is a multiple of half a cent and is not rounded again: 12,51
 * gives 6,255, and the form, which shows twice the stored half, reopens it as
 * 12,51 (the column is unbounded NUMERIC). A total with more than two
 * decimals is rounded to cents first, so its half is not exact.
 */
export function halfOf(total: number): number {
  return Math.round(total * 100) / 200;
}

export function shouldSplitTransaction(
  plataforma_pago: string,
  detalle1: string | null | undefined,
  accion: string,
): boolean {
  return (
    accion === 'Gasto' &&
    (plataforma_pago.toLowerCase() === 'joyntlanda' ||
      (detalle1?.toLowerCase().includes('joyntlanda') ?? false))
  );
}
