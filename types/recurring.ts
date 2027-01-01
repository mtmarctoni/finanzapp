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

/** One due date of a month, as Mes shows it. */
export interface MonthRow {
  record_id: string;
  due_date: string;
  /** found: in Registros, without a link. saved: with a link. skipped: "este mes no". */
  state: 'open' | 'found' | 'saved' | 'skipped';
  /** From the entry when there is one, else from the payment. So are the next four. */
  name: string;
  accion: PaymentRecord['accion'];
  tipo: string;
  plataforma_pago: string;
  /** On the shared account: the owner pays the half of `importe`. */
  shared: boolean;
  /** The whole payment. In an open row: what the app proposes. */
  importe: number;
  /** Open, and its day is over. */
  late: boolean;
  /** With "Contar pagos": which payment it is, and what is left of the plan after it. */
  plan: { numero: number; left: number | null } | null;
  /** `was_there`: it was in Registros before "Guardar". */
  entry: { id: string; dia: string; was_there: boolean } | null;
  /** In an open row: the entry that "No es este" refused. */
  refused: { id: string; dia: string } | null;
}

export interface Month {
  /** 2027-01 */
  mes: string;
  /** Only a month that has begun can be saved. */
  begun: boolean;
  rows: MonthRow[];
  /** The month before, when something is open there. */
  before: { mes: string; missing: number; unconfirmed: number } | null;
  payments: PaymentRecord[];
}

/** What "Guardar" sends. Its zod schema, as those of the next two, is in lib/recurring/request.ts. */
export interface SaveRequest {
  mes: string;
  /** The ticked rows. `seen` is what the app proposed, `importe` what stands in the field. */
  rows: {
    record_id: string;
    due_date: string;
    seen: number;
    importe: number;
  }[];
  /** The entries that were already there. */
  found: { record_id: string; due_date: string; entry_id: string }[];
}

/** What "Deshacer" sends: the entries that a save made, and those that it only linked. */
export interface UndoRequest {
  entries: string[];
  found: string[];
}

/** "Este mes no", "Sí viene", "No es este" and "Sí es este". */
export type RowRequest =
  | { action: 'skip' | 'unskip'; record_id: string; due_date: string }
  | { action: 'refuse' | 'accept'; record_id: string; entry_id: string };

export interface SavedMonth {
  saved: number;
  confirmed: number;
  /** Whole payments. */
  new_amounts: { name: string; importe: number }[];
  undo: UndoRequest;
}
