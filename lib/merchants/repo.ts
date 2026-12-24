import { withClient } from '@/lib/db';
import { normalizeMerchantName } from '@/lib/merchants/normalize';

/**
 * The `merchants` table: one row per user and printed shop name.
 *
 * Every entry read from an image links to the row of the name printed on it
 * (`finance_entries.merchant_id`). Once the owner has confirmed such an
 * entry, the next image with the same print finds their Comercio through
 * that link (`lib/filing/file-entry.ts`).
 *
 * The table's other columns (`tipo`, `plataforma_pago`, the counters of
 * confirmations and corrections) are from when the app kept a memory of its
 * own here. Nothing reads them any more, and new rows leave them empty.
 */

/** `canonical_name` is `VARCHAR(255)`. */
const MAX_NAME = 255;

/**
 * Record that this printed name was seen, and return its row's id. The first
 * print is kept as the row's display name.
 */
export async function recordMerchantSeen(
  userId: string,
  printed: string,
): Promise<string> {
  const name = printed.slice(0, MAX_NAME);
  const normalizedName = normalizeMerchantName(name);
  if (!normalizedName) {
    throw new Error('Merchant name is required');
  }

  return await withClient(async (client) => {
    const result = await client.sql`
      INSERT INTO merchants (
        user_id, canonical_name, normalized_name, veces_visto
      ) VALUES (
        ${userId}, ${name}, ${normalizedName}, 1
      )
      ON CONFLICT (user_id, normalized_name) DO UPDATE
         SET veces_visto = merchants.veces_visto + 1,
             updated_at  = NOW()
      RETURNING id
    `;
    return result.rows[0].id as string;
  });
}
