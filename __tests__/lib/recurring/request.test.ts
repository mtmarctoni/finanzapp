import {
  changedPaymentSchema,
  newPaymentSchema,
  paymentSchema,
} from '@/lib/recurring/request';

const OK = {
  name: 'Gimnasio',
  accion: 'Gasto',
  tipo: 'Salud',
  detalle1: '',
  detalle2: '',
  quien: 'Yo',
  importe: 35,
  active: true,
  plataforma_pago: 'Banco',
  tags: [],
  cuenta_pagos: false,
  plan_total: null,
  every_n: 1,
  unit: 'month',
  first_dates: ['2027-01-31'],
  ends_on: null,
};

const accepts = (fields: Record<string, unknown>) =>
  paymentSchema.safeParse({ ...OK, ...fields }).success;

it('takes a payment as the form sends it', () => {
  expect(paymentSchema.parse(OK)).toEqual(OK);
  expect(accepts({ first_dates: ['2027-01-02', '2027-01-16'] })).toBe(true);
  // An old payment without a date may stay so. The save decides it.
  expect(accepts({ first_dates: [] })).toBe(true);
});

it('takes an amount from one cent on, in cents', () => {
  expect(paymentSchema.parse({ ...OK, importe: 12.345 }).importe).toBe(12.35);
  expect(accepts({ importe: 0.01 })).toBe(true);
  expect(accepts({ importe: 9_999_999.99 })).toBe(true);
  expect(accepts({ importe: 0 })).toBe(false);
  expect(accepts({ importe: 10_000_000 })).toBe(false);
});

it.each([
  ['no name', { name: '  ' }],
  ['no category', { tipo: '' }],
  ['another kind', { accion: 'Regalo' }],
  ['a name that is too long', { name: 'a'.repeat(256) }],
  ['a category that is too long', { tipo: 'a'.repeat(101) }],
  ['a platform that is too long', { plataforma_pago: 'a'.repeat(51) }],
  ['every 0 months', { every_n: 0 }],
  ['every 61 months', { every_n: 61 }],
  ['every month and a half', { every_n: 1.5 }],
  ['a day that does not exist', { first_dates: ['2027-02-30'] }],
  ['an end that does not exist', { ends_on: '2027-02-30' }],
  [
    'two dates every 3 months',
    { every_n: 3, first_dates: ['2027-01-02', '2027-01-16'] },
  ],
  [
    'two dates every week',
    { unit: 'week', first_dates: ['2027-01-02', '2027-01-16'] },
  ],
  ['the same date twice', { first_dates: ['2027-01-02', '2027-01-02'] }],
  ['three dates', { first_dates: ['2027-01-02', '2027-01-12', '2027-01-22'] }],
])('refuses %s', (_name, fields) => {
  expect(accepts(fields)).toBe(false);
});

it('fills in who pays and the platform', () => {
  const filled = { quien: 'Yo', plataforma_pago: 'any' };
  const { quien: _quien, plataforma_pago: _platform, ...without } = OK;
  expect(paymentSchema.parse(without)).toMatchObject(filled);
  expect(
    paymentSchema.parse({ ...OK, quien: ' ', plataforma_pago: '' }),
  ).toMatchObject(filled);
});

it('keeps a total only for a payment that counts', () => {
  const total = (cuenta_pagos: boolean, plan_total: unknown) =>
    paymentSchema.parse({ ...OK, cuenta_pagos, plan_total }).plan_total;
  expect(total(true, 1200)).toBe(1200);
  expect(total(true, '1200,50')).toBe(1200.5);
  expect(total(true, '')).toBeNull();
  expect(total(true, -5)).toBeNull();
  expect(total(false, 1200)).toBeNull();
});

it('cleans the tags, and names the reason for one that is too long', () => {
  expect(
    paymentSchema.parse({ ...OK, tags: [' casa ', 'Casa', 7] }).tags,
  ).toEqual(['casa']);
  expect(paymentSchema.parse({ ...OK, tags: 'casa' }).tags).toEqual([]);
  const long = paymentSchema.safeParse({ ...OK, tags: ['a'.repeat(41)] });
  expect(long.error?.issues[0].message).toBe('Etiqueta demasiado larga');
});

it('takes an entry for a new payment, and asks for the id of an old one', () => {
  expect(newPaymentSchema.parse(OK).entry_id).toBeUndefined();
  expect(newPaymentSchema.parse({ ...OK, entry_id: 'e1' }).entry_id).toBe('e1');
  const id = '3f0c7a52-6d5b-4a51-9a53-0d6f0f1f2a10';
  expect(changedPaymentSchema.parse({ ...OK, id }).id).toBe(id);
  expect(changedPaymentSchema.safeParse(OK).success).toBe(false);
  expect(changedPaymentSchema.safeParse({ ...OK, id: '7' }).success).toBe(
    false,
  );
});
