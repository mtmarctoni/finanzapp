/**
 * The amount a capture showed in another currency, kept in `detalle2` as
 * "Importe original: 23,80 USD". Written and read only here.
 *
 * When the screen showed no euro amount the entry is saved with `cantidad`
 * 0 and this note is the only record of what was paid, so the review list
 * reads it back to show the real amount as the headline. The wording stays
 * true once the owner has entered the euros, so it never needs cleaning up.
 */

const PREFIX = 'Importe original: ';

/** Shown when the image had an amount but no currency the server knows. */
const UNKNOWN_CURRENCY = '(moneda no indicada)';

const NUMBER = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: true,
});

/** "1.500,00 JPY", with plain spaces for notification renderers. */
export function formatOriginal(amount: number, currency: string): string {
  const shown = NUMBER.format(amount).replace(/\s/g, ' ');
  return `${shown} ${currency || UNKNOWN_CURRENCY}`;
}

export function originalNote(amount: number, currency: string): string {
  return `${PREFIX}${formatOriginal(amount, currency)}`;
}

/**
 * A euro read that also showed a different euro figure: the stored amount is
 * the main one, and the other is kept here so the owner can pick.
 */
export function otherEuroNote(amount: number): string {
  return `Otro importe leído: ${formatOriginal(amount, 'EUR')}`;
}

/** "1.500,00 JPY" from a note this module wrote; `null` for anything else. */
export function readOriginal(note: string | null | undefined): string | null {
  const value = note?.trim();
  if (!value?.startsWith(PREFIX)) return null;
  // Other notes may follow, joined with " · ".
  const original = value.slice(PREFIX.length).split(' · ')[0].trim();
  return /^\d[\d.]*,\d{2} \S/.test(original) ? original : null;
}
