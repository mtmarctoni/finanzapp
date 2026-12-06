import { withPool, type Queryable } from '@/lib/db';
import { normalizeMerchantName } from '@/lib/merchants/normalize';
import { shouldSplitTransaction } from '@/lib/utils';

/**
 * Duplicate detection for receipt uploads.
 *
 * Two passes, because the evidence arrives at two different times:
 *
 * 1. `findEntryByContentHash` — before the model call. Identical bytes give
 *    an identical read, so a re-upload can be answered from the database
 *    without spending a model call.
 * 2. `findSimilarReceiptEntry` — after the parse. A re-photographed receipt
 *    is a *different* image with the *same* facts, and only the facts exist
 *    once the model has read them.
 */

export interface ReceiptCandidate {
  /** Local calendar date, YYYY-MM-DD. */
  fecha: string;
  hora: number;
  minuto: number;
  comercio: string;
  /**
   * The whole payment, before any shared-account split: what the screen or
   * the receipt shows, not the half that may be stored.
   */
  cantidad: number;
  plataforma_pago: string;
}

export interface ExistingEntrySummary {
  id: string;
  /** Calendar day, `YYYY-MM-DD`, formatted by SQL — see SUMMARY_COLUMNS. */
  fecha: string;
  tipo: string;
  accion: string;
  que: string;
  plataforma_pago: string;
  cantidad: number;
  detalle1: string | null;
  detalle2: string | null;
  quien: string | null;
}

/**
 * `fecha` is a `timestamptz`, and `pg` — which `@vercel/postgres` wraps —
 * hands a `timestamptz` back as a JavaScript `Date`. Selecting it as-is and
 * casting the row would put a `Date` where this module promises a string, and
 * the first `.split('-')` would throw. So the day is formatted in SQL, where
 * the driver cannot change its mind about the type.
 *
 * `AT TIME ZONE 'UTC'` pins the zone instead of inheriting the server's, and
 * it is the same convention the app already filters with:
 * `lib/entries/repo.ts:137` compares a bare `YYYY-MM-DD` against
 * `($1 || 'T00:00:00.000')::timestamptz`, i.e. it already treats a local
 * calendar day as a UTC day. Being consistent with that is what keeps the
 * dedupe window aligned with the rows `getEntriesByDateRange` would return.
 */
const SUMMARY_COLUMNS = `
  id, to_char(fecha AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS fecha,
  tipo, accion, que, plataforma_pago, cantidad,
  detalle1, detalle2, quien
`;

/** A cent either way is a rounding artefact, not a different purchase. */
const AMOUNT_EPSILON = 0.01;
const MAX_DAY_DIFFERENCE = 1;
const MIN_MERCHANT_SIMILARITY = 0.5;
/** The SQL pre-filter's amount band: the tolerance plus a margin for floats. */
const SQL_AMOUNT_BAND = AMOUNT_EPSILON + 0.001;

/**
 * Jaccard-style overlap over normalized merchant-name tokens.
 * `MERCADONA S.A. 1234` normalizes to `mercadona`; `Mercadona` to
 * `mercadona`, so the two score 1. `Lidl` against either scores 0.
 */
function tokenSimilarity(left: string, right: string): number {
  const leftTokens = new Set(left.split(' ').filter(Boolean));
  const rightTokens = new Set(right.split(' ').filter(Boolean));
  if (leftTokens.size === 0 || rightTokens.size === 0) return 0;

  let shared = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) shared += 1;
  }
  return shared / Math.max(leftTokens.size, rightTokens.size);
}

/** Days since the epoch for a YYYY-MM-DD string, in UTC. NaN when unparseable. */
function dayNumber(fecha: string): number {
  const [year, month, day] = fecha.split('-');
  if (!year || !month || !day) return Number.NaN;
  const parsed = Date.UTC(Number(year), Number(month) - 1, Number(day));
  return Number.isNaN(parsed) ? Number.NaN : parsed / 86_400_000;
}

/**
 * The whole payment an entry stands for. An entry on the shared account holds
 * only the owner's half (the form's rule), so it stands for twice that; the
 * driver hands `NUMERIC` back as a string.
 */
function paymentAmount(
  entry: Pick<
    ExistingEntrySummary,
    'cantidad' | 'plataforma_pago' | 'detalle1' | 'accion'
  >,
): number {
  const stored = Number(entry.cantidad);
  return shouldSplitTransaction(
    entry.plataforma_pago,
    entry.detalle1,
    entry.accion,
  )
    ? stored * 2
    : stored;
}

/**
 * Same payment: whole amounts within a cent, days at most one apart, and
 * similar merchant names. Whole amounts on both sides, so a capture stored as
 * a half on the shared account and one stored in full elsewhere still match.
 */
export function looksLikeSameReceipt(
  candidate: ReceiptCandidate,
  entry: Pick<
    ExistingEntrySummary,
    'fecha' | 'cantidad' | 'que' | 'plataforma_pago' | 'detalle1' | 'accion'
  >,
): boolean {
  if (Math.abs(candidate.cantidad - paymentAmount(entry)) > AMOUNT_EPSILON) {
    return false;
  }

  const candidateDay = dayNumber(candidate.fecha);
  const entryDay = dayNumber(entry.fecha);
  // NaN on either side makes the comparison false, which is the safe
  // answer: a candidate we cannot place in time is not a confirmed match.
  if (
    Number.isNaN(candidateDay) ||
    Number.isNaN(entryDay) ||
    Math.abs(candidateDay - entryDay) > MAX_DAY_DIFFERENCE
  ) {
    return false;
  }

  const similarity = tokenSimilarity(
    normalizeMerchantName(candidate.comercio),
    normalizeMerchantName(entry.que),
  );
  return similarity >= MIN_MERCHANT_SIMILARITY;
}

export async function findEntryByContentHash(
  contentHash: string,
  userId: string,
): Promise<ExistingEntrySummary | null> {
  return await withPool(async (pool) => {
    const result = await pool.query(
      `SELECT ${SUMMARY_COLUMNS}
         FROM finance_entries
        WHERE user_id = $1
          AND content_hash = $2
        LIMIT 1`,
      [userId, contentHash],
    );
    const rows = result.rows as ExistingEntrySummary[];
    return rows[0] ?? null;
  });
}

/**
 * `accion` defaults to `Gasto`: a receipt is an expense. A bank screenshot can
 * also be a refund, and a refund must be compared with other incoming money,
 * never with the purchase it reverses.
 */
export async function findSimilarReceiptEntry(
  candidate: ReceiptCandidate,
  userId: string,
  accion: 'Gasto' | 'Ingreso' = 'Gasto',
  /** Run inside the caller's transaction (see `withCaptureLock`). */
  db?: Queryable,
): Promise<{ entry: ExistingEntrySummary; score: number } | null> {
  // Noon UTC centres the window on the candidate's local calendar date, so
  // the two-day span is symmetric around it regardless of the server's offset.
  const anchor = `${candidate.fecha}T12:00:00.000Z`;

  // Every condition a match needs that SQL can check is checked here, and
  // there is no row limit: a limit applied before the amount test let other
  // entries in the window push the real match out of the result. The order
  // names the table column, because a bare `fecha` would sort by the
  // formatted day selected above.
  // The amount band is a little wider than the match tolerance so float
  // rounding never drops a row, and also takes stored halves (an entry on the
  // shared account); `looksLikeSameReceipt` decides exactly.
  const select = async (executor: Queryable) => {
    const result = await executor.query(
      `SELECT ${SUMMARY_COLUMNS}
         FROM finance_entries
        WHERE user_id = $1
          AND accion = $3
          AND fecha >= $2::timestamptz - INTERVAL '1 day'
          AND fecha <= $2::timestamptz + INTERVAL '1 day'
          AND (ABS(cantidad - $4::numeric) <= $5::numeric
               OR ABS(cantidad * 2 - $4::numeric) <= $5::numeric)
        ORDER BY finance_entries.fecha DESC`,
      [userId, anchor, accion, candidate.cantidad, SQL_AMOUNT_BAND],
    );
    return result.rows as ExistingEntrySummary[];
  };
  const rows = db ? await select(db) : await withPool(select);

  let best: { entry: ExistingEntrySummary; score: number } | null = null;

  for (const row of rows) {
    if (!looksLikeSameReceipt(candidate, row)) continue;
    const score = tokenSimilarity(
      normalizeMerchantName(candidate.comercio),
      normalizeMerchantName(row.que),
    );
    if (best === null || score > best.score) {
      best = { entry: row, score };
    }
  }

  return best;
}
