import type { Queryable } from '@/lib/db';
import { toCents } from '@/lib/entries/payment-label';
import { storedOf, wholeOf } from '@/lib/recurring/amount';

/**
 * A payment of Recurrentes takes the amount of its newest entry, also when the
 * owner corrects that entry later in Registros. So a price that went up is typed
 * once. `save-month.ts` does the same when an entry gets its link.
 *
 * This file does not import `lib/entries/repo.ts`, which imports it.
 */

/** An entry as `changeEntry` has it, before and after a change. */
export interface ChangedEntry {
  id: string;
  accion: string;
  plataforma_pago: string;
  detalle1: string | null;
  cantidad: number;
}

/** Call it in the transaction of the change. */
export async function followEntry(
  before: ChangedEntry,
  after: ChangedEntry,
  userId: string,
  db: Queryable,
): Promise<void> {
  // Whole amounts: an entry that leaves the shared account holds twice as much
  // as before, and still costs the same. 0 € is an entry that waits.
  const whole = toCents(wholeOf(after.cantidad, after));
  if (whole <= 0 || whole === toCents(wholeOf(before.cantidad, before))) return;

  const result = await db.query(
    `SELECT r.id, r.accion, r.plataforma_pago, r.detalle1
       FROM recurring_due_dates d
       JOIN recurring_records r ON r.id = d.record_id AND r.user_id = $1
      WHERE d.entry_id = $2
        AND NOT EXISTS (SELECT 1 FROM recurring_due_dates later
                         WHERE later.record_id = d.record_id
                           AND later.entry_id IS NOT NULL
                           AND later.due_date > d.due_date)`,
    [userId, after.id],
  );
  const payment = (
    result.rows as {
      id: string;
      accion: string;
      plataforma_pago: string;
      detalle1: string | null;
    }[]
  ).at(0);
  if (!payment) return;
  await db.query(
    `UPDATE recurring_records SET amount = $1::numeric
      WHERE id = $2 AND user_id = $3`,
    [storedOf(whole, payment), payment.id, userId],
  );
}
