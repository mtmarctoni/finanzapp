import { withPool } from '@/lib/db';

/** The queries that only the address for agents needs. */

/** The Categorías the owner can pick in the forms, by name. */
export async function listActiveCategories(userId: string): Promise<string[]> {
  return await withPool(async (pool) => {
    const result = await pool.query(
      `SELECT name
         FROM categories
        WHERE user_id = $1 AND active = true
        ORDER BY name ASC`,
      [userId],
    );
    return result.rows.map((row) => row.name as string);
  });
}

/** Everyone who paid something (`quien`), most used first. */
export async function listPeople(userId: string): Promise<string[]> {
  return await withPool(async (pool) => {
    const result = await pool.query(
      `SELECT quien
         FROM finance_entries
        WHERE user_id = $1 AND TRIM(quien) <> ''
        GROUP BY quien
        ORDER BY COUNT(*) DESC, quien ASC`,
      [userId],
    );
    return result.rows.map((row) => row.quien as string);
  });
}
