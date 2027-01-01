/**
 * The dates of Recurrentes in words.
 *
 * The names stand here and do not come from `Intl`: browsers disagree about
 * "sep" and "sept", and the server and the page must write the same.
 */

import { addDays } from '@/lib/receipts/madrid-date';
import type { Rhythm } from '@/lib/recurring/rhythm';

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** From Sunday, as `getUTCDay` counts. */
const WEEKDAYS = [
  'domingos',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábados',
];

function weekdays(day: string): string {
  return WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];
}

/** "enero" */
export function monthName(mes: string): string {
  return MONTHS[Number(mes.slice(5, 7)) - 1];
}

/** "Enero 2027" */
export function monthTitle(mes: string): string {
  const name = monthName(mes);
  return `${name[0].toUpperCase()}${name.slice(1)} ${mes.slice(0, 4)}`;
}

/** "4 ene" */
export function shortDay(day: string): string {
  return `${Number(day.slice(8))} ${monthName(day).slice(0, 3)}`;
}

/** "14 mar 2027" */
export function longDay(day: string): string {
  return `${shortDay(day)} ${day.slice(0, 4)}`;
}

/** "Hoy", "Mañana", "5 oct", and with the year when it is another one: "5 may 2028". */
export function nextDay(day: string, today: string): string {
  if (day === today) return 'Hoy';
  if (day === addDays(today, 1)) return 'Mañana';
  return day.slice(0, 4) === today.slice(0, 4) ? shortDay(day) : longDay(day);
}

/** "Cada mes", "Cada 2 años" */
function every(n: number, one: string, many: string): string {
  return n === 1 ? `Cada ${one}` : `Cada ${n} ${many}`;
}

/** "Cada mes, día 14", "Cada 2 semanas, los viernes". Without a date only the first part. */
export function rhythmWords({ every_n, unit, first_dates }: Rhythm): string {
  const [first] = first_dates;
  if (unit === 'week') {
    const words = every(every_n, 'semana', 'semanas');
    return first ? `${words}, los ${weekdays(first)}` : words;
  }
  if (every_n % 12 === 0) {
    const words = every(every_n / 12, 'año', 'años');
    return first ? `${words}, ${shortDay(first)}` : words;
  }
  const words = every(every_n, 'mes', 'meses');
  if (!first) return words;
  const days = first_dates
    .map((day) => Number(day.slice(8)))
    .toSorted((a, b) => a - b);
  return days.length === 2
    ? `2 veces al mes, días ${days[0]} y ${days[1]}`
    : `${words}, día ${days[0]}`;
}

/** `more`: others come after these. */
export function comesOn(days: readonly string[], more: boolean): string {
  if (days.length === 0) return 'Ya no vendrá más.';
  const words = days.map((day) => `el ${longDay(day)}`);
  if (more) return `Vendrá ${words.join(', ')}…`;
  const last = words.pop();
  return words.length === 0
    ? `Vendrá ${last}.`
    : `Vendrá ${words.join(', ')} y ${last}.`;
}
