import {
  ORIGEN_AGENTE,
  ORIGEN_CAPTURA,
  PENDING_ORIGEN_PATTERN,
} from '@/lib/captures/origen';
import { withClient, withPool, type Queryable } from '@/lib/db';

/**
 * Reads for the screenshot capture flow. Writes go through
 * `lib/entries/repo.ts` like every other entry.
 */

export interface CaptureEntry {
  id: string;
  fecha: string;
  tipo: string;
  accion: string;
  que: string;
  plataforma_pago: string;
  cantidad: number;
  detalle1: string | null;
  detalle2: string | null;
  quien: string | null;
  /** Read it with `parseOrigen`. */
  origen: string;
  confianza: number | null;
  created_at: string;
  /** The name of the key that saved it. An older entry has none. */
  creado_por: string | null;
}

/**
 * The owner's `plataforma_pago` values, most used first, so a bank read off
 * a screenshot can be matched to the label they already use.
 */
export async function listPaymentPlatforms(userId: string): Promise<string[]> {
  return await withPool(async (pool) => {
    const result = await pool.query(
      `SELECT plataforma_pago AS value
         FROM finance_entries
        WHERE user_id = $1
          AND plataforma_pago IS NOT NULL
          AND plataforma_pago != ''
        GROUP BY plataforma_pago
        ORDER BY COUNT(*) DESC, plataforma_pago ASC`,
      [userId],
    );
    return result.rows.map((row) => row.value as string);
  });
}

/**
 * Every capture and every entry from an agent still waiting for review, then
 * the most recent ones that do not wait. The `(user_id, origen, fecha DESC)`
 * index finds the rows of the second list. The pattern of the first one
 * starts with `%`, so there the index only narrows it to the user and
 * `origen` is filtered row by row, which is fine at one person's volume.
 */
export async function listCaptures(
  userId: string,
  recentLimit = 30,
): Promise<{ pending: CaptureEntry[]; recent: CaptureEntry[] }> {
  return await withPool(async (pool) => {
    const columns = `id, fecha, tipo, accion, que, plataforma_pago, cantidad,
      detalle1, detalle2, quien, origen, confianza, created_at,
      (SELECT c.actor_name
         FROM entry_changes c
        WHERE c.user_id = finance_entries.user_id
          AND c.entry_id = finance_entries.id
          AND c.action = 'created'
        LIMIT 1) AS creado_por`;
    const [pending, recent] = await Promise.all([
      pool.query(
        `SELECT ${columns}
           FROM finance_entries
          WHERE user_id = $1 AND origen LIKE $2
          ORDER BY fecha DESC, created_at DESC`,
        [userId, PENDING_ORIGEN_PATTERN],
      ),
      pool.query(
        `SELECT ${columns}
           FROM finance_entries
          WHERE user_id = $1 AND origen = ANY($2::text[])
          ORDER BY fecha DESC, created_at DESC
          LIMIT $3`,
        [userId, [ORIGEN_CAPTURA, ORIGEN_AGENTE], recentLimit],
      ),
    ]);
    return {
      pending: pending.rows as CaptureEntry[],
      recent: recent.rows as CaptureEntry[],
    };
  });
}

export async function countPendingCaptures(userId: string): Promise<number> {
  return await withPool(async (pool) => {
    const result = await pool.query(
      `SELECT COUNT(*)::int AS count
         FROM finance_entries
        WHERE user_id = $1 AND origen LIKE $2`,
      [userId, PENDING_ORIGEN_PATTERN],
    );
    return (result.rows[0]?.count as number | undefined) ?? 0;
  });
}

/**
 * Run `fn` in a transaction that holds this user's capture lock, so two
 * captures of the same payment arriving together (two different screenshots,
 * so different hashes) cannot both pass the similar-entry check before
 * either is inserted. The second waits, then sees the first.
 *
 * `pg_advisory_xact_lock` is released by COMMIT or ROLLBACK, so a crash
 * cannot leave it held. It needs one connection for the whole transaction,
 * hence `withClient` (a WebSocket session on Neon), not the pool.
 */
export async function withCaptureLock<T>(
  userId: string,
  fn: (db: Queryable) => Promise<T>,
): Promise<T> {
  return await withClient(async (client) => {
    await client.query('BEGIN');
    try {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `capture:${userId}`,
      ]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  });
}
