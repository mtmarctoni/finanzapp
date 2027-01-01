import { amountOf, flowOf } from '@/components/records/record-format';
import type { PaymentFormData, Repeat } from '@/components/recurring/types';
import { readEuros } from '@/lib/entries/amount';
import { isShared, storedOf, wholeOf } from '@/lib/recurring/amount';
import {
  dateProblem,
  dueDates,
  FIRST_DAY,
  firstDates,
  LAST_DAY,
  MAX_EVERY,
  rhythmDays,
  type DateField,
  type Rhythm,
} from '@/lib/recurring/rhythm';
import { comesOn, longDay, nextDay, rhythmWords } from '@/lib/recurring/words';
import { formatCurrency } from '@/lib/utils';
import type { Entry } from '@/types/finance';
import type { PaymentInput, PaymentRecord } from '@/types/recurring';

/* ─── The list ───────────────────────────────────────────────────────────── */

/** What all active payments of some kinds come to in an average month. */
export const perMonth = (
  records: readonly PaymentRecord[],
  counts: (record: PaymentRecord) => boolean,
): number =>
  records
    .filter((record) => record.active && counts(record))
    .reduce((sum, record) => sum + record.year_total, 0) / 12;

/** The next day on which the payment comes. Null without one, and while paused. */
export const nextDate = (record: PaymentRecord): string | null => {
  const days = record.next_dates.filter((day) => day !== null);
  return record.active ? (days.toSorted()[0] ?? null) : null;
};

/** "7 ene", or why there is no day. */
export const nextDateWords = (record: PaymentRecord, today: string): string => {
  if (!record.active) return 'Pausado';
  if (record.first_dates.length === 0) return 'Sin fecha';
  const day = nextDate(record);
  return day === null ? 'Terminado' : nextDay(day, today);
};

/** "Cada mes, día 7", "acaba el 7 feb 2027", "tu parte 100,00 €" */
export const paymentWords = (record: PaymentRecord): string[] => [
  rhythmWords(record),
  ...(record.last_date ? [`acaba el ${longDay(record.last_date)}`] : []),
  ...(isShared(record) ? [`tu parte ${formatCurrency(record.amount)}`] : []),
];

/** The whole payment as shown in lists: income +, everything else -. */
export const signedAmount = (record: PaymentRecord): number => {
  const whole = wholeOf(record.amount, record);
  return record.accion === 'Ingreso' ? whole : -whole;
};

export const amountTone = (accion: PaymentRecord['accion']): string =>
  accion === 'Ingreso'
    ? 'text-positive'
    : accion === 'Inversión'
      ? 'text-invest'
      : 'text-foreground';

/* ─── The form ───────────────────────────────────────────────────────────── */

const MAX_IMPORTE = 9_999_999.99;
const MAX_TIPO = 100;

const MISSING_DATE = 'Di cuándo es el próximo pago.';
const DATE_OUT_OF_RANGE = `Elige un día entre el ${longDay(FIRST_DAY)} y el ${longDay(LAST_DAY)}.`;

function repeatOf({ every_n, unit, first_dates }: Rhythm): Repeat {
  if (first_dates.length === 2) return 'twice';
  if (unit === 'month' && every_n === 1) return 'month';
  if (unit === 'month' && every_n === 12) return 'year';
  return 'other';
}

/** What the form shows when it opens. Without a payment: a new one. */
export function formOf(payment: PaymentRecord | null): PaymentFormData {
  const dateField = (index: number): DateField => {
    const shown = payment?.next_dates[index] ?? '';
    return { value: shown, shown, first: payment?.first_dates[index] ?? null };
  };
  const dates: PaymentFormData['dates'] = [dateField(0), dateField(1)];
  if (!payment) {
    return {
      name: '',
      accion: 'Gasto',
      tipo: '',
      detalle1: '',
      detalle2: '',
      quien: 'Yo',
      importe: '',
      active: true,
      plataforma_pago: 'any',
      tags: [],
      cuenta_pagos: false,
      plan_total: '',
      repeat: 'month',
      every_n: '1',
      unit: 'month',
      dates,
      ends_on: '',
    };
  }
  return {
    name: payment.name,
    accion: payment.accion,
    tipo: payment.tipo,
    detalle1: payment.detalle1,
    detalle2: payment.detalle2,
    quien: payment.quien,
    importe: wholeOf(payment.amount, payment),
    active: payment.active,
    plataforma_pago: payment.plataforma_pago,
    tags: payment.tags,
    cuenta_pagos: payment.cuenta_pagos,
    plan_total: payment.plan_total ?? '',
    repeat: repeatOf(payment),
    every_n: String(payment.every_n),
    unit: payment.unit,
    dates,
    ends_on: payment.ends_on ?? '',
  };
}

const ACCION = {
  income: 'Ingreso',
  expense: 'Gasto',
  invest: 'Inversión',
} as const;

/**
 * "Se repite": a new payment, filled in from an entry. It counts from the day of
 * the entry, which is its UTC day, as in the link that the server stores.
 */
export function formFromEntry(entry: Entry): PaymentFormData {
  const empty = formOf(null);
  const [date, otherDate] = empty.dates;
  const first = new Date(entry.fecha).toISOString().slice(0, 10);
  return followRhythm({
    ...empty,
    name: entry.que,
    accion: ACCION[flowOf(entry.accion)],
    tipo: entry.tipo,
    detalle1: entry.detalle1 ?? '',
    detalle2: entry.detalle2 ?? '',
    quien: entry.quien || 'Yo',
    importe: wholeOf(amountOf(entry), entry),
    plataforma_pago: entry.plataforma_pago || 'any',
    tags: entry.tags,
    dates: [{ ...date, first }, otherDate],
  });
}

/**
 * The form of "Se repite" after a change. "Próximo pago" is the first day of the
 * rhythm after the entry, until the owner types another one.
 */
export function followRhythm(form: PaymentFormData): PaymentFormData {
  const [date, otherDate] = form.dates;
  const { first, value } = date;
  const rhythm = readRhythm(form);
  if (!rhythm || first === null) return form;

  const from = first < FIRST_DAY ? FIRST_DAY : first;
  // The longest rhythm is 60 weeks or months.
  const to = `${String(Number(from.slice(0, 4)) + 6)}-12-31`;
  const shown =
    rhythmDays({ ...rhythm, first_dates: [first] }, from, to).find(
      (day) => day > first,
    ) ?? '';
  const untouched = value === date.shown;
  return {
    ...form,
    dates: [{ first, shown, value: untouched ? shown : value }, otherDate],
  };
}

/** The rhythm in the form. Null while the number of "Otro…" is none from 1 to 60. */
function readRhythm(
  form: PaymentFormData,
): Pick<Rhythm, 'every_n' | 'unit'> | null {
  if (form.repeat === 'year') return { every_n: 12, unit: 'month' };
  if (form.repeat !== 'other') return { every_n: 1, unit: 'month' };
  const every_n = Number(form.every_n);
  return Number.isInteger(every_n) && every_n >= 1 && every_n <= MAX_EVERY
    ? { every_n, unit: form.unit }
    : null;
}

/** The first dates to save, and what is wrong with each of them. */
function readDates(form: PaymentFormData, payment: PaymentRecord | null) {
  const rhythm = readRhythm(form);
  const fields = form.repeat === 'twice' ? form.dates : [form.dates[0]];
  // A new payment has a first date only from its entry, and any rhythm keeps it.
  const sameRhythm =
    payment === null ||
    (rhythm?.every_n === payment.every_n && rhythm.unit === payment.unit);
  const first_dates = firstDates(fields, sameRhythm);
  const stored = payment?.first_dates ?? fields.map(({ first }) => first ?? '');
  const kept = sameRhythm ? stored : [];
  const problems = first_dates.map((day) =>
    dateProblem(
      { every_n: 1, unit: 'month', first_dates: [day], ends_on: null },
      kept,
      null,
    ),
  );
  return { rhythm, fields, first_dates, problems };
}

/** What the form cannot send yet, as the sentence under each field. */
export interface FormProblems {
  importe?: string;
  tipo?: string;
  every_n?: string;
  dates: (string | undefined)[];
  ends_on?: string;
}

export function formProblems(
  form: PaymentFormData,
  payment: PaymentRecord | null,
): FormProblems {
  const { rhythm, first_dates, problems } = readDates(form, payment);
  // An old payment without a date may wait for it.
  const undated =
    payment?.first_dates.length === 0 && first_dates.every((day) => day === '');
  return {
    importe:
      readEuros(form.importe) > MAX_IMPORTE
        ? 'El importe es demasiado alto.'
        : undefined,
    tipo:
      form.tipo.trim().length > MAX_TIPO
        ? 'La categoría es demasiado larga.'
        : undefined,
    every_n: rhythm
      ? undefined
      : `Escribe un número del 1 al ${String(MAX_EVERY)}.`,
    dates: problems.map((problem) => {
      if (problem === null || undated) return undefined;
      return problem === 'missing' ? MISSING_DATE : DATE_OUT_OF_RANGE;
    }),
    ends_on:
      form.ends_on !== '' &&
      form.ends_on !== payment?.ends_on &&
      (form.ends_on < FIRST_DAY || form.ends_on > LAST_DAY)
        ? DATE_OUT_OF_RANGE
        : undefined,
  };
}

/** How many due dates a plan still has. No limit without a total. */
function paymentsLeft(
  form: PaymentFormData,
  payment: PaymentRecord | null,
): number {
  const total = form.cuenta_pagos ? readEuros(form.plan_total) : 0;
  const importe = readEuros(form.importe);
  if (!total || !importe) return Infinity;
  const left = total - (payment?.paid ?? 0);
  // In cents: 0,6 € less 0,3 € would make four parts of 0,1 €.
  const parts = Math.round(left * 100) / Math.round(importe * 100);
  return Math.max(0, Math.ceil(parts));
}

const SHOWN_DAYS = 3;
/** Three times the longest rhythm, 60 months, and the year that has begun. */
const YEARS_AHEAD = 16;

/** "Vendrá el 14 mar 2027, …". Null while the form does not say when. */
export function comingWords(
  form: PaymentFormData,
  payment: PaymentRecord | null,
): string | null {
  const { rhythm, fields, first_dates, problems } = readDates(form, payment);
  if (!rhythm || problems.some((problem) => problem !== null)) return null;

  const days = fields.flatMap(({ value }, index) => {
    if (value === '') return []; // It has ended.
    const schedule = {
      ...rhythm,
      first_dates: [first_dates[index]],
      active: true,
      starts_on: null,
      ends_on: form.ends_on || null,
    };
    const until = `${String(Number(value.slice(0, 4)) + YEARS_AHEAD)}-12-31`;
    return dueDates(schedule, value, until);
  });
  const coming = [...new Set(days)]
    .toSorted()
    .slice(0, paymentsLeft(form, payment));
  return comesOn(coming.slice(0, SHOWN_DAYS), coming.length > SHOWN_DAYS);
}

/**
 * Whether the date at `index` is the last day of a short month and counts from
 * such a day: then it comes on the 28th in March too.
 */
export function needsDay31(
  form: PaymentFormData,
  payment: PaymentRecord | null,
  index: number,
): boolean {
  const { rhythm, fields, first_dates, problems } = readDates(form, payment);
  const { value } = fields[index];
  if (
    rhythm?.unit !== 'month' ||
    rhythm.every_n >= 12 ||
    value === '' ||
    problems[index] !== null ||
    first_dates[index].endsWith('-31')
  ) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  return day < 31 && day === new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The owner's half, while the form holds a payment of the shared account. */
export function ownPart(form: PaymentFormData): number | null {
  const importe = readEuros(form.importe);
  return importe && isShared(form) ? storedOf(importe, form) : null;
}

/** What the form sends. Call it only without {@link formProblems}. */
export function inputOf(
  form: PaymentFormData,
  payment: PaymentRecord | null,
): PaymentInput {
  const { rhythm, first_dates } = readDates(form, payment);
  return {
    name: form.name,
    accion: form.accion,
    tipo: form.tipo,
    detalle1: form.detalle1,
    detalle2: form.detalle2,
    quien: form.quien,
    importe: readEuros(form.importe),
    active: form.active,
    plataforma_pago: form.plataforma_pago,
    tags: form.tags,
    cuenta_pagos: form.cuenta_pagos,
    plan_total: readEuros(form.plan_total) || null,
    every_n: rhythm?.every_n ?? 0,
    unit: rhythm?.unit ?? 'month',
    first_dates: first_dates.filter((day) => day !== ''),
    ends_on: form.ends_on || null,
  };
}
