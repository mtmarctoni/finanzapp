import type { AgentEntry } from '@/lib/agent/schema';
import { withPool, type Queryable } from '@/lib/db';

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

/** One entry as the driver gives it: `NUMERIC` comes back as a string. */
export interface StoredEntry {
  id: string;
  fecha: Date | string;
  tipo: string;
  accion: AgentEntry['accion'];
  que: string;
  plataforma_pago: string;
  cantidad: number | string;
  detalle1: string | null;
  detalle2: string | null;
  quien: string | null;
  tags: string[] | null;
  dato_valor: number | string | null;
  dato_unidad: string | null;
  /** Read it with `parseOrigen`. */
  origen: string | null;
}

/** One entry of this user, by its id or by the hash of its request. */
export async function readStoredEntry(
  by: { id: string } | { contentHash: string },
  userId: string,
  /** Run inside the caller's transaction (see `withCaptureLock`). */
  db?: Queryable,
): Promise<StoredEntry | null> {
  const [column, value] =
    'id' in by ? ['id', by.id] : ['content_hash', by.contentHash];
  const read = async (executor: Queryable) => {
    const result = await executor.query(
      `SELECT id, fecha, tipo, accion, que, plataforma_pago, cantidad,
              detalle1, detalle2, quien, tags, dato_valor, dato_unidad, origen
         FROM finance_entries
        WHERE user_id = $1 AND ${column} = $2
        LIMIT 1`,
      [userId, value],
    );
    const rows = result.rows as StoredEntry[];
    return rows[0] ?? null;
  };
  return db ? await read(db) : await withPool(read);
}
