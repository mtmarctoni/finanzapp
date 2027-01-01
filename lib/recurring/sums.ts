import { FIRST_DAY } from '@/lib/recurring/rhythm';
import type { MonthRow } from '@/types/recurring';

/**
 * The five sums of a month in Recurrentes, and which month opens. The page uses
 * both too: the sums follow while an amount is typed.
 */

const FIRST_MONTH = FIRST_DAY.slice(0, 7);
/** How far from the month of today the address can go. */
const MAX_MONTHS_AWAY = 60;

/** One row of a month. A payment can come more than once in it. */
export const rowKey = (row: Pick<MonthRow, 'record_id' | 'due_date'>): string =>
  `${row.record_id} ${row.due_date}`;

const COLUMN = {
  Ingreso: 'ingresos',
  Gasto: 'gastos',
  Inversión: 'inversion',
} as const;

/** In euros, the owner's part. `typed` holds what stands in the fields, by rowKey. NaN counts nothing. */
export function monthSums(
  rows: readonly MonthRow[],
  typed?: ReadonlyMap<string, number>,
): {
  ingresos: number;
  gastos: number;
  ahorro: number;
  inversion: number;
  libre: number;
} {
  // In half cents, so that the sums are exact: the half of 12,51 € is 6,255 €.
  const sums = { ingresos: 0, gastos: 0, inversion: 0 };
  for (const row of rows) {
    if (row.state === 'skipped') continue;
    const whole =
      (row.state === 'open' ? typed?.get(rowKey(row)) : undefined) ??
      row.importe;
    if (!Number.isFinite(whole)) continue;
    sums[COLUMN[row.accion]] += Math.round(whole * (row.shared ? 100 : 200));
  }
  const ahorro = sums.ingresos - sums.gastos;
  return {
    ingresos: sums.ingresos / 200,
    gastos: sums.gastos / 200,
    ahorro: ahorro / 200,
    inversion: sums.inversion / 200,
    libre: (ahorro - sums.inversion) / 200,
  };
}

/** `2027-01` moved by `months`. */
export function shiftMonth(mes: string, months: number): string {
  const [year, month] = mes.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + months, 1))
    .toISOString()
    .slice(0, 7);
}

/** The month to open for what stands in the address. */
export function monthToShow(raw: unknown, today: string): string {
  const current = today.slice(0, 7);
  const asked =
    typeof raw === 'string' &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) &&
    raw >= shiftMonth(current, -MAX_MONTHS_AWAY) &&
    raw <= shiftMonth(current, MAX_MONTHS_AWAY)
      ? raw
      : current;
  return asked < FIRST_MONTH ? FIRST_MONTH : asked;
}
