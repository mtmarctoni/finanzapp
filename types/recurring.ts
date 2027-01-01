/**
 * What the server and the screens of Recurrentes send each other.
 *
 * `importe` is always the whole payment. `amount` is what an entry gets: on the
 * shared account the owner's half.
 */

/** A payment as the screens get it. */
export interface PaymentRecord {
  id: string;
  name: string;
  accion: 'Ingreso' | 'Gasto' | 'Inversión';
  tipo: string;
  detalle1: string;
  detalle2: string;
  quien: string;
  tags: string[];
  plataforma_pago: string;
  /** What an entry gets: on the shared account the owner's half. */
  amount: number;
  cuenta_pagos: boolean;
  /** Null without a known end, and always when `cuenta_pagos` is off. */
  plan_total: number | null;
  every_n: number;
  unit: 'week' | 'month';
  /** One date, or two for "2 veces al mes". None: nobody has said when it comes. */
  first_dates: readonly string[];
  active: boolean;
  starts_on: string | null;
  ends_on: string | null;
  /** For each first date its first due date that is open; null when none comes any more. */
  next_dates: (string | null)[];
  /** The last day, when it has an end or its plan has a total. */
  last_date: string | null;
  /** The last due date that is saved or skipped. */
  saved_until: string | null;
  /** What "Contar pagos" has counted so far, in whole payments. 0 when it does not count. */
  paid: number;
  /** The owner's part of all due dates of the next 12 months, this month included. */
  year_total: number;
}

/** A payment as the form sends it. */
export interface PaymentInput {
  name: string;
  accion: 'Ingreso' | 'Gasto' | 'Inversión';
  tipo: string;
  detalle1: string;
  detalle2: string;
  quien: string;
  /** The whole payment, also on the shared account. */
  importe: number;
  active: boolean;
  plataforma_pago: string;
  tags: string[];
  cuenta_pagos: boolean;
  plan_total: number | null;
  every_n: number;
  unit: 'week' | 'month';
  first_dates: string[];
  ends_on: string | null;
}
