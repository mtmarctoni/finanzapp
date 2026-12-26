import { BILL_VALUES, type BillValue } from '@/lib/safebox/bills';
import { countResult } from '@/lib/safebox/replay';
import { formatCurrency } from '@/lib/utils';
import type { Bills, SafeboxDifference, SafeboxRow } from '@/types/finance';

import { dayOf } from './movement-date';

const COUNT_DUE_DAYS = 30;
const DAY_MS = 86_400_000;

/** "a", "a y b", "a, b y c". */
const LIST = new Intl.ListFormat('es-ES');

/** A space where a line never breaks. */
const NBSP = '\u00a0';

const isCount = (row: SafeboxRow) => row.movementType === 'count';

/** "3 dic", and "3 dic 2025" in another year than `now`. */
export function dayText(instant: string, now: Date, zone: string): string {
  const day = dayOf(instant, zone);
  const sameYear = day.slice(0, 4) === dayOf(now, zone).slice(0, 4);
  return new Date(day).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
    timeZone: 'UTC',
  });
}

export function billsText(bills: Bills): string {
  return BILL_VALUES.filter((value) => bills[value] > 0)
    .map((value) => [bills[value], '×', value, '€'].join(NBSP))
    .join(', ');
}

/** "Falta 1 billete de 100 € y sobran 2 de 50 €". */
export function differenceText({ amount, bills }: SafeboxDifference): string {
  if (!bills) {
    const verb = amount < 0 ? 'Faltan' : 'Sobran';
    return `${verb} ${formatCurrency(Math.abs(amount))}`;
  }
  const part = (values: BillValue[], one: string, more: string) => {
    if (values.length === 0) return [];
    const items = values.map((v) => `${Math.abs(bills[v])} de ${v}${NBSP}€`);
    const isOne = items.length === 1 && items[0].startsWith('1 ');
    return [`${isOne ? one : more} ${LIST.format(items)}`];
  };
  const text = [
    ...part(
      BILL_VALUES.filter((value) => bills[value] < 0),
      'falta',
      'faltan',
    ),
    ...part(
      BILL_VALUES.filter((value) => bills[value] > 0),
      'sobra',
      'sobran',
    ),
  ]
    .join(' y ')
    // Only the first number says what it counts.
    .replace(/(\d+)/, (n) => `${n} ${n === '1' ? 'billete' : 'billetes'}`);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** When the last count was, and if it matched. */
export function statusText(
  rows: SafeboxRow[],
  now: Date,
  zone: string,
): string {
  const last = rows.find(isCount);
  if (!last) return 'Sin contar todavía.';
  const today = Date.parse(dayOf(now, zone));
  const days = (today - Date.parse(dayOf(last.movementDate, zone))) / DAY_MS;
  // The clock of the server may be a little ahead of this one.
  const when = days <= 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} días`;
  const result = {
    start: '',
    match: ' Cuadraba.',
    differs: ' No cuadraba.',
  }[countResult(last)];
  const due = days >= COUNT_DUE_DAYS ? ' Toca contar.' : '';
  return `Contada ${when}.${result}${due}`;
}

/** What happened since the last count, for a count that does not match. */
export function sinceText(rows: SafeboxRow[], now: Date, zone: string): string {
  const at = rows.findIndex(isCount);
  if (at === -1) {
    return 'Es el primer recuento con billetes. Si acabas de sacar los de menos de 50 €, puede ser eso.';
  }
  const howMany = (type: SafeboxRow['movementType'], word: string) => {
    const n = rows.slice(0, at).filter((r) => r.movementType === type).length;
    return n === 0 ? [] : [`${n} ${word}${n === 1 ? '' : 's'}`];
  };
  const moved = LIST.format([
    ...howMany('deposit', 'ingreso'),
    ...howMany('withdrawal', 'retirada'),
  ]);
  const result = {
    start: 'fue el primer recuento',
    match: 'cuadraba',
    differs: 'tampoco cuadraba',
  }[countResult(rows[at])];
  const day = dayText(rows[at].movementDate, now, zone);
  const since = moved ? `hay ${moved}` : 'no hay nada anotado';
  return `El ${day} ${result}. Desde entonces ${since}. ¿Olvidaste anotar algo?`;
}
