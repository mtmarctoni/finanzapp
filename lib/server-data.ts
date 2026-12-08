import { type Session } from 'next-auth';

import { COUNTED_ENTRY_SQL } from '@/lib/captures/origen';
import { mergeCategoryOptions } from '@/lib/categories';
import { getPool } from '@/lib/db';
import { listUserTags } from '@/lib/entries/repo';

import type { Entry } from './definitions';

/**
 * Server-side function to get summary statistics
 * This is used by server components.
 *
 * SECURITY: this function previously interpolated `month` and
 * `session.user.id` directly into SQL strings, which was a classic
 * SQL-injection vector. All user-controlled values are now bound through
 * parameterized queries, and the `showAll` flag is reduced to a numeric
 * LIMIT bound as a parameter.
 */
export async function getSummaryStats(
  month?: string,
  session: Session | null = null,
  request?: Request,
) {
  if (!session?.user.id) {
    // Authentication is enforced at the API route layer, but we add a
    // defensive guard here so this server-side helper can never produce
    // cross-user totals if it's invoked without a session by mistake.
    throw new Error('Not authenticated');
  }

  const userId = session.user.id;
  const showAll = request
    ? new URL(request.url).searchParams.get('showAll') === 'true'
    : false;
  const breakdownLimit = showAll ? 1000 : 5;

  const pool = getPool();

  try {
    // Build a reusable parameterized WHERE clause. $1 = user_id, $2 = month
    // (nullable). When month is omitted, the date predicate is no-op.
    const whereSql = `
      WHERE user_id = $1
        AND ${COUNTED_ENTRY_SQL}
        AND ($2::text IS NULL
             OR date_trunc('month', fecha) =
                date_trunc('month', $2::date))
    `;
    const baseParams = [userId, month ?? null];

    const [
      incomeResult,
      expenseResult,
      investmentResult,
      trendsResult,
      expenseCategories,
      incomeCategories,
      investmentPerformance,
    ] = await Promise.all([
      pool.query(
        `SELECT COALESCE(SUM(cantidad), 0) AS total, COUNT(*) AS count
           FROM finance_entries
           ${whereSql}
            AND accion = 'Ingreso'`,
        baseParams,
      ),
      pool.query(
        `SELECT COALESCE(SUM(cantidad), 0) AS total, COUNT(*) AS count
           FROM finance_entries
           ${whereSql}
            AND accion = 'Gasto'`,
        baseParams,
      ),
      pool.query(
        `SELECT COALESCE(SUM(cantidad), 0) AS total, COUNT(*) AS count
           FROM finance_entries
           ${whereSql}
            AND accion = 'Inversión'`,
        baseParams,
      ),
      pool.query(
        `SELECT date_trunc('month', fecha) AS month,
                SUM(CASE WHEN accion = 'Ingreso' THEN cantidad ELSE 0 END) AS income,
                SUM(CASE WHEN accion = 'Gasto'   THEN cantidad ELSE 0 END) AS expenses,
                SUM(CASE WHEN accion = 'Inversión' THEN cantidad ELSE 0 END) AS investments
           FROM finance_entries
          WHERE fecha >= NOW() - INTERVAL '6 months'
            AND user_id = $1
            AND ${COUNTED_ENTRY_SQL}
          GROUP BY date_trunc('month', fecha)
          ORDER BY month DESC
          LIMIT 6`,
        [userId],
      ),
      pool.query(
        `SELECT que AS category, SUM(cantidad) AS total,
                MODE() WITHIN GROUP (ORDER BY tipo) AS tipo
           FROM finance_entries
           ${whereSql}
            AND accion = 'Gasto'
          GROUP BY que
          ORDER BY total DESC
          LIMIT $3`,
        [...baseParams, breakdownLimit],
      ),
      pool.query(
        `SELECT que AS category, SUM(cantidad) AS total,
                MODE() WITHIN GROUP (ORDER BY tipo) AS tipo
           FROM finance_entries
           ${whereSql}
            AND accion = 'Ingreso'
          GROUP BY que
          ORDER BY total DESC
          LIMIT $3`,
        [...baseParams, breakdownLimit],
      ),
      pool.query(
        `SELECT que AS investment, SUM(cantidad) AS total
           FROM finance_entries
           ${whereSql}
            AND accion = 'Inversión'
          GROUP BY que
          ORDER BY total DESC
          LIMIT 5`,
        baseParams,
      ),
    ]);

    const monthlyTrends = trendsResult.rows.map((row) => ({
      month: (row.month as Date).toISOString().split('T')[0],
      income: Number(row.income),
      expenses: Number(row.expenses),
      investments: Number(row.investments),
    }));

    const totalIncome = Number(incomeResult.rows[0].total);
    const totalExpenses = Number(expenseResult.rows[0].total);
    const savingsRate =
      totalIncome > 0 ? ((totalIncome - totalExpenses) / totalIncome) * 100 : 0;

    return {
      totalIncome,
      incomeCount: Number(incomeResult.rows[0].count),
      totalExpense: totalExpenses,
      expenseCount: Number(expenseResult.rows[0].count),
      totalInvestment: Number(investmentResult.rows[0].total),
      investmentCount: Number(investmentResult.rows[0].count),
      balance: totalIncome - totalExpenses,
      monthlyTrends,
      topCategories: expenseCategories.rows.map((row) => ({
        category: row.category as string,
        total: Number(row.total),
      })),
      investmentPerformance: investmentPerformance.rows.map((row) => ({
        investment: row.investment as string,
        total: Number(row.total),
      })),
      savingsRate,
      expenseBreakdown: {
        total: totalExpenses,
        categories: expenseCategories.rows.map((row) => ({
          category: row.category as string,
          // The item's most common category, so the UI can show its icon.
          tipo: (row.tipo as string | null) ?? null,
          total: Number(row.total),
        })),
        averageMonthly: totalExpenses / 12,
        hasMore: !showAll && expenseCategories.rows.length >= 5,
      },
      incomeBreakdown: {
        total: totalIncome,
        categories: incomeCategories.rows.map((row) => ({
          category: row.category as string,
          tipo: (row.tipo as string | null) ?? null,
          total: Number(row.total),
        })),
        averageMonthly: totalIncome / 12,
        hasMore: !showAll && incomeCategories.rows.length >= 5,
      },
    };
  } catch (error) {
    console.error('Database Error:', error);
    return {
      totalIncome: 0,
      incomeCount: 0,
      totalExpense: 0,
      expenseCount: 0,
      totalInvestment: 0,
      investmentCount: 0,
      balance: 0,
      monthlyTrends: [],
      topCategories: [],
      investmentPerformance: [],
      savingsRate: 0,
      expenseBreakdown: {
        total: 0,
        categories: [],
        averageMonthly: 0,
        hasMore: false,
      },
      incomeBreakdown: {
        total: 0,
        categories: [],
        averageMonthly: 0,
        hasMore: false,
      },
    };
  }
}

/**
 * Server-side function to get a single entry by ID.
 *
 * SECURITY: previously concatenated `session.user.id` into the query
 * string, which would have allowed SQL injection if the session id were
 * ever attacker-controlled. Both id and user id are now bound parameters.
 */
export async function getEntryById(
  id: string,
  session: Session | null = null,
): Promise<Entry | null> {
  const pool = getPool();

  try {
    const params: string[] = [id];
    let userScope = '';
    if (session?.user.id) {
      params.push(session.user.id);
      userScope = ' AND user_id = $2';
    }

    const result = await pool.query(
      `SELECT id, fecha, accion, tipo, que, plataforma_pago, cantidad,
              detalle1, detalle2, quien, tags, dato_valor, dato_unidad
         FROM finance_entries
        WHERE id = $1${userScope}
        LIMIT 1`,
      params,
    );

    if (result.rows.length === 0) {
      return null;
    }

    return result.rows[0] as Entry;
  } catch (error) {
    console.error('Database Error:', error);
    throw new Error('Failed to fetch entry.', { cause: error });
  }
}

/**
 * Return every active category for the user, as the canonical list backing the
 * "categoria" dropdown on both /records and /recurring.
 *
 * Ordered by how often the category is actually used across both tables so the
 * common ones sit at the top, then alphabetically. The usage counts are a LEFT
 * JOIN so a category that has never been used on a record still appears.
 *
 * Both COUNTs must be DISTINCT. The two joins are independent one-to-many
 * matches on the same key, so they fan out against each other: a category with
 * 3 entries and 2 recurring records yields 6 rows, and plain COUNT reports 6
 * for each side (12 total) instead of 3 and 2 (5 total). That inflation is not
 * uniform across categories -- it scales with usage in *both* tables -- so
 * without DISTINCT it reorders the list and puts lightly-used dual-table
 * categories above heavily-used single-table ones.
 */
export async function getCategories(session: Session | null = null) {
  if (!session?.user.id) {
    throw new Error('Not authenticated');
  }

  const pool = getPool();

  try {
    const result = await pool.query<{ name: string }>(
      `SELECT c.name
         FROM categories c
         LEFT JOIN finance_entries fe
           ON fe.tipo = c.name AND fe.user_id = c.user_id
         LEFT JOIN recurring_records rr
           ON rr.tipo = c.name AND rr.user_id = c.user_id
        WHERE c.user_id = $1 AND c.active = true
        GROUP BY c.name
        ORDER BY COUNT(DISTINCT fe.id) + COUNT(DISTINCT rr.id) DESC, c.name ASC`,
      [session.user.id],
    );

    return result.rows.map((row) => row.name);
  } catch (error) {
    // A missing `categories` table (migration not yet applied) must not take
    // down the whole options endpoint: getFormOptions shares one connection
    // pool and one try/catch with the other dropdown sources, so a throw here
    // would blank out que, plataforma_pago and quien as well. Degrading to an
    // empty list keeps the user-facing forms working against the pre-migration
    // state, and the Combobox still allows creating a category by hand.
    if (isMissingCategoriesTable(error)) {
      console.warn(
        'categories table not found; returning no categories. Apply db/migrations/20260926_create_categories.sql.',
      );
      return [];
    }

    console.error('Database Error:', error);
    throw new Error('Failed to fetch categories.', { cause: error });
  }
}

/**
 * Detect "the categories table does not exist yet".
 *
 * Postgres reports an undefined table as SQLSTATE 42P01. The driver used here is
 * @neondatabase/serverless (via @vercel/postgres, since `pg` is not installed),
 * and its parseErrorMessage assigns `code` straight from the SQLSTATE field, so
 * 42P01 arrives as `error.code`. The message text is checked as a secondary
 * signal so this keeps working if a driver surfaces the failure without a code.
 *
 * Only this case degrades. A permissions or connection failure still throws,
 * because silently returning nothing there would hide a real outage behind an
 * empty dropdown.
 */
function isMissingCategoriesTable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;

  const candidate = error as { code?: unknown; message?: unknown };

  if (candidate.code === '42P01') return true;

  return (
    typeof candidate.message === 'string' &&
    /relation "categories" does not exist|42P01/.test(candidate.message)
  );
}

/**
 * Insert a category if the user does not already have one with that name.
 *
 * Called on every write of `tipo` so that a category introduced through a record
 * (AI parsing, a CSV import, a typed-in combobox value) becomes selectable in the
 * dropdown instead of only existing on the row that introduced it.
 *
 * Best-effort by design: a failure here must not roll back the record the user
 * actually asked to save, so callers log and continue.
 *
 * The existing-name check is case-insensitive, matching how the Combobox
 * decides whether to offer "create", so "Alquiler" and "alquiler" cannot both
 * end up in the list. `UNIQUE (user_id, name)` is exact, so without this the
 * second variant would insert happily and surface as a duplicate row.
 */
export async function ensureCategory(
  userId: string,
  rawName: string,
): Promise<string> {
  const name = rawName.trim();
  if (!name) {
    throw new Error('Category name cannot be empty');
  }

  const pool = getPool();

  try {
    const existing = await pool.query<{ name: string }>(
      `SELECT name
         FROM categories
        WHERE user_id = $1 AND LOWER(name) = LOWER($2)
        LIMIT 1`,
      [userId, name],
    );

    if (existing.rows[0]) {
      return existing.rows[0].name;
    }

    const result = await pool.query<{ name: string }>(
      `INSERT INTO categories (user_id, name)
            VALUES ($1, $2)
       ON CONFLICT (user_id, name) DO UPDATE SET updated_at = CURRENT_TIMESTAMP
         RETURNING name`,
      [userId, name],
    );

    return result.rows[0].name;
  } catch (error) {
    console.error('Database Error:', error);
    throw new Error('Failed to save category.', { cause: error });
  }
}

/**
 * Server-side function to get distinct options for form dropdowns.
 * Returns options ordered by frequency of use for each field.
 *
 * `tipo` is sourced from the `categories` table rather than DISTINCT over
 * finance_entries, so /records and /recurring offer the same list and a
 * category used only by a recurring record is still selectable.
 *
 * `comercio` is the merchant column, `detalle2`. Values that are only a number
 * (an old habit of typing an amount there) are left out, since they are not a
 * merchant anyone would pick again.
 */
export async function getFormOptions(session: Session | null = null) {
  if (!session?.user.id) {
    throw new Error('Not authenticated');
  }

  const pool = getPool();

  try {
    const [
      tipoOptions,
      queResult,
      plataformaResult,
      quienResult,
      comercioResult,
      tagOptions,
      unidadResult,
    ] = await Promise.all([
      getCategories(session),
      pool.query(
        `SELECT que AS value, COUNT(*) AS count
             FROM finance_entries
            WHERE user_id = $1 AND que IS NOT NULL AND que != ''
            GROUP BY que
            ORDER BY count DESC, que ASC`,
        [session.user.id],
      ),
      pool.query(
        `SELECT plataforma_pago AS value, COUNT(*) AS count
             FROM finance_entries
            WHERE user_id = $1
              AND plataforma_pago IS NOT NULL
              AND plataforma_pago != ''
            GROUP BY plataforma_pago
            ORDER BY count DESC, plataforma_pago ASC`,
        [session.user.id],
      ),
      pool.query(
        `SELECT quien AS value, COUNT(*) AS count
             FROM finance_entries
            WHERE user_id = $1 AND quien IS NOT NULL AND quien != ''
            GROUP BY quien
            ORDER BY count DESC, quien ASC`,
        [session.user.id],
      ),
      pool.query(
        `SELECT TRIM(detalle2) AS value, COUNT(*) AS count
             FROM finance_entries
            WHERE user_id = $1
              AND detalle2 IS NOT NULL
              AND TRIM(detalle2) != ''
              AND TRIM(detalle2) !~ '^-?[0-9]+([.,][0-9]+)?$'
            GROUP BY TRIM(detalle2)
            ORDER BY count DESC, value ASC`,
        [session.user.id],
      ),
      listUserTags(session.user.id, pool),
      pool.query(
        `SELECT dato_unidad AS value, COUNT(*) AS count
             FROM finance_entries
            WHERE user_id = $1
              AND dato_unidad IS NOT NULL
              AND dato_unidad != ''
            GROUP BY dato_unidad
            ORDER BY count DESC, dato_unidad ASC`,
        [session.user.id],
      ),
    ]);

    return {
      tipo: mergeCategoryOptions(tipoOptions),
      que: queResult.rows.map((row) => row.value as string),
      plataforma_pago: plataformaResult.rows.map((row) => row.value as string),
      quien: quienResult.rows.map((row) => row.value as string),
      comercio: comercioResult.rows.map((row) => row.value as string),
      tags: tagOptions,
      dato_unidad: unidadResult.rows.map((row) => row.value as string),
    };
  } catch (error) {
    console.error('Database Error:', error);
    throw new Error('Failed to fetch form options.', { cause: error });
  }
}

export type EntryHints = {
  /** Category -> the action it is usually filed under. */
  tipoAccion: Record<string, string>;
  /** Lower-cased `que` -> how it was filed the last time it was saved. */
  byQue: Record<
    string,
    { tipo: string; plataforma_pago: string; dato_unidad: string | null }
  >;
};

/**
 * What the quick-add sheet needs to fill itself in from history: typing
 * "Mercadona" should pick the category and card used last time, and switching
 * to "Ingreso" should put income categories first.
 *
 * Kept apart from getFormOptions so the dropdown sources keep their own shape
 * and their one-query-per-field guarantee.
 */
export async function getEntryHints(session: Session): Promise<EntryHints> {
  const pool = getPool();

  const [tipoResult, queResult] = await Promise.all([
    pool.query(
      `SELECT tipo, MODE() WITHIN GROUP (ORDER BY accion) AS accion
         FROM finance_entries
        WHERE user_id = $1 AND tipo IS NOT NULL AND tipo != ''
        GROUP BY tipo`,
      [session.user.id],
    ),
    pool.query(
      `SELECT DISTINCT ON (LOWER(que)) LOWER(que) AS que, tipo, plataforma_pago,
              dato_unidad
         FROM finance_entries
        WHERE user_id = $1
          AND que IS NOT NULL AND que != ''
          AND tipo IS NOT NULL AND tipo != ''
          AND plataforma_pago IS NOT NULL AND plataforma_pago != ''
        ORDER BY LOWER(que), fecha DESC
        LIMIT 1000`,
      [session.user.id],
    ),
  ]);

  return {
    tipoAccion: Object.fromEntries(
      tipoResult.rows.map((row) => [row.tipo as string, row.accion as string]),
    ),
    byQue: Object.fromEntries(
      queResult.rows.map((row) => [
        row.que as string,
        {
          tipo: row.tipo as string,
          plataforma_pago: row.plataforma_pago as string,
          dato_unidad: (row.dato_unidad as string | null) ?? null,
        },
      ]),
    ),
  };
}
