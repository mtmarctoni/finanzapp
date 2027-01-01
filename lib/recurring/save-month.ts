import { withCaptureLock } from '@/lib/captures/repo';
import type { Queryable } from '@/lib/db';
import {
  deleteEntriesByIds,
  insertEntryRows,
  type EntryRow,
} from '@/lib/entries/repo';
import { storedInstant } from '@/lib/receipts/madrid-date';
import { sameStored, storedOf } from '@/lib/recurring/amount';
import { readMonth } from '@/lib/recurring/load-month';
import { proposedStored } from '@/lib/recurring/match';
import { listPayments, type Payment } from '@/lib/recurring/repo';
import { dueDates, FIRST_DAY } from '@/lib/recurring/rhythm';
import { rowKey } from '@/lib/recurring/sums';
import type {
  Month,
  MonthRow,
  RowRequest,
  SavedMonth,
  SaveRequest,
  UndoRequest,
} from '@/types/recurring';

/**
 * "Guardar", "Deshacer" and the actions of a row in Recurrentes. All of them
 * hold the lock that screenshots and agents use, so none of these can save the
 * same payment in between.
 */

/** A due date that this save links to an entry. */
interface Link {
  payment: Payment;
  due_date: string;
  entry_id: string;
  found: boolean;
  /** The whole payment. */
  importe: number;
  /** True when it costs what the app proposed. */
  asProposed: boolean;
}

/** The ticked rows, or null when the month is not what the owner saw. */
function seenRows(request: SaveRequest, month: Month): MonthRow[] | null {
  const open = new Map(
    month.rows
      .filter((row) => row.state === 'open')
      .map((row) => [rowKey(row), row]),
  );
  const rows: MonthRow[] = [];
  for (const asked of request.rows) {
    const row = open.get(rowKey(asked));
    if (row?.importe !== asked.seen) return null;
    // Each row once: a second one of the same key is not open any more.
    open.delete(rowKey(asked));
    rows.push(row);
  }

  const there = month.rows
    .filter((row) => row.state === 'found')
    .map((row) => `${rowKey(row)} ${row.entry?.id ?? ''}`);
  const asked = request.found.map((row) => `${rowKey(row)} ${row.entry_id}`);
  return there.toSorted().join('\n') === asked.toSorted().join('\n')
    ? rows
    : null;
}

/** The entry of a due date: as the payment says, on the day on which it was due. */
function entryRow(
  payment: Payment,
  due_date: string,
  importe: number,
): EntryRow {
  return {
    fecha: storedInstant(due_date, null),
    tipo: payment.tipo,
    accion: payment.accion,
    que: payment.name,
    // "any" is how a payment says that it has none.
    plataforma_pago:
      payment.plataforma_pago === 'any' ? '' : payment.plataforma_pago,
    cantidad: storedOf(importe, payment),
    detalle1: payment.detalle1 === '' ? null : payment.detalle1,
    detalle2: payment.detalle2 === '' ? null : payment.detalle2,
    quien: payment.quien === '' ? 'Yo' : payment.quien,
    tags: payment.tags,
    dato_valor: null,
    dato_unidad: null,
  };
}

/** Stores the lines, through the payments and the entries of this user. */
async function insertLines(
  links: readonly Link[],
  userId: string,
  db: Queryable,
): Promise<void> {
  const result = await db.query(
    `INSERT INTO recurring_due_dates (record_id, due_date, entry_id, found)
     SELECT r.id, l.due_date, e.id, l.found
       FROM unnest($2::uuid[], $3::date[], $4::text[], $5::boolean[])
              AS l (record_id, due_date, entry_id, found)
       JOIN recurring_records r ON r.id = l.record_id AND r.user_id = $1
       JOIN finance_entries e ON e.id = l.entry_id AND e.user_id = $1`,
    [
      userId,
      links.map((link) => link.payment.id),
      links.map((link) => link.due_date),
      links.map((link) => link.entry_id),
      links.map((link) => link.found),
    ],
  );
  // Without its line an entry would be saved once more the next time.
  if (result.rowCount !== links.length) {
    throw new Error('Not every entry of Recurrentes got its line');
  }
}

/**
 * A payment takes the amount of its newest entry, the one with the latest due
 * date, when this save linked it. So an older month changes nothing. Neither
 * does an entry of 0 €: it waits for its euros.
 */
async function takeNewAmounts(
  links: readonly Link[],
  userId: string,
  db: Queryable,
): Promise<SavedMonth['new_amounts']> {
  const changed: SavedMonth['new_amounts'] = [];
  for (const payment of new Set(links.map((link) => link.payment))) {
    const newest = links
      .filter((link) => link.payment === payment)
      .toSorted((a, b) => (a.due_date < b.due_date ? 1 : -1))[0];
    const later = payment.lines.some(
      (line) => line.entry_id !== null && line.due_date > newest.due_date,
    );
    if (later || newest.asProposed || newest.importe <= 0) continue;
    await db.query(
      `UPDATE recurring_records SET amount = $1::numeric
        WHERE id = $2 AND user_id = $3`,
      [storedOf(newest.importe, payment), payment.id, userId],
    );
    changed.push({ name: payment.name, importe: newest.importe });
  }
  return changed;
}

/** Null when the month is not what the owner saw. Then nothing is stored. */
export async function saveMonth(
  request: SaveRequest,
  userId: string,
  today: string,
): Promise<SavedMonth | null> {
  return await withCaptureLock(userId, async (db) => {
    const { month, payments, counted } = await readMonth(
      userId,
      request.mes,
      today,
      db,
    );
    const rows = seenRows(request, month);
    if (!rows) return null;
    const byId = new Map(payments.map((payment) => [payment.id, payment]));
    const paymentOf = (row: MonthRow): Payment => {
      const payment = byId.get(row.record_id);
      if (!payment) throw new Error(`No payment ${row.record_id}`);
      return payment;
    };

    const entries = await insertEntryRows(
      rows.map((row, index) =>
        entryRow(paymentOf(row), row.due_date, request.rows[index].importe),
      ),
      userId,
      { via: 'recurring' },
      db,
    );
    const made = rows.map((row, index): Link => {
      const { importe } = request.rows[index];
      return {
        payment: paymentOf(row),
        due_date: row.due_date,
        entry_id: entries[index].id,
        found: false,
        importe,
        // Both are whole cents: one cent more is a new amount.
        asProposed: importe === row.importe,
      };
    });
    const there = month.rows.flatMap((row): Link[] => {
      if (row.state !== 'found' || !row.entry) return [];
      const payment = paymentOf(row);
      const proposed = proposedStored(
        payment,
        counted.get(payment.id) ?? [],
        row.entry.id,
      );
      return [
        {
          payment,
          due_date: row.due_date,
          entry_id: row.entry.id,
          found: true,
          importe: row.importe,
          // The entry can be on another account than the payment, so this
          // compares what the payment would store.
          asProposed: sameStored(storedOf(row.importe, payment), proposed),
        },
      ];
    });

    const links = [...made, ...there];
    await insertLines(links, userId, db);
    return {
      saved: made.length,
      confirmed: there.length,
      new_amounts: await takeNewAmounts(links, userId, db),
      undo: {
        entries: made.map((link) => link.entry_id),
        found: there.map((link) => link.entry_id),
      },
    };
  });
}

/**
 * Takes a save back: deletes the entries that it made, and the links to those
 * that were there before. What is gone already is no error. A new amount stays.
 */
export async function undoMonth(
  request: UndoRequest,
  userId: string,
): Promise<void> {
  await withCaptureLock(userId, async (db) => {
    const made = await db.query(
      `SELECT d.entry_id
         FROM recurring_due_dates d
         JOIN recurring_records r ON r.id = d.record_id AND r.user_id = $1
        WHERE d.entry_id = ANY($2::text[]) AND NOT d.found`,
      [userId, request.entries],
    );
    await deleteEntriesByIds(
      (made.rows as { entry_id: string }[]).map((row) => row.entry_id),
      userId,
      { via: 'app' },
      db,
    );
    await db.query(
      `DELETE FROM recurring_due_dates d
        USING recurring_records r
        WHERE r.id = d.record_id AND r.user_id = $1
          AND d.entry_id = ANY($2::text[]) AND d.found`,
      [userId, request.found],
    );
  });
}

/** False when the payment, the due date or the entry is not there. */
export async function changeRow(
  request: RowRequest,
  userId: string,
): Promise<boolean> {
  return await withCaptureLock(userId, async (db) => {
    switch (request.action) {
      case 'skip':
        return await skipDueDate(request, userId, db);
      case 'unskip': {
        const result = await db.query(
          `DELETE FROM recurring_due_dates d
            USING recurring_records r
            WHERE r.id = d.record_id AND r.user_id = $1
              AND d.record_id = $2 AND d.due_date = $3::date
              AND d.entry_id IS NULL`,
          [userId, request.record_id, request.due_date],
        );
        return result.rowCount === 1;
      }
      case 'refuse':
      case 'accept':
        return await refuseEntry(request, userId, db);
    }
  });
}

/** "Este mes no": a line without an entry, for a due date that is open. */
async function skipDueDate(
  { record_id, due_date }: { record_id: string; due_date: string },
  userId: string,
  db: Queryable,
): Promise<boolean> {
  const payment = (await listPayments(userId, db)).find(
    ({ id }) => id === record_id,
  );
  const open =
    payment !== undefined &&
    due_date >= FIRST_DAY &&
    dueDates(payment, due_date, due_date).length === 1 &&
    !payment.lines.some((line) => line.due_date === due_date);
  if (!open) return false;
  await db.query(
    'INSERT INTO recurring_due_dates (record_id, due_date) VALUES ($1, $2)',
    [payment.id, due_date],
  );
  return true;
}

/** "No es este" and "Sí es este". The first one also takes a link away. */
async function refuseEntry(
  {
    action,
    record_id,
    entry_id,
  }: Extract<RowRequest, { action: 'refuse' | 'accept' }>,
  userId: string,
  db: Queryable,
): Promise<boolean> {
  const without = 'array_remove(r.refused_entries, $3::text)';
  const result = await db.query(
    `UPDATE recurring_records r
        SET refused_entries = ${
          action === 'refuse' ? `array_append(${without}, $3::text)` : without
        }
      WHERE r.id = $2 AND r.user_id = $1
        AND EXISTS (SELECT 1 FROM finance_entries e
                     WHERE e.id = $3::text AND e.user_id = $1)`,
    [userId, record_id, entry_id],
  );
  if (result.rowCount !== 1) return false;
  if (action === 'refuse') {
    // The payment is one of this user: the query above found it.
    await db.query(
      `DELETE FROM recurring_due_dates
        WHERE record_id = $1 AND entry_id = $2`,
      [record_id, entry_id],
    );
  }
  return true;
}
