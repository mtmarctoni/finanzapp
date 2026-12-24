/**
 * The receipt provenance a submit has to carry, taken from the query params
 * alone.
 *
 * It lives here, as a module that imports nothing, for the same reason
 * `imageDownscale.ts` does: it cannot go in `lib/` (`.dependency-cruiser.js`
 * fails closed on `components/ -> lib/` outside a short allow-list) and it
 * cannot go in `finance-form.tsx` (importing the component to test one pure
 * function drags in `next/navigation`, `next-auth/react`, every Radix
 * primitive and, through `lib/actions.ts`, `next/cache`).
 */

export interface ReceiptPrefill {
  rcpt?: string;
  content_hash?: string;
  merchant_id?: string;
  confianza?: number;
}

/**
 * Every field is optional because a manual entry contributes `{}`, and
 * `origen` is what turns that `{}` into a receipt row. A required `origen`
 * here would force a cast at the one call site that must not have one.
 */
export interface ReceiptProvenance {
  origen?: 'receipt';
  content_hash?: string;
  merchant_id?: string;
  confianza?: number;
}

export function buildReceiptProvenance(
  parsedData: ReceiptPrefill | undefined,
): ReceiptProvenance {
  if (parsedData?.rcpt !== '1') return {};

  return {
    origen: 'receipt',
    content_hash: parsedData.content_hash,
    merchant_id: parsedData.merchant_id,
    confianza: parsedData.confianza,
  };
}
