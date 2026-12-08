import { type RecurringRecord } from '@/types/finance';

export interface GenerateError {
  error: string;
  details?: string;
}

export type FilterState = 'all' | 'active' | 'inactive';
export type SortState = 'name' | 'amount' | 'day';

export type RecurringFormData = {
  name: string;
  accion: '' | RecurringRecord['accion'];
  tipo: string;
  detalle1: string;
  detalle2: string;
  quien: string;
  amount: string;
  frequency: RecurringRecord['frequency'];
  active: boolean;
  dia: number;
  plataforma_pago: string;
  tags: string[];
  cuenta_pagos: boolean;
  /** Euros as typed; blank when the plan has no known end. */
  plan_total: string;
};

export const INITIAL_RECURRING_FORM: RecurringFormData = {
  name: '',
  accion: 'Gasto',
  tipo: '',
  detalle1: '',
  detalle2: '',
  quien: 'Yo',
  amount: '',
  frequency: 'monthly',
  active: true,
  dia: 1,
  plataforma_pago: 'any',
  tags: [],
  cuenta_pagos: false,
  plan_total: '',
};
