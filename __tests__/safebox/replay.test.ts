import { NO_BILLS } from '@/lib/safebox/bills';
import {
  countResult,
  differenceFrom,
  isMatch,
  replay,
  shortOf,
} from '@/lib/safebox/replay';
import type { SafeboxRow } from '@/types/finance';

import { BOX, count, deposit, OLD, row, withdrawal } from './rows';

const results = (rows: SafeboxRow[]) =>
  rows.filter((r) => r.movementType === 'count').map(countResult);

it('goes on from the last count and names the missing bill', () => {
  const { amount, bills, rows } = replay(BOX);
  expect({ amount, bills }).toEqual({
    amount: 750,
    bills: { 500: 0, 200: 3, 100: 1, 50: 1 },
  });
  expect(rows.map((r) => r.balanceAfter)).toEqual([750, 800, 900, 700]);
  expect(rows[0].difference).toEqual({
    amount: -50,
    bills: { 500: 0, 200: 0, 100: 0, 50: -1 },
  });
  expect(results(rows)).toEqual(['differs', 'start']);
});

it('goes on from a count that did not match', () => {
  const { amount, bills } = replay([...BOX, deposit('27', { 500: 1 })]);
  expect({ amount, bills }).toEqual({
    amount: 1250,
    bills: { 500: 1, 200: 3, 100: 1, 50: 1 },
  });
});

it('a withdrawal remembered later explains the difference and leaves the cash alone', () => {
  const { amount, rows } = replay(
    BOX.toSpliced(3, 0, withdrawal('20', { 50: 1 })),
  );
  expect(amount).toBe(750);
  expect(rows.map((r) => r.balanceAfter)).toEqual([750, 750, 800, 900, 700]);
  expect(results(rows)).toEqual(['match', 'start']);
});

it('with a day that is too early, an older count shows it', () => {
  const rows = [
    count('03', { 50: 4 }),
    withdrawal('14', { 50: 1 }), // remembered later: it was on the 20th
    count('15', { 50: 4 }),
    count('26', { 50: 3 }),
  ];
  expect(results(replay(rows).rows)).toEqual(['differs', 'differs', 'start']);
  expect(replay(rows).amount).toBe(150);
});

it('sees that one bill became two smaller ones, though the amount is right', () => {
  const { rows } = replay([
    count('03', { 100: 2 }),
    count('26', { 100: 1, 50: 2 }),
  ]);
  expect(rows[0].difference).toEqual({
    amount: 0,
    bills: { 500: 0, 200: 0, 100: -1, 50: 2 },
  });
  expect(results(rows)).toEqual(['differs', 'start']);
});

it('reads old rows by their amount, to the cent', () => {
  expect(replay(OLD)).toMatchObject({ amount: 800, bills: null });
  // As plain numbers, 0.3 - 0.2 - 0.1 is a little less than zero.
  const cents = replay([
    row('opening', '01', 0.3),
    row('withdrawal', '02', 0.2),
    row('withdrawal', '02', 0.1),
  ]);
  expect(cents.amount).toBe(0);
  expect(shortOf(cents)).toBeNull();
});

it('knows only the amount until the first count, also of a movement with bills', () => {
  const state = replay([...OLD, withdrawal('04', { 50: 1 })]);
  expect(state).toMatchObject({ amount: 750, bills: null });
});

it('starts at the first count with bills, whatever the old total was', () => {
  const { rows } = replay([...OLD, count('26', { 500: 1, 200: 1, 50: 1 })]);
  expect(rows[0].difference).toEqual({ amount: -50, bills: null });
  expect(results(rows)).toEqual(['start']);
});

it('does not know the bills any more after a row without them', () => {
  const state = replay([...BOX, row('deposit', '27', 20.5)]);
  expect(state).toMatchObject({ amount: 770.5, bills: null });
});

it('has nothing to compare the first row of all with', () => {
  const { rows } = replay([count('26', { 50: 1 })]);
  expect(rows[0].difference).toBeNull();
  expect(results(rows)).toEqual(['start']);
  expect(differenceFrom(null, NO_BILLS)).toBeNull();
});

it('compares a count with the bills, or with the amount while only that is known', () => {
  const same = differenceFrom(
    { amount: 100, bills: null },
    { ...NO_BILLS, 50: 2 },
  );
  expect(same).toEqual({ amount: 0, bills: null });
  expect(same && isMatch(same)).toBe(true);
  expect(isMatch({ amount: -50, bills: null })).toBe(false);
  expect(isMatch({ amount: 0, bills: { ...NO_BILLS, 100: -1, 50: 2 } })).toBe(
    false,
  );
  expect(isMatch({ amount: 0, bills: NO_BILLS })).toBe(true);
});

it('says what is short', () => {
  expect(shortOf({ amount: 100, bills: { ...NO_BILLS, 200: 1, 50: -2 } })).toBe(
    50,
  );
  expect(
    shortOf({ amount: -250, bills: { ...NO_BILLS, 200: -1, 50: -1 } }),
  ).toBe(200);
  expect(shortOf({ amount: -1, bills: null })).toBe('total');
  expect(shortOf({ amount: 0, bills: NO_BILLS })).toBeNull();
});
