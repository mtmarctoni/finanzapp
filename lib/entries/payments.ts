import { withPool, type Queryable } from '@/lib/db';
import { formatCurrency } from '@/lib/utils';
import type { PaymentCount } from '@/types/finance';

/**
 * Counted payments: for a recurring record with `cuenta_pagos` on, every
 * ledger entry of that record gets its payment number and the total paid so
 * far. Both are worked out from the entries on every read, never stored.
 */

/** Cents, as a JS number: NUMERIC arrives from the driver as a string. */
function toCents(value: number | string): number {
  return Math.round(Number(value) * 100) / 100;
}

/**
 * The payment count of each of `entryIds` that belongs to a counted
 * recurring record, keyed by entry id. Entries that do not count are absent.
 *
 * An entry belongs to a record when its `que` is the record's `name`, its
 * `accion` is the record's, both are the user's and the record counts
 * payments. Records sharing a name and accion are grouped first, so they do
 * not multiply rows; the total is the largest `plan_total` among them.
 *
 * Numbers and running sums cover all the user's entries of that record, not
 * only `entryIds`, so a page of the list shows the true payment number.
 */
export async function findPaymentCounts(
  entryIds: readonly string[],
  userId: string,
  db?: Queryable,
): Promise<Map<string, PaymentCount>> {
  const counts = new Map<string, PaymentCount>();
  if (entryIds.length === 0) return counts;

  const run = async (executor: Queryable) => {
    // The whole-payment rule below mirrors `shouldSplitTransaction` in
    // lib/utils.ts (the owner's half of a shared Joyntlanda payment): an
    // entry stored as half adds `cantidad * 2`. Change both together.
    const result = await executor.query(
      `WITH counted_records AS (
         SELECT name, accion, MAX(plan_total) AS total
           FROM recurring_records
          WHERE user_id = $1
            AND cuenta_pagos
          GROUP BY name, accion
       ),
       counted AS (
         SELECT e.id,
                ROW_NUMBER() OVER payments AS numero,
                SUM(
                  CASE
                    WHEN e.accion = 'Gasto'
                     AND (LOWER(e.plataforma_pago) = 'joyntlanda'
                          OR e.detalle1 ILIKE '%joyntlanda%')
                    THEN e.cantidad * 2
                    ELSE e.cantidad
                  END
                ) OVER payments AS pagado,
                r.total
           FROM finance_entries e
           JOIN counted_records r
             ON r.name = e.que
            AND r.accion = e.accion
          WHERE e.user_id = $1
            AND (e.que, e.accion) IN (
              SELECT que, accion
                FROM finance_entries
               WHERE user_id = $1
                 AND id = ANY($2::text[])
            )
         WINDOW payments AS (
           PARTITION BY e.que, e.accion
           ORDER BY e.fecha, e.created_at, e.id
           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
         )
       )
       SELECT id, numero, pagado, total
         FROM counted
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

  return db ? run(db) : withPool(run);
}

/** "Pago 12 · 424,80 € de 1.750,00 €", or "Pago 39 · 19.222,47 € pagados". */
export function paymentLabel(pago: PaymentCount): string {
  const paid = formatCurrency(pago.pagado);
  return pago.total === null
    ? `Pago ${pago.numero} · ${paid} pagados`
    : `Pago ${pago.numero} · ${paid} de ${formatCurrency(pago.total)}`;
}

/** What is left of the plan, never below 0; null when it has no total. */
export function paymentRemaining(pago: PaymentCount): number | null {
  if (pago.total === null) return null;
  return Math.max(0, toCents(pago.total - pago.pagado));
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
