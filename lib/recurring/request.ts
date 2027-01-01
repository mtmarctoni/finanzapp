import { z } from 'zod';

import { toCents } from '@/lib/entries/payment-label';
import { normalizeTags } from '@/lib/entries/tags';
import { isCalendarDate } from '@/lib/receipts/madrid-date';
import { MAX_EVERY } from '@/lib/recurring/rhythm';
import type { PaymentInput } from '@/types/recurring';

/**
 * What a request may say about a payment. Whether its dates and its name can be
 * saved depends on what is stored: `lib/recurring/repo.ts` says that.
 */

const REQUIRED = 'Todos los campos son requeridos';

const day = z.string().refine(isCalendarDate);

/** A text that gets `fallback` when it is left out or empty. */
const textOr = (fallback: string, max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((text) => (text?.length ? text : fallback));

/** Tags that are not a list count as none, and what is not a text is dropped. */
const tags = z.unknown().transform((raw, ctx) => {
  const texts = Array.isArray(raw)
    ? raw.filter((tag): tag is string => typeof tag === 'string')
    : [];
  try {
    return normalizeTags(texts);
  } catch (error) {
    ctx.addIssue({
      code: 'custom',
      message: error instanceof Error ? error.message : 'Invalid tags',
    });
    return z.NEVER;
  }
});

/** A total that is blank or not a positive number is no total. */
const planTotal = z.unknown().transform((raw) => {
  const text =
    typeof raw === 'number' || typeof raw === 'string'
      ? String(raw).trim().replace(',', '.')
      : '';
  const total = Number(text);
  return Number.isFinite(total) && total > 0 ? total : null;
});

const fields = {
  name: z.string(REQUIRED).trim().min(1, REQUIRED).max(255),
  accion: z.enum(['Ingreso', 'Gasto', 'Inversión'], REQUIRED),
  tipo: z.string(REQUIRED).trim().min(1, REQUIRED).max(100),
  detalle1: z.string().max(255),
  detalle2: z.string().max(255),
  quien: textOr('Yo', 255),
  importe: z.number(REQUIRED).min(0.01).max(9_999_999.99).transform(toCents),
  active: z.boolean(),
  plataforma_pago: textOr('any', 50),
  tags,
  cuenta_pagos: z.unknown().transform((counts) => counts === true),
  plan_total: planTotal,
  every_n: z.int().min(1).max(MAX_EVERY),
  unit: z.enum(['week', 'month']),
  first_dates: z
    .array(day)
    .max(2)
    .refine((days) => new Set(days).size === days.length, {
      error: 'Elige dos días distintos del mes.',
    }),
  ends_on: day.nullable(),
};

/** Two dates are "2 veces al mes", and no other rhythm has them. */
const datesFitRhythm = (payment: PaymentInput) =>
  payment.first_dates.length < 2 ||
  (payment.every_n === 1 && payment.unit === 'month');

/** Only a payment that counts has a total. */
const withoutIdleTotal = <T extends PaymentInput>(payment: T): T => ({
  ...payment,
  plan_total: payment.cuenta_pagos ? payment.plan_total : null,
});

export const paymentSchema: z.ZodType<PaymentInput> = z
  .object(fields)
  .refine(datesFitRhythm, { path: ['first_dates'] })
  .transform(withoutIdleTotal);

/** With the entry that "Se repite" was pressed in. */
export const newPaymentSchema = z
  .object({ ...fields, entry_id: z.string().min(1).max(255).optional() })
  .refine(datesFitRhythm, { path: ['first_dates'] })
  .transform(withoutIdleTotal);

export const changedPaymentSchema = z
  .object({ ...fields, id: z.uuid() })
  .refine(datesFitRhythm, { path: ['first_dates'] })
  .transform(withoutIdleTotal);
