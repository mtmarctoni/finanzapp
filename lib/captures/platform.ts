/**
 * Match the bank or card read off a screenshot to one of the owner's own
 * `plataforma_pago` values, so a Revolut capture lands under the label the
 * owner already uses ("Revolut", "Tarjeta Revolut"...) instead of a new
 * spelling that splits their analytics.
 *
 * Deliberately conservative: a match needs every word of the shorter name to
 * appear in the longer one (or one compact name to contain the other, so
 * "CaixaBank" matches "Caixa"). When nothing clearly corresponds the bank's
 * own name is used; a near miss is worse than a new label, because a new
 * label is visible and a wrong one is not.
 */

function words(value: string): string[] {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean);
}

/** Generic words that never identify a bank on their own. */
const GENERIC = new Set([
  'tarjeta',
  'card',
  'cuenta',
  'account',
  'banco',
  'bank',
  'app',
  'debito',
  'credito',
  'debit',
  'credit',
  'de',
  'la',
  'el',
]);

function corresponds(bank: string[], option: string[]): boolean {
  const bankKey = bank.filter((w) => !GENERIC.has(w));
  const optionKey = option.filter((w) => !GENERIC.has(w));
  if (bankKey.length === 0 || optionKey.length === 0) return false;

  const [shorter, longer] =
    bankKey.length <= optionKey.length
      ? [bankKey, optionKey]
      : [optionKey, bankKey];
  if (shorter.every((w) => longer.includes(w))) return true;

  // "caixabank" vs "caixa": compare the joined names, but only when the
  // shorter one is long enough to be a name and not a fragment.
  const a = bankKey.join('');
  const b = optionKey.join('');
  const [small, big] = a.length <= b.length ? [a, b] : [b, a];
  return small.length >= 4 && big.startsWith(small);
}

/**
 * The owner's value that corresponds to `bank`, or `null`.
 *
 * `options` is expected most-used first (as `listPaymentPlatforms` returns
 * them), so on a tie the label the owner actually uses most wins.
 */
export function matchPaymentPlatform(
  bank: string,
  options: readonly string[],
): string | null {
  const bankWords = words(bank);
  if (bankWords.length === 0) return null;

  const exact = options.find(
    (option) => words(option).join(' ') === bankWords.join(' '),
  );
  if (exact) return exact;

  return (
    options.find((option) => corresponds(bankWords, words(option))) ?? null
  );
}
