/**
 * Which entry of Registros belongs to which due date of a payment, when nobody
 * has linked the two yet. The owner types some payments by hand, and others
 * come from a screenshot or an agent.
 */

import { toCents } from '@/lib/entries/payment-label';
import type { CountedEntry } from '@/lib/entries/payments';
import { addDays, daysBetween } from '@/lib/receipts/madrid-date';
import { sameStored, storedOf, wholeOf } from '@/lib/recurring/amount';
import {
  dueDates,
  FIRST_DAY,
  rhythmDays,
  type Schedule,
} from '@/lib/recurring/rhythm';
import { foldText } from '@/lib/search-text';

const DAYS_BEFORE = 10;
export const DAYS_AFTER = 14;

/** What the rule needs of a payment. `Payment` of lib/recurring/repo.ts fits. */
export interface PaymentToMatch extends Schedule {
  id: string;
  name: string;
  accion: string;
  plataforma_pago: string;
  detalle1: string;
  detalle2: string;
  amount: number;
  plan_total: number | null;
  refused_entries: readonly string[];
  lines: readonly { due_date: string; entry_id: string | null }[];
}

/** An entry without a link. */
export interface EntryToMatch {
  id: string;
  dia: string;
  que: string;
  accion: string;
  plataforma_pago: string;
  detalle1: string | null;
  detalle2: string | null;
  cantidad: number;
}

export interface Found {
  record_id: string;
  due_date: string;
  entry_id: string;
}

/** True when an entry of `dia` can be the one of `dueDate`: near enough, and no other due date is nearer. */
export function fitsDueDate(
  payment: Pick<PaymentToMatch, 'every_n' | 'unit' | 'first_dates' | 'lines'>,
  dueDate: string,
  dia: string,
): boolean {
  const after = daysBetween(dueDate, dia);
  if (after < -DAYS_BEFORE || after > DAYS_AFTER) return false;

  const saved = payment.lines.map((line) => line.due_date);
  // Start, end and pause do not count here: an entry of the week before the
  // start is not the first payment. But with a line before a first date, the
  // date was changed, and the lines stand for that time.
  const inRhythm = payment.first_dates.flatMap((first) =>
    rhythmDays(
      { ...payment, first_dates: [first] },
      addDays(dia, -DAYS_AFTER),
      addDays(dia, DAYS_AFTER),
    ).filter((day) => day >= first || !saved.some((line) => line < first)),
  );
  return [...inRhythm, ...saved].every(
    (day) => Math.abs(daysBetween(day, dia)) >= Math.abs(after),
  );
}

/** What the app would store for the due date of this entry: `amount`, or what the plan still leaves. Never under 0. */
export function proposedStored(
  payment: Pick<
    PaymentToMatch,
    'amount' | 'plan_total' | 'accion' | 'plataforma_pago' | 'detalle1'
  >,
  counted: readonly CountedEntry[],
  entryId: string,
): number {
  if (payment.plan_total === null) return payment.amount;
  const paid = counted
    .filter((entry) => entry.id !== entryId)
    .reduce((sum, entry) => sum + entry.whole, 0);
  // 0.3 - 0.1 - 0.1 is not 0.1.
  const left = Math.max(toCents(payment.plan_total - paid), 0);
  return storedOf(Math.min(wholeOf(payment.amount, payment), left), payment);
}

function sameText(a: string | null, b: string | null): boolean {
  return foldText((a ?? '').trim()) === foldText((b ?? '').trim());
}

/** How many of Nota, Comercio and amount are the same. An empty text and 0 € say nothing. */
function countSigns(
  payment: PaymentToMatch,
  entry: EntryToMatch,
  counted: readonly CountedEntry[],
): number {
  const proposed = proposedStored(payment, counted, entry.id);
  return [
    payment.detalle1.trim() !== '' &&
      sameText(payment.detalle1, entry.detalle1),
    payment.detalle2.trim() !== '' &&
      sameText(payment.detalle2, entry.detalle2),
    proposed > 0 && entry.cantidad > 0 && sameStored(proposed, entry.cantidad),
  ].filter(Boolean).length;
}

/** The due dates that can take an entry, up to `to`. */
function openDueDates(payment: PaymentToMatch, to: string): string[] {
  const saved = new Set(payment.lines.map((line) => line.due_date));
  // No payment has a due date before FIRST_DAY. The days of December only keep
  // an entry of that month away from another payment of early January.
  const december = payment.active
    ? rhythmDays(payment, '2026-12-01', '2026-12-31')
    : [];
  return [...december, ...dueDates(payment, FIRST_DAY, to)].filter(
    (day) => !saved.has(day),
  );
}

interface Pair extends Found {
  signs: number;
  days: number;
}

const compareText = (a: string, b: string) => (a < b ? -1 : Number(a > b));

/** The best pair first. The ids come last, so the answer is always the same. */
function comparePairs(a: Pair, b: Pair): number {
  return (
    b.signs - a.signs ||
    a.days - b.days ||
    compareText(a.due_date, b.due_date) ||
    compareText(a.record_id, b.record_id) ||
    compareText(a.entry_id, b.entry_id)
  );
}

/** The entries for the open due dates up to `to`, by due date. Each entry and each due date once. */
export function matchEntries(
  payments: readonly PaymentToMatch[],
  entries: readonly EntryToMatch[],
  counted: ReadonlyMap<string, readonly CountedEntry[]>,
  to: string,
): Found[] {
  const pairs: Pair[] = [];
  for (const payment of payments) {
    const candidates = entries.filter(
      (entry) =>
        entry.accion === payment.accion &&
        sameText(entry.que, payment.name) &&
        !payment.refused_entries.includes(entry.id),
    );
    if (candidates.length === 0) continue;
    const open = openDueDates(payment, to);
    for (const entry of candidates) {
      const signs = countSigns(payment, entry, counted.get(payment.id) ?? []);
      if (signs === 0) continue;
      for (const due_date of open) {
        if (!fitsDueDate(payment, due_date, entry.dia)) continue;
        pairs.push({
          record_id: payment.id,
          due_date,
          entry_id: entry.id,
          signs,
          days: Math.abs(daysBetween(due_date, entry.dia)),
        });
      }
    }
  }

  const usedEntries = new Set<string>();
  const usedDueDates = new Set<string>();
  const found: Found[] = [];
  for (const { record_id, due_date, entry_id } of pairs.toSorted(
    comparePairs,
  )) {
    const key = `${record_id} ${due_date}`;
    if (usedEntries.has(entry_id) || usedDueDates.has(key)) continue;
    usedEntries.add(entry_id);
    usedDueDates.add(key);
    if (due_date >= FIRST_DAY) found.push({ record_id, due_date, entry_id });
  }
  return found.toSorted(
    (a, b) =>
      compareText(a.due_date, b.due_date) ||
      compareText(a.record_id, b.record_id),
  );
}
