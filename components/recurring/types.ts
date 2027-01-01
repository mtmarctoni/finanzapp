import type { DateField, Unit } from '@/lib/recurring/rhythm';
import type { PaymentInput } from '@/types/recurring';

export type FilterState = 'all' | 'active' | 'inactive';
export type SortState = 'name' | 'amount' | 'date';

/** The choices of "Se repite": Cada mes, 2 veces al mes, Cada año and Otro… */
export type Repeat = 'month' | 'twice' | 'year' | 'other';

/** What stands in the form of a payment. */
export type PaymentFormData = Pick<
  PaymentInput,
  | 'name'
  | 'accion'
  | 'tipo'
  | 'detalle1'
  | 'detalle2'
  | 'quien'
  | 'active'
  | 'plataforma_pago'
  | 'tags'
  | 'cuenta_pagos'
> & {
  /** Euros, the whole payment: a stored number, or the text as typed. */
  importe: number | string;
  /** Euros too; blank when the plan has no known end. */
  plan_total: number | string;
  repeat: Repeat;
  /** The number and the unit of "Otro…". */
  every_n: string;
  unit: Unit;
  /** "Próximo pago", and "Y el otro" of "2 veces al mes". */
  dates: [DateField, DateField];
  /** '' when it has no end. */
  ends_on: string;
};
