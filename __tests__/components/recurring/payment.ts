import type { PaymentRecord } from '@/types/recurring';

/** An invented payment as the API gives it: 10 € each month, on day 7. */
export function payment(overrides: Partial<PaymentRecord> = {}): PaymentRecord {
  return {
    id: 'r1',
    name: 'Gimnasio',
    accion: 'Gasto',
    tipo: 'Ocio',
    detalle1: '',
    detalle2: '',
    quien: 'Yo',
    tags: [],
    plataforma_pago: 'Tarjeta',
    amount: 10,
    cuenta_pagos: false,
    plan_total: null,
    every_n: 1,
    unit: 'month',
    first_dates: ['2027-01-07'],
    active: true,
    starts_on: null,
    ends_on: null,
    next_dates: ['2027-01-07'],
    last_date: null,
    saved_until: null,
    paid: 0,
    year_total: 120,
    ...overrides,
  };
}
