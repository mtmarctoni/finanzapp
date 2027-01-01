import type { CountedEntry } from '@/lib/entries/payments';
import { addDays } from '@/lib/receipts/madrid-date';
import { storedOf, wholeOf } from '@/lib/recurring/amount';
import { planPayments } from '@/lib/recurring/plan';
import type { Payment } from '@/lib/recurring/repo';
import { dueDates, FIRST_DAY, type Schedule } from '@/lib/recurring/rhythm';
import type { PaymentRecord } from '@/types/recurring';

/** One more than the longest rhythm, so that the next date is always in it. */
const NEXT_MONTHS = 61;
/** How far to look for the end of a plan. */
const PLAN_MONTHS = 30 * 12;

/** `day` moved by `months`. A day that the month does not have falls in the next one. */
function addMonths(day: string, months: number): string {
  const [year, month, dom] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + months, dom))
    .toISOString()
    .slice(0, 10);
}

/** A payment as the screens get it. `counted` are its entries of "Contar pagos". */
export function toRecord(
  payment: Payment,
  counted: readonly CountedEntry[],
  today: string,
): PaymentRecord {
  const { lines, refused_entries: _refused, ...fields } = payment;
  const whole = wholeOf(payment.amount, payment);
  const paid =
    counted.reduce((sum, entry) => sum + Math.round(entry.whole * 100), 0) /
    100;

  // A paused payment shows what would come if it went on today.
  const schedule: Schedule = payment.active
    ? payment
    : { ...payment, active: true, starts_on: today };
  const latest = [today, ...payment.first_dates].toSorted().at(-1) ?? today;
  const horizon = addMonths(
    latest,
    payment.plan_total === null ? NEXT_MONTHS : PLAN_MONTHS,
  );
  const done = new Set(lines.map((line) => line.due_date));
  const openDates = (first_dates: readonly string[]) =>
    dueDates({ ...schedule, first_dates }, FIRST_DAY, horizon).filter(
      (day) => !done.has(day),
    );

  const open = openDates(payment.first_dates);
  const coming =
    payment.plan_total === null
      ? open.map((due_date) => ({ due_date, importe: whole }))
      : planPayments(open, whole, payment.plan_total - paid);
  const comes = new Set(coming.map((part) => part.due_date));
  const planEnd =
    payment.plan_total === null ? undefined : coming.at(-1)?.due_date;

  return {
    ...fields,
    next_dates: payment.first_dates.map(
      (first) => openDates([first]).find((day) => comes.has(day)) ?? null,
    ),
    last_date: planEnd ?? payment.ends_on,
    saved_until: lines.at(-1)?.due_date ?? null,
    paid,
    year_total: payment.active ? yearTotal() : 0,
  };

  /** What is open and what is saved. "Este mes no" counts nothing. */
  function yearTotal(): number {
    const from = `${today.slice(0, 7)}-01`;
    const to = addDays(addMonths(from, 12), -1);
    const saved = lines
      .filter((line) => line.entry_id !== null)
      .map(({ due_date, entry_id }) => ({
        due_date,
        // The last part of a plan is smaller than the others.
        importe: counted.find((entry) => entry.id === entry_id)?.whole ?? whole,
      }));
    const cents = [...saved, ...coming]
      .filter(({ due_date }) => due_date >= from && due_date <= to)
      .reduce((sum, { importe }) => sum + Math.round(importe * 100), 0);
    return storedOf(cents / 100, payment);
  }
}
