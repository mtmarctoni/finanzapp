import { withClient } from '@/lib/db';

/**
 * Distinct crypto symbols a user has interacted with — both source and
 * destination of exchanges count.
 */
export async function listUserSymbols(userId: string): Promise<string[]> {
  return await withClient(async (client) => {
    const result = await client.sql`
      SELECT DISTINCT crypto_symbol FROM crypto_transactions
       WHERE user_id = ${userId}
      UNION
      SELECT DISTINCT to_crypto_symbol FROM crypto_transactions
       WHERE user_id = ${userId} AND to_crypto_symbol IS NOT NULL
      ORDER BY 1
    `;
    return result.rows.map((row) => row.crypto_symbol as string);
  });
}
