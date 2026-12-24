import type { NormalizedFacts } from '@/lib/receipts/extract';
import { shouldSplitTransaction } from '@/lib/utils';

/**
 * The part of the model's description that goes into Nota.
 *
 * A paper receipt keeps it: it says what was bought. A bank screen does not:
 * it would only say "Online transaction". The exception is a description that
 * names the shared account, because that word is what makes the app, and
 * later the edit form, store and show the half.
 */
export function keptDescription(
  documento: NormalizedFacts['documento'],
  description: string,
): string {
  const namesSharedAccount = shouldSplitTransaction('', description, 'Gasto');
  return documento === 'recibo' || namesSharedAccount ? description : '';
}
