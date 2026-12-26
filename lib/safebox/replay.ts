import type {
  Bills,
  SafeboxDifference,
  SafeboxRow,
  SafeboxState,
} from '@/types/finance';

import { addBills, BILL_VALUES, type BillValue, billsTotal } from './bills';

type Cash = { amount: number; bills: Bills | null };

/** A row as the table holds it. The rest is worked out from all rows. */
export type StoredRow = Omit<SafeboxRow, 'balanceAfter' | 'difference'>;

/** Rows from before have cents. As plain numbers, 0.3 - 0.2 - 0.1 is not 0. */
const toCents = (amount: number) => Math.round(amount * 100);

/** Null when nothing was written down before, so there is nothing to compare with. */
export function differenceFrom(
  expected: Cash | null,
  counted: Bills,
): SafeboxDifference | null {
  if (!expected) return null;
  return {
    amount: (toCents(billsTotal(counted)) - toCents(expected.amount)) / 100,
    bills: expected.bills && addBills(counted, expected.bills, -1),
  };
}

/**
 * What should be there. A count replaces the cash; every other row adds to it
 * or takes from it. The bills are unknown until the first count.
 *
 * Takes the rows oldest first, and gives them back newest first.
 */
export function replay(stored: StoredRow[]): SafeboxState {
  let cash: Cash = { amount: 0, bills: null };
  const rows: SafeboxRow[] = [];
  for (const row of stored) {
    let difference: SafeboxDifference | null = null;
    if (row.movementType === 'count' && row.bills) {
      difference = differenceFrom(rows.length > 0 ? cash : null, row.bills);
      cash = { amount: row.amount, bills: row.bills };
    } else {
      // An old adjustment has its own sign.
      const sign = row.movementType === 'withdrawal' ? -1 : 1;
      cash = {
        amount: (toCents(cash.amount) + sign * toCents(row.amount)) / 100,
        bills: cash.bills && row.bills && addBills(cash.bills, row.bills, sign),
      };
    }
    rows.push({ ...row, balanceAfter: cash.amount, difference });
  }
  return { ...cash, rows: rows.toReversed() };
}

export function isMatch({ amount, bills }: SafeboxDifference): boolean {
  return (
    amount === 0 && (!bills || BILL_VALUES.every((value) => bills[value] === 0))
  );
}

/** `start`: the first count with bills. It never says that it did not match. */
export function countResult(row: SafeboxRow): 'start' | 'match' | 'differs' {
  if (!row.difference?.bills) return 'start';
  return isMatch(row.difference) ? 'match' : 'differs';
}

/** What the cash has less than zero of: a value, 'total' for the amount alone, or null. */
export function shortOf({ amount, bills }: Cash): BillValue | 'total' | null {
  const value = bills && BILL_VALUES.find((v) => bills[v] < 0);
  return value ?? (amount < 0 ? 'total' : null);
}
