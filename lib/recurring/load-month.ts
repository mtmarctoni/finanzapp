import { withPool, type Queryable } from '@/lib/db';
import { countedEntries, type CountedEntry } from '@/lib/entries/payments';
import { addDays } from '@/lib/receipts/madrid-date';
import { DAYS_AFTER } from '@/lib/recurring/match';
import { buildMonth, lastDayFor, type MonthEntry } from '@/lib/recurring/month';
import { toRecord } from '@/lib/recurring/record';
import { listPayments, type Payment } from '@/lib/recurring/repo';
import { shiftMonth } from '@/lib/recurring/sums';
import { foldSql } from '@/lib/search-text';
import type { Month } from '@/types/recurring';

/** Ten days before December 2026: that month also keeps its entries (match.ts). */
const FIRST_ENTRY_DAY = '2026-11-21';

/**
 * The entries that a month needs: those with a line in it or in the month
 * before, and those without a line that have the name of a payment. An entry
 * that waits in Capturas counts like all others.
 */
async function readEntries(
  userId: string,
  mes: string,
  names: readonly string[],
  db: Queryable,
): Promise<MonthEntry[]> {
  const result = await db.query(
    // Postgres folds both names: its list of letters is shorter than the one of
    // the app, and matchEntries compares once more.
    `SELECT e.id, (e.fecha AT TIME ZONE 'UTC')::date::text AS dia, e.que,
            e.accion, e.tipo, e.plataforma_pago, e.detalle1, e.detalle2,
            e.cantidad
       FROM finance_entries e
       LEFT JOIN recurring_due_dates d ON d.entry_id = e.id
      WHERE e.user_id = $1
        AND (d.due_date BETWEEN $2::date AND $3::date
             OR (d.entry_id IS NULL
                 AND e.fecha >= $4::timestamptz AND e.fecha < $5::timestamptz
                 AND ${foldSql('btrim(e.que)')} IN (
                       SELECT ${foldSql('btrim(name)')}
                         FROM unnest($6::text[]) AS name)))
      ORDER BY e.id`,
    [
      userId,
      `${shiftMonth(mes, -1)}-01`,
      addDays(`${shiftMonth(mes, 1)}-01`, -1),
      `${FIRST_ENTRY_DAY}T00:00:00.000Z`,
      `${addDays(lastDayFor(mes), DAYS_AFTER + 1)}T00:00:00.000Z`,
      names,
    ],
  );
  return (
    result.rows as (Omit<MonthEntry, 'cantidad'> & { cantidad: string })[]
  ).map((row) => ({ ...row, cantidad: Number(row.cantidad) }));
}

/** One month of a user, and what a save needs besides it. Inside `db` when given. */
export async function readMonth(
  userId: string,
  mes: string,
  today: string,
  db?: Queryable,
): Promise<{
  month: Month;
  payments: Payment[];
  counted: Map<string, CountedEntry[]>;
}> {
  const run = async (executor: Queryable) => {
    const payments = await listPayments(userId, executor);
    const counted = await countedEntries(userId, executor);
    const entries = await readEntries(
      userId,
      mes,
      payments.map((payment) => payment.name),
      executor,
    );
    const month = {
      ...buildMonth({ mes, today, payments, entries, counted }),
      payments: payments.map((payment) =>
        toRecord(payment, counted.get(payment.id) ?? [], today),
      ),
    };
    return { month, payments, counted };
  };
  return db ? await run(db) : await withPool(run);
}
