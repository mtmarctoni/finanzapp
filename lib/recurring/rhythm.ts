/**
 * When a payment of Recurrentes comes. Every screen and every save asks
 * {@link dueDates}, so all of them agree.
 *
 * A day is a text, `2027-01-31`, and is counted in UTC: the change to summer
 * time then moves nothing, and two days compare as texts.
 */

import {
  addDays,
  daysBetween,
  isCalendarDate,
} from '@/lib/receipts/madrid-date';

/** The first day that the page knows. Before it there are no lines. */
export const FIRST_DAY = '2027-01-01';
/** The last day that can be typed. */
export const LAST_DAY = '2099-12-31';
export const MAX_EVERY = 60;

export type Unit = 'week' | 'month';

export interface Rhythm {
  every_n: number;
  unit: Unit;
  /** One date, or two for "2 veces al mes". None: nobody has said when it comes. */
  first_dates: readonly string[];
}

export interface Schedule extends Rhythm {
  active: boolean;
  starts_on: string | null;
  ends_on: string | null;
}

/** Months since year 0, so that months can be subtracted. */
function monthIndex(day: string): number {
  const [year, month] = day.split('-').map(Number);
  return year * 12 + month - 1;
}

/** The day `dom` of a month, or its last day when the month is too short. */
function dayInMonth(index: number, dom: number): string {
  const year = Math.floor(index / 12);
  const month = index % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(dom, last)))
    .toISOString()
    .slice(0, 10);
}

/** The days counted from one first date. Jumps to `from`, however far it is. */
function daysFromOne(
  first: string,
  { every_n, unit }: Rhythm,
  from: string,
  to: string,
): string[] {
  const days: string[] = [];
  if (unit === 'week') {
    const step = every_n * 7;
    const periods = Math.ceil(daysBetween(first, from) / step);
    let day = addDays(first, periods * step);
    while (day <= to) {
      days.push(day);
      day = addDays(day, step);
    }
    return days;
  }
  const start = monthIndex(first);
  const dom = Number(first.slice(8));
  const periods = Math.ceil((monthIndex(from) - start) / every_n);
  const end = monthIndex(to);
  for (let index = start + periods * every_n; index <= end; index += every_n) {
    const day = dayInMonth(index, dom);
    if (day >= from && day <= to) days.push(day);
  }
  return days;
}

/** Sorted, and each day once: the 30th and the 31st are one day in February. */
function sortedOnce(days: string[]): string[] {
  return [...new Set(days)].toSorted();
}

/** All days of the rhythm from `from` to `to`, both included, also before the first date. Sorted. */
export function rhythmDays(rhythm: Rhythm, from: string, to: string): string[] {
  return sortedOnce(
    rhythm.first_dates.flatMap((first) => daysFromOne(first, rhythm, from, to)),
  );
}

/** THE function: the due dates of a payment from `from` to `to`, both included. */
export function dueDates(
  payment: Schedule,
  from: string,
  to: string,
): string[] {
  if (!payment.active) return [];
  const { starts_on, ends_on } = payment;
  const start = starts_on !== null && starts_on > from ? starts_on : from;
  const end = ends_on !== null && ends_on < to ? ends_on : to;
  return sortedOnce(
    payment.first_dates.flatMap((first) =>
      daysFromOne(first, payment, first > start ? first : start, end),
    ),
  );
}

/** One date field of the form. */
export interface DateField {
  /** What stands in the field now; '' when empty. */
  value: string;
  /** What the form put there when it opened. */
  shown: string;
  /** The first date behind it; null for a new field. */
  first: string | null;
}

/**
 * The first dates to save. A field that was not touched keeps its first date,
 * unless the rhythm changed: a payment on the 31st shows 28 February, and must
 * stay on the 31st.
 */
export function firstDates(
  fields: readonly DateField[],
  sameRhythm: boolean,
): string[] {
  return fields.map(({ value, shown, first }) =>
    sameRhythm && first !== null && value === shown ? first : value,
  );
}

/** What is wrong with new first dates, or null. `kept` are the first dates of now. */
export function dateProblem(
  rhythm: Rhythm & { ends_on: string | null },
  kept: readonly string[],
  savedUntil: string | null,
): 'missing' | 'out-of-range' | 'saved' | 'same-day' | 'ends-before' | null {
  const { first_dates, ends_on } = rhythm;
  if (first_dates.length === 0 || first_dates.includes('')) return 'missing';

  const fresh = first_dates.filter((day) => !kept.includes(day)).toSorted();
  if (fresh.length === 0) return null;
  // A year of five digits would pass as a text between the two limits.
  if (fresh.some((d) => !isCalendarDate(d) || d < FIRST_DAY || d > LAST_DAY)) {
    return 'out-of-range';
  }
  if (savedUntil !== null && fresh[0] <= savedUntil) return 'saved';
  if (first_dates.length === 2) {
    // From the 28th on, both would fall on the last day of February.
    const [one, other] = first_dates.map((day) =>
      Math.min(Number(day.slice(8)), 28),
    );
    if (one === other) return 'same-day';
  }
  if (ends_on !== null && ends_on < fresh[0]) return 'ends-before';
  return null;
}
