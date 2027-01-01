import { withPool, type Queryable } from '@/lib/db';
import { toCents } from '@/lib/entries/payment-label';
import type { Rhythm } from '@/lib/recurring/rhythm';
import { rhythmWords } from '@/lib/recurring/words';
import type { PaymentCount } from '@/types/finance';

export { paymentLabel, paymentRemaining } from '@/lib/entries/payment-label';

/**
 * Counted payments: for a payment of Recurrentes with `cuenta_pagos` on, every
 * ledger entry of that payment gets its number and the total paid so far. Both
 * are worked out from the entries on every read, never stored.
 *
 * An entry with a link belongs to the payment of its link, whatever the two are
 * called. An entry without one belongs to the payment whose `name` is its `que`
 * and whose `accion` is its own, unless the owner refused it there.
 */

// The whole-payment rule below mirrors `shouldSplitTransaction` in
// lib/utils.ts (the owner's half of a shared Joyntlanda payment): an
// entry stored as half adds `cantidad * 2`. Change both together.
//
// $1 is the user. A line has no user of its own: `r.user_id` and `e.user_id`
// both hold it to this one.
const COUNTED = `
  SELECT DISTINCT ON (e.id)
         e.id, e.fecha, e.created_at, r.id AS record_id, r.plan_total AS total,
         CASE WHEN e.accion = 'Gasto'
               AND (LOWER(e.plataforma_pago) = 'joyntlanda' OR e.detalle1 ILIKE '%joyntlanda%')
              THEN e.cantidad * 2 ELSE e.cantidad END AS entera
    FROM finance_entries e
    LEFT JOIN recurring_due_dates d ON d.entry_id = e.id
    JOIN recurring_records r
      ON r.user_id = $1 AND r.cuenta_pagos
     -- With a link an entry counts only for its payment, else by its name.
     AND CASE WHEN d.entry_id IS NULL
              THEN r.name = e.que AND r.accion = e.accion AND e.id <> ALL (r.refused_entries)
              ELSE r.id = d.record_id END
   WHERE e.user_id = $1
   -- Old payments can share a name. The one with the larger total gets the entry.
   ORDER BY e.id, r.plan_total DESC NULLS LAST, r.created_at, r.id`;

/** A counted entry of a payment. */
export interface CountedEntry {
  id: string;
  dia: string;
  /** The whole payment. */
  whole: number;
}

/** For each payment that counts, its entries, the oldest first. */
export async function countedEntries(
  userId: string,
  db?: Queryable,
): Promise<Map<string, CountedEntry[]>> {
  const run = async (executor: Queryable) => {
    const result = await executor.query(
      `SELECT id, record_id, entera,
              (fecha AT TIME ZONE 'UTC')::date::text AS dia
         FROM (${COUNTED}) AS counted
        ORDER BY fecha, created_at, id`,
      [userId],
    );
    const byPayment = new Map<string, CountedEntry[]>();
    for (const row of result.rows as {
      id: string;
      record_id: string;
      entera: number | string;
      dia: string;
    }[]) {
      const entries = byPayment.get(row.record_id) ?? [];
      entries.push({ id: row.id, dia: row.dia, whole: toCents(row.entera) });
      byPayment.set(row.record_id, entries);
    }
    return byPayment;
  };
  return db ? await run(db) : await withPool(run);
}

/**
 * The payment count of each of `entryIds` that belongs to a counted payment,
 * keyed by entry id. Entries that do not count are absent.
 *
 * Numbers and running sums cover all the user's entries of that payment, not
 * only `entryIds`, so a page of the list shows the true payment number.
 */
async function findPaymentCounts(
  entryIds: readonly string[],
  userId: string,
  db?: Queryable,
): Promise<Map<string, PaymentCount>> {
  const counts = new Map<string, PaymentCount>();
  if (entryIds.length === 0) return counts;

  const run = async (executor: Queryable) => {
    const result = await executor.query(
      `WITH counted AS (${COUNTED}
       ), numbered AS (
         SELECT id, total,
                ROW_NUMBER() OVER payments AS numero,
                SUM(entera) OVER payments AS pagado
           FROM counted
         WINDOW payments AS (
           PARTITION BY record_id
           ORDER BY fecha, created_at, id
           ROWS UNBOUNDED PRECEDING
         )
       )
       SELECT id, numero, pagado, total
         FROM numbered
        WHERE id = ANY($2::text[])`,
      [userId, [...entryIds]],
    );

    for (const row of result.rows as {
      id: string;
      numero: number | string;
      pagado: number | string;
      total: number | string | null;
    }[]) {
      counts.set(row.id, {
        numero: Number(row.numero),
        pagado: toCents(row.pagado),
        total: row.total === null ? null : toCents(row.total),
      });
    }
    return counts;
  };

  return db ? await run(db) : await withPool(run);
}

/**
 * `entries` with `pago` set on each: its count, or null when it does not
 * count. Counting is an extra the list must not fail on: if the query fails,
 * the error is logged and every entry gets `pago: null`.
 */
export async function withPaymentCounts<T extends { id: string }>(
  entries: readonly T[],
  userId: string,
  db?: Queryable,
): Promise<(T & { pago: PaymentCount | null })[]> {
  let counts = new Map<string, PaymentCount>();
  if (entries.length > 0) {
    try {
      counts = await findPaymentCounts(
        entries.map((entry) => entry.id),
        userId,
        db,
      );
    } catch (error) {
      console.error('Failed to count payments:', error);
    }
  }
  return entries.map((entry) => ({
    ...entry,
    pago: counts.get(entry.id) ?? null,
  }));
}

/** The payment that each of `entryIds` is linked to, keyed by entry id. */
async function findRecurring(
  entryIds: readonly string[],
  userId: string,
  db?: Queryable,
): Promise<Map<string, { id: string; texto: string }>> {
  const run = async (executor: Queryable) => {
    // A line has no user of its own: the payment and the entry both say whose
    // it is.
    const result = await executor.query(
      `SELECT d.entry_id, r.id, r.every_n, r.unit,
              r.first_dates::text[] AS first_dates
         FROM recurring_due_dates d
         JOIN recurring_records r ON r.id = d.record_id
         JOIN finance_entries e ON e.id = d.entry_id
        WHERE r.user_id = $1 AND e.user_id = $1
          AND d.entry_id = ANY($2::text[])`,
      [userId, [...entryIds]],
    );
    return new Map(
      (result.rows as (Rhythm & { entry_id: string; id: string })[]).map(
        (row) => [row.entry_id, { id: row.id, texto: rhythmWords(row) }],
      ),
    );
  };
  return db ? await run(db) : await withPool(run);
}

/** `entries` with `recurrente` on each. When the query fails it is null on all, as with the count. */
export async function withRecurring<T extends { id: string }>(
  entries: readonly T[],
  userId: string,
  db?: Queryable,
): Promise<(T & { recurrente: { id: string; texto: string } | null })[]> {
  let payments = new Map<string, { id: string; texto: string }>();
  if (entries.length > 0) {
    try {
      payments = await findRecurring(
        entries.map((entry) => entry.id),
        userId,
        db,
      );
    } catch (error) {
      console.error('Failed to read the payments of entries:', error);
    }
  }
  return entries.map((entry) => ({
    ...entry,
    recurrente: payments.get(entry.id) ?? null,
  }));
}
