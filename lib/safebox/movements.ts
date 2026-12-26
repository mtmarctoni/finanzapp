import { getPool, type Queryable, withClient } from '@/lib/db';
import type { NewSafeboxMovement, SafeboxState } from '@/types/finance';

import { type BillValue, billsTotal } from './bills';
import { replay, shortOf, type StoredRow } from './replay';

/**
 * The queries of the cash box.
 *
 * What should be there is never stored: every read works it out from all rows.
 * There are a few rows a week, so there is no pagination.
 */

export type InsertMovementResult =
  | { ok: true; id: string }
  | { ok: false; short: BillValue | 'total' };

export type DeleteMovementResult = 'deleted' | 'not-found' | 'not-enough';

type TableRow = {
  id: string;
  movement_type: StoredRow['movementType'];
  amount: string;
  /** All four are filled, or none. */
  bills_500: number | null;
  bills_200: number;
  bills_100: number;
  bills_50: number;
  note: string | null;
  movement_date: Date;
  created_at: Date;
};

function toStoredRow(row: TableRow): StoredRow {
  return {
    id: row.id,
    movementType: row.movement_type,
    amount: Number(row.amount),
    bills:
      row.bills_500 === null
        ? null
        : {
            500: row.bills_500,
            200: row.bills_200,
            100: row.bills_100,
            50: row.bills_50,
          },
    note: row.note,
    movementDate: row.movement_date.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

async function read(db: Queryable, userId: string): Promise<SafeboxState> {
  const { rows } = await db.query<TableRow>(
    `SELECT id, movement_type, amount,
            bills_500, bills_200, bills_100, bills_50,
            note, movement_date, created_at
       FROM safebox_movements
      WHERE user_id = $1
      ORDER BY movement_date, created_at, id`,
    [userId],
  );
  return replay(rows.map(toStoredRow));
}

/** The cash now, and every row. */
export async function readSafebox(userId: string): Promise<SafeboxState> {
  return await read(getPool(), userId);
}

/**
 * Runs one INSERT or DELETE. When it leaves the cash with less than zero of
 * something, it is taken back.
 */
async function change(userId: string, statement: string, params: unknown[]) {
  return await withClient(async (client) => {
    await client.query('BEGIN');
    try {
      const { rows } = await client.query<{ id: string }>(statement, params);
      const short = shortOf(await read(client, userId));
      await client.query(short === null ? 'COMMIT' : 'ROLLBACK');
      return { rows, short };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });
}

/**
 * When the answer to a save gets lost, the person presses again. The same id
 * comes twice then: it stays one row, as it was sent last.
 */
export async function insertMovement(
  { id, movementType, bills, note, movementDate }: NewSafeboxMovement,
  userId: string,
): Promise<InsertMovementResult> {
  const { rows, short } = await change(
    userId,
    `INSERT INTO safebox_movements (
       id, user_id, movement_type, amount,
       bills_500, bills_200, bills_100, bills_50,
       note, movement_date
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, now()))
     ON CONFLICT (id) DO UPDATE SET
       movement_type = EXCLUDED.movement_type,
       amount = EXCLUDED.amount,
       bills_500 = EXCLUDED.bills_500,
       bills_200 = EXCLUDED.bills_200,
       bills_100 = EXCLUDED.bills_100,
       bills_50 = EXCLUDED.bills_50,
       note = EXCLUDED.note,
       movement_date = EXCLUDED.movement_date
     WHERE safebox_movements.user_id = EXCLUDED.user_id
     RETURNING id`,
    [
      id,
      userId,
      movementType,
      billsTotal(bills),
      bills[500],
      bills[200],
      bills[100],
      bills[50],
      note ?? null,
      movementDate ?? null,
    ],
  );
  if (short !== null) return { ok: false, short };
  if (rows.length === 0) throw new Error('This id belongs to another user');
  return { ok: true, id };
}

export async function deleteMovement(
  id: string,
  userId: string,
): Promise<DeleteMovementResult> {
  const { rows, short } = await change(
    userId,
    `DELETE FROM safebox_movements
      WHERE id = $1 AND user_id = $2
      RETURNING id`,
    [id, userId],
  );
  if (rows.length === 0) return 'not-found';
  return short === null ? 'deleted' : 'not-enough';
}
