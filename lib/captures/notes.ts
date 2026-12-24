/**
 * The app's own notes on a capture, written and read only here:
 *
 * - "Importe original: 23,80 USD": the amount shown in another currency;
 * - "Otro importe leído: 21,95 EUR": a second euro amount on the screen;
 * - "mitad de 40,00 €": the whole payment, when only the half was stored.
 *
 * They live in Nota (`detalle1`), after the description if there is one,
 * joined with " · ". Captures saved before December 2026 hold them in
 * Comercio (`detalle2`), so readers look in Nota first and then there.
 *
 * When the screen showed no euro amount the entry is saved with `cantidad`
 * 0 and the first note is the only record of what was paid, so the review
 * list reads it back to show the real amount as the headline. The wording
 * stays true once the owner has entered the euros, so it never needs
 * cleaning up.
 */

const ORIGINAL_PREFIX = 'Importe original: ';
const OTHER_EURO_PREFIX = 'Otro importe leído: ';
const HALF_PREFIX = 'mitad de ';

/** How each of the app's own notes starts. */
export const NOTE_PREFIXES = [
  ORIGINAL_PREFIX,
  OTHER_EURO_PREFIX,
  HALF_PREFIX,
] as const;

const SEPARATOR = ' · ';

/** Shown when the image had an amount but no currency the server knows. */
const UNKNOWN_CURRENCY = '(moneda no indicada)';

const NUMBER = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: true,
});

const EUROS = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
});

/** Plain spaces: some notification renderers show NBSP oddly. */
export function euros(amount: number): string {
  return EUROS.format(amount).replace(/\s/g, ' ');
}

/** "1.500,00 JPY", with plain spaces for notification renderers. */
export function formatOriginal(amount: number, currency: string): string {
  const shown = NUMBER.format(amount).replace(/\s/g, ' ');
  return `${shown} ${currency || UNKNOWN_CURRENCY}`;
}

export function originalNote(amount: number, currency: string): string {
  return `${ORIGINAL_PREFIX}${formatOriginal(amount, currency)}`;
}

/**
 * A euro read that also showed a different euro figure: the stored amount is
 * the main one, and the other is kept here so the owner can pick.
 */
export function otherEuroNote(amount: number): string {
  return `${OTHER_EURO_PREFIX}${formatOriginal(amount, 'EUR')}`;
}

/** The note on a shared-account entry: "mitad de 40,00 €". */
export function halfNote(total: number): string {
  return `${HALF_PREFIX}${euros(total)}`;
}

/** The text to store in Nota: the parts that are not empty, in order. */
export function joinNotes(parts: readonly string[]): string {
  return parts.filter(Boolean).join(SEPARATOR);
}

/**
 * One note with its amount, anywhere in the text: the owner may have typed
 * before it. "mitad de" is also ordinary Spanish, so that one only counts at
 * the start of a part.
 */
const NOTE = new RegExp(
  `(?:${ORIGINAL_PREFIX}|${OTHER_EURO_PREFIX})\\d[\\d.]*,\\d{2} \\S[^·]*` +
    `|(?<=^|${SEPARATOR})${HALF_PREFIX}\\d[\\d.]*,\\d{2} €`,
  'g',
);

/** The app's own notes in a text, in order, without the owner's words. */
export function appNotes(text: string | null | undefined): string[] {
  return (text?.trim().match(NOTE) ?? []).map((note) => note.trim());
}

/** "1.500,00 JPY" from a text that holds that note; `null` for any other. */
export function readOriginal(text: string | null | undefined): string | null {
  const note = appNotes(text).find((part) => part.startsWith(ORIGINAL_PREFIX));
  return note?.slice(ORIGINAL_PREFIX.length) ?? null;
}

/** Whether a text carries the note `halfNote` writes. */
export function hasHalfNote(text: string | null | undefined): boolean {
  return appNotes(text).some((part) => part.startsWith(HALF_PREFIX));
}
