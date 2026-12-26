const KEPT_LENGTH = 4_000;

/**
 * What is kept of a text from outside.
 *
 * - Postgres refuses a NUL character in a text, and that would fail the save.
 * - A key can be in there by mistake, and keys are stored only as a hash. No
 *   word border before `fa_`: after a line break the raw JSON reads `\nfa_`.
 *
 * The keys go before the text is cut, so that a cut never leaves half a key.
 */
export function keptText(text: string): string {
  return text
    .slice(0, 2 * KEPT_LENGTH)
    .replaceAll('\0', '')
    .replace(/fa_\w{8,}/g, 'fa_***')
    .slice(0, KEPT_LENGTH);
}
