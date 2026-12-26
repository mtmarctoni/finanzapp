import { billsTotal, NO_BILLS } from '@/lib/safebox/bills';
import type { StoredRow } from '@/lib/safebox/replay';
import type { Bills } from '@/types/finance';

let made = 0;

/**
 * A row as the table holds it. `when` is an instant, or a day of December
 * 2026: noon in Madrid, which is that day almost everywhere. A row of the
 * version before has a number instead of bills: its amount.
 */
export function row(
  movementType: StoredRow['movementType'],
  when: string,
  content: Partial<Bills> | number,
  note: string | null = null,
): StoredRow {
  const movementDate = new Date(
    when.length === 2 ? `2026-12-${when}T11:00:00Z` : when,
  ).toISOString();
  made += 1;
  const base = {
    id: String(made),
    movementType,
    note,
    movementDate,
    createdAt: movementDate,
  };
  if (typeof content === 'number') {
    return { ...base, amount: content, bills: null };
  }
  const bills = { ...NO_BILLS, ...content };
  return { ...base, amount: billsTotal(bills), bills };
}

export const count = (when: string, bills: Partial<Bills>) =>
  row('count', when, bills);
export const deposit = (when: string, bills: Partial<Bills>) =>
  row('deposit', when, bills);
export const withdrawal = (when: string, bills: Partial<Bills>) =>
  row('withdrawal', when, bills);

/** Start 700, in 200, out 100: 800 should be there. Counted: 750. */
export const BOX = [
  count('03', { 200: 2, 100: 1, 50: 4 }),
  deposit('10', { 200: 1 }),
  withdrawal('18', { 50: 2 }),
  count('26', { 200: 3, 100: 1, 50: 1 }),
];

/** What the version before wrote. 800 should be there. */
export const OLD = [
  row('opening', '01', 830.5),
  row('withdrawal', '02', 30.25),
  row('adjustment', '02', -0.25),
];
