import { CONFIRMED_ENTRY_SQL, IMAGE_ORIGENES } from '@/lib/captures/origen';
import { withPool } from '@/lib/db';
import type { Pair, UsedPair } from '@/lib/filing/pairs';

/**
 * What the ledger knows about how the owner files things. Every query reads
 * confirmed entries only: a capture that still waits for the owner is the
 * app's own guess, not evidence.
 *
 * "Latest" is by `fecha`, then by `created_at`.
 */

const LATEST_FIRST = 'fecha DESC, created_at DESC';

/** How each Categoría and Qué was used in the 24 months before `now`. */
export async function listUsedPairs(
  userId: string,
  now: Date,
): Promise<UsedPair[]> {
  return await withPool(async (pool) => {
    const result = await pool.query(
      `SELECT tipo, que, de_imagen AS "deImagen", comercio,
              COUNT(*)::int AS veces, MIN(orden)::int AS orden
         FROM (
           SELECT tipo, que,
                  COALESCE(origen = ANY($3::text[]), false) AS de_imagen,
                  CASE WHEN origen = ANY($3::text[]) THEN detalle2 END AS comercio,
                  ROW_NUMBER() OVER (ORDER BY ${LATEST_FIRST}) AS orden
             FROM finance_entries
            WHERE user_id = $1
              AND accion IN ('Gasto', 'Ingreso')
              AND fecha >= $2::timestamptz - INTERVAL '24 months'
              AND ${CONFIRMED_ENTRY_SQL}
         ) AS entries
        GROUP BY tipo, que, de_imagen, comercio`,
      [userId, now.toISOString(), [...IMAGE_ORIGENES]],
    );
    return result.rows as UsedPair[];
  });
}

/** One spelling of Comercio in the ledger, without spaces around it. */
export interface UsedComercio {
  comercio: string;
  veces: number;
  /** Place of the latest use: 1 is the latest of all. */
  orden: number;
}

export async function listUsedComercios(
  userId: string,
): Promise<UsedComercio[]> {
  return await withPool(async (pool) => {
    const result = await pool.query(
      `SELECT comercio, COUNT(*)::int AS veces, MIN(orden)::int AS orden
         FROM (
           SELECT TRIM(detalle2) AS comercio,
                  ROW_NUMBER() OVER (ORDER BY ${LATEST_FIRST}) AS orden
             FROM finance_entries
            WHERE user_id = $1
              AND TRIM(detalle2) <> ''
              AND ${CONFIRMED_ENTRY_SQL}
         ) AS entries
        GROUP BY comercio`,
      [userId],
    );
    return result.rows as UsedComercio[];
  });
}

/**
 * Comercio of the entries saved from an image with this printed name, latest
 * first. The `merchants` table holds one row per printed name, and every
 * such entry links to it.
 */
export async function listComerciosByPrintedName(
  normalizedName: string,
  userId: string,
): Promise<string[]> {
  return await withPool(async (pool) => {
    const result = await pool.query(
      `SELECT TRIM(detalle2) AS comercio
         FROM finance_entries
        WHERE user_id = $1
          AND merchant_id = (
            SELECT id FROM merchants
             WHERE user_id = $1 AND normalized_name = $2
          )
          AND TRIM(detalle2) <> ''
          AND ${CONFIRMED_ENTRY_SQL}
        ORDER BY ${LATEST_FIRST}`,
      [userId, normalizedName],
    );
    return result.rows.map((row) => row.comercio as string);
  });
}

export interface FiledEntry {
  tipo: string;
  que: string;
  plataforma_pago: string;
}

/** How many of a shop's entries say how the owner files it. */
const HISTORY = 10;

/**
 * The shop's last entries, latest first, in any of the given spellings of
 * Comercio. With `accion`, only entries of that kind.
 */
export async function listLastEntriesAt(
  comercios: readonly string[],
  userId: string,
  accion?: string,
): Promise<FiledEntry[]> {
  return await withPool(async (pool) => {
    const result = await pool.query(
      `SELECT tipo, que, plataforma_pago
         FROM finance_entries
        WHERE user_id = $1
          AND TRIM(detalle2) = ANY($2::text[])
          AND ($3::text IS NULL OR accion = $3)
          AND ${CONFIRMED_ENTRY_SQL}
        ORDER BY ${LATEST_FIRST}
        LIMIT ${HISTORY}`,
      [userId, [...comercios], accion ?? null],
    );
    return result.rows as FiledEntry[];
  });
}

/** Every Categoría and Qué ever confirmed at this shop. */
export async function listPairsAt(
  comercios: readonly string[],
  userId: string,
): Promise<Pair[]> {
  return await withPool(async (pool) => {
    const result = await pool.query(
      `SELECT DISTINCT tipo, que
         FROM finance_entries
        WHERE user_id = $1
          AND TRIM(detalle2) = ANY($2::text[])
          AND ${CONFIRMED_ENTRY_SQL}`,
      [userId, [...comercios]],
    );
    return result.rows as Pair[];
  });
}

const OTHER_EXPENSES = 'Otros gastos';

/**
 * "Otros gastos" as the owner spells it: in their categories, else on their
 * entries, else as written here. Only read: a ticket photo that is never
 * saved must not leave a category behind.
 */
export async function otherExpensesCategory(userId: string): Promise<string> {
  return await withPool(async (pool) => {
    const category = await pool.query(
      `SELECT name
         FROM categories
        WHERE user_id = $1 AND LOWER(TRIM(name)) = LOWER($2)
        ORDER BY active DESC, created_at ASC
        LIMIT 1`,
      [userId, OTHER_EXPENSES],
    );
    if (category.rows[0]) return category.rows[0].name as string;

    const used = await pool.query(
      `SELECT tipo
         FROM finance_entries
        WHERE user_id = $1 AND LOWER(TRIM(tipo)) = LOWER($2)
          AND ${CONFIRMED_ENTRY_SQL}
        GROUP BY tipo
        ORDER BY COUNT(*) DESC, MAX(fecha) DESC
        LIMIT 1`,
      [userId, OTHER_EXPENSES],
    );
    return (used.rows[0]?.tipo as string | undefined) ?? OTHER_EXPENSES;
  });
}
