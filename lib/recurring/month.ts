import { toCents } from '@/lib/entries/payment-label';
import type { CountedEntry } from '@/lib/entries/payments';
import { addDays, daysBetween } from '@/lib/receipts/madrid-date';
import { isShared, wholeOf } from '@/lib/recurring/amount';
import {
  fitsDueDate,
  matchEntries,
  type EntryToMatch,
} from '@/lib/recurring/match';
import { planPayments } from '@/lib/recurring/plan';
import type { Payment } from '@/lib/recurring/repo';
import { dueDates, FIRST_DAY } from '@/lib/recurring/rhythm';
import { rowKey, shiftMonth } from '@/lib/recurring/sums';
import type { Month, MonthRow } from '@/types/recurring';

/** An entry as a month needs it, with or without a link. */
export type MonthEntry = EntryToMatch & { tipo: string };

/**
 * The last day that a month looks at: the end of the month after it. An entry of
 * 1 February can then go to the payment of that day, and is not taken for one of
 * January only because the other is not on screen.
 */
export const lastDayFor = (mes: string): string =>
  addDays(`${shiftMonth(mes, 2)}-01`, -1);

const byDay = (a: { dia: string }, b: { dia: string }) =>
  a.dia < b.dia ? -1 : Number(a.dia > b.dia);

const sumOf = (amounts: readonly number[]) =>
  toCents(amounts.reduce((sum, amount) => sum + amount, 0));

/** The rows of one payment, up to `to`. */
function paymentRows(
  payment: Payment,
  /** By due date: the entries that are there without a link. */
  found: ReadonlyMap<string, MonthEntry>,
  entries: ReadonlyMap<string, MonthEntry>,
  counted: readonly CountedEntry[],
  to: string,
  today: string,
): MonthRow[] {
  const total = payment.plan_total;
  // "Contar pagos" looks for the exact name, so it misses "ROBOT DE COCINA".
  const known = new Set(counted.map((entry) => entry.id));
  const paid = payment.cuenta_pagos
    ? [
        ...counted,
        ...[...found.values()]
          .filter((entry) => !known.has(entry.id))
          .map((entry) => ({
            id: entry.id,
            dia: entry.dia,
            whole: toCents(wholeOf(entry.cantidad, entry)),
          })),
      ].toSorted(byDay)
    : [];

  const planOf = (numero: number, spent: readonly number[]) => ({
    numero,
    left: total === null ? null : Math.max(0, toCents(total - sumOf(spent))),
  });
  const blank = { record_id: payment.id, late: false, plan: null };

  const withEntry = (
    due_date: string,
    entry: MonthEntry,
    state: 'found' | 'saved',
    was_there: boolean,
  ): MonthRow => {
    const place = paid.findIndex((other) => other.id === entry.id);
    return {
      ...blank,
      due_date,
      state,
      name: entry.que,
      accion: entry.accion as MonthRow['accion'],
      tipo: entry.tipo,
      plataforma_pago: entry.plataforma_pago,
      shared: isShared(entry),
      importe: wholeOf(entry.cantidad, entry),
      plan:
        place === -1
          ? null
          : planOf(
              place + 1,
              paid.slice(0, place + 1).map((other) => other.whole),
            ),
      entry: { id: entry.id, dia: entry.dia, was_there },
      refused: null,
    };
  };

  const ofPayment = {
    ...blank,
    name: payment.name,
    accion: payment.accion,
    tipo: payment.tipo,
    plataforma_pago: payment.plataforma_pago,
    shared: isShared(payment),
    entry: null,
    refused: null,
  };
  const whole = toCents(wholeOf(payment.amount, payment));

  const done = payment.lines.flatMap(
    ({ due_date, entry_id, found: was_there }): MonthRow[] => {
      if (entry_id === null) {
        return [{ ...ofPayment, due_date, state: 'skipped', importe: whole }];
      }
      // Only the entries of the months on screen are read.
      const entry = entries.get(entry_id);
      return entry ? [withEntry(due_date, entry, 'saved', was_there)] : [];
    },
  );

  const saved = new Set(payment.lines.map((line) => line.due_date));
  const open = dueDates(payment, FIRST_DAY, to).filter(
    (day) => !saved.has(day) && !found.has(day),
  );
  const coming =
    total === null
      ? open.map((due_date) => ({ due_date, importe: whole }))
      : planPayments(open, whole, total - sumOf(paid.map((p) => p.whole)));
  const openRows = coming.map(({ due_date, importe }, index): MonthRow => {
    const before = paid.filter((entry) => entry.dia < due_date);
    const refused = payment.refused_entries
      .flatMap((id) => entries.get(id) ?? [])
      .filter((entry) => fitsDueDate(payment, due_date, entry.dia))
      .toSorted(
        (a, b) =>
          Math.abs(daysBetween(due_date, a.dia)) -
          Math.abs(daysBetween(due_date, b.dia)),
      )
      .at(0);
    return {
      ...ofPayment,
      due_date,
      state: 'open',
      importe,
      late: due_date < today,
      plan: payment.cuenta_pagos
        ? planOf(before.length + index + 1, [
            ...before.map((entry) => entry.whole),
            ...coming.slice(0, index + 1).map((part) => part.importe),
          ])
        : null,
      refused: refused ? { id: refused.id, dia: refused.dia } : null,
    };
  });

  return [
    ...done,
    ...[...found].map(([due_date, entry]) =>
      withEntry(due_date, entry, 'found', true),
    ),
    ...openRows,
  ];
}

/**
 * The rows of a month, worked out from what is stored. `entries` are those with
 * a line in this month or the one before, and those without one that have the
 * name of a payment.
 */
export function buildMonth(input: {
  mes: string;
  today: string;
  payments: readonly Payment[];
  entries: readonly MonthEntry[];
  counted: ReadonlyMap<string, readonly CountedEntry[]>;
}): Omit<Month, 'payments'> {
  const { mes, today, payments, counted } = input;
  const to = lastDayFor(mes);
  const entries = new Map(input.entries.map((entry) => [entry.id, entry]));
  const linked = new Set(
    payments.flatMap((payment) => payment.lines.map((line) => line.entry_id)),
  );

  const foundOf = new Map<string, Map<string, MonthEntry>>();
  for (const { record_id, due_date, entry_id } of matchEntries(
    payments,
    input.entries.filter((entry) => !linked.has(entry.id)),
    counted,
    to,
  )) {
    const entry = entries.get(entry_id);
    if (!entry) continue;
    const ofPayment = foundOf.get(record_id) ?? new Map<string, MonthEntry>();
    foundOf.set(record_id, ofPayment.set(due_date, entry));
  }

  const all = payments.flatMap((payment) =>
    paymentRows(
      payment,
      foundOf.get(payment.id) ?? new Map<string, MonthEntry>(),
      entries,
      counted.get(payment.id) ?? [],
      to,
      today,
    ),
  );
  const rowsIn = (month: string) =>
    all.filter((row) => row.due_date.startsWith(month));

  return {
    mes,
    begun: `${mes}-01` <= today,
    rows: rowsIn(mes).toSorted(
      (a, b) =>
        daysBetween(b.due_date, a.due_date) ||
        a.name.localeCompare(b.name, 'es') ||
        (rowKey(a) < rowKey(b) ? -1 : 1),
    ),
    before: openBefore(),
  };

  function openBefore(): Month['before'] {
    const month = shiftMonth(mes, -1);
    if (`${month}-01` < FIRST_DAY || `${month}-01` > today) return null;
    const rows = rowsIn(month);
    const missing = rows.filter((row) => row.state === 'open').length;
    const unconfirmed = rows.filter((row) => row.state === 'found').length;
    return missing + unconfirmed === 0
      ? null
      : { mes: month, missing, unconfirmed };
  }
}
