import type { Bills } from '@/types/finance';

/** Highest first. The keys of a `Bills` object come out the other way round. */
export const BILL_VALUES = [500, 200, 100, 50] as const;

export type BillValue = (typeof BILL_VALUES)[number];

export const NO_BILLS: Bills = { 500: 0, 200: 0, 100: 0, 50: 0 };

/** The most bills of one value. */
export const MAX_BILLS = 999;

export function billsTotal(bills: Bills): number {
  return BILL_VALUES.reduce((sum, value) => sum + value * bills[value], 0);
}

/** a + sign x b, value by value. */
export function addBills(a: Bills, b: Bills, sign: 1 | -1): Bills {
  return {
    500: a[500] + sign * b[500],
    200: a[200] + sign * b[200],
    100: a[100] + sign * b[100],
    50: a[50] + sign * b[50],
  };
}
