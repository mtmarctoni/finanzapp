/** @jest-environment node */

import { getServerSession } from 'next-auth';

import { DELETE, GET, POST, PUT } from '@/app/api/recurring/route';
import { countedEntries } from '@/lib/entries/payments';
import { madridToday } from '@/lib/receipts/madrid-date';
import {
  createPayment,
  deletePayment,
  listPayments,
  updatePayment,
} from '@/lib/recurring/repo';
import { ensureCategory } from '@/lib/server-data';

// Automock, not a hand-written factory: `next-auth`'s barrel also exports
// `default`, and a partial factory would leave the real auth route, which
// imports that default, without one. There is no `^@/app/*` entry in
// `jest.config.mjs`, so `@/app/api/auth/[...nextauth]/route` cannot be mocked
// by path at all; the real `authOptions` object is harmless here.
jest.mock('next-auth');
jest.mock('@/lib/recurring/repo', () => ({
  listPayments: jest.fn(),
  createPayment: jest.fn(),
  updatePayment: jest.fn(),
  deletePayment: jest.fn(),
}));
jest.mock('@/lib/entries/payments', () => ({ countedEntries: jest.fn() }));
jest.mock('@/lib/server-data', () => ({ ensureCategory: jest.fn() }));

const sessionMock = jest.mocked(getServerSession);
const listMock = jest.mocked(listPayments);
const countedMock = jest.mocked(countedEntries);
const createMock = jest.mocked(createPayment);
const updateMock = jest.mocked(updatePayment);
const deleteMock = jest.mocked(deletePayment);
const categoryMock = jest.mocked(ensureCategory);

const ID = '3f2b8c1e-5d4a-4b6f-9e7d-1a2b3c4d5e6f';

function request(method: string, body: unknown) {
  return new Request('http://localhost/api/recurring', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const PAYMENT = {
  name: 'Alquiler',
  accion: 'Gasto',
  tipo: 'Vivienda',
  detalle1: '',
  detalle2: '',
  quien: 'Yo',
  importe: 850,
  active: true,
  plataforma_pago: 'Transferencia',
  tags: [],
  cuenta_pagos: false,
  plan_total: null,
  every_n: 1,
  unit: 'month',
  first_dates: ['2027-01-01'],
  ends_on: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  sessionMock.mockResolvedValue({ user: { id: 'user-1' } });
  createMock.mockResolvedValue({ id: ID });
  updateMock.mockResolvedValue({ id: ID });
  deleteMock.mockResolvedValue(true);
});

it.each([
  ['GET', async () => await GET()],
  ['POST', async () => await POST(request('POST', PAYMENT))],
  ['PUT', async () => await PUT(request('PUT', { ...PAYMENT, id: ID }))],
  ['DELETE', async () => await DELETE(request('DELETE', { id: ID }))],
])('%s refuses a visitor who is not signed in', async (_method, call) => {
  sessionMock.mockResolvedValue(null);

  expect((await call()).status).toBe(401);
  for (const mock of [listMock, createMock, updateMock, deleteMock]) {
    expect(mock).not.toHaveBeenCalled();
  }
});

it('takes the user from the session and never from the body', async () => {
  const forged = { ...PAYMENT, user_id: 'other' };
  await POST(request('POST', forged));
  await PUT(request('PUT', { ...forged, id: ID }));
  await DELETE(request('DELETE', { id: ID, user_id: 'other' }));

  expect(createMock).toHaveBeenCalledWith(PAYMENT, 'user-1');
  expect(updateMock).toHaveBeenCalledWith(
    ID,
    expect.objectContaining(PAYMENT),
    'user-1',
    madridToday(),
  );
  expect(deleteMock).toHaveBeenCalledWith(ID, 'user-1');
  expect(JSON.stringify(createMock.mock.calls)).not.toContain('other');
  expect(JSON.stringify(updateMock.mock.calls)).not.toContain('other');
});

it('names the reason for a tag that is too long', async () => {
  const res = await POST(
    request('POST', { ...PAYMENT, tags: ['x'.repeat(41)] }),
  );

  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: 'Etiqueta demasiado larga' });
  expect(createMock).not.toHaveBeenCalled();
});

it('passes on why a payment cannot be stored', async () => {
  const error =
    'Ya está guardado hasta el 20 ene 2027. Elige un día posterior.';
  updateMock.mockResolvedValue({ error, status: 422 });
  const res = await PUT(request('PUT', { ...PAYMENT, id: ID }));

  expect(res.status).toBe(422);
  expect(await res.json()).toEqual({ error });
  expect(categoryMock).not.toHaveBeenCalled();
});

it('answers 404 for a payment that is not there', async () => {
  deleteMock.mockResolvedValue(false);

  const res = await DELETE(request('DELETE', { id: ID }));
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: 'Este pago ya no existe.' });
});

it('gives each payment with its next date and what it has counted', async () => {
  listMock.mockResolvedValue([
    {
      ...PAYMENT,
      id: ID,
      accion: 'Gasto',
      unit: 'month',
      amount: 100,
      cuenta_pagos: true,
      plan_total: 250,
      first_dates: ['2027-01-07'],
      starts_on: null,
      refused_entries: [],
      lines: [{ due_date: '2027-01-07', entry_id: 'e1', found: false }],
    },
  ]);
  countedMock.mockResolvedValue(
    new Map([[ID, [{ id: 'e1', dia: '2027-01-07', whole: 100 }]]]),
  );

  const [record] = await (await GET()).json();
  expect(listMock).toHaveBeenCalledWith('user-1');
  expect(countedMock).toHaveBeenCalledWith('user-1');
  expect(record).toMatchObject({
    id: ID,
    paid: 100,
    next_dates: ['2027-02-07'],
    last_date: '2027-03-07',
  });
  expect(record).not.toHaveProperty('lines');
});

it.each([
  ['POST', POST, PAYMENT],
  ['PUT', PUT, { ...PAYMENT, id: ID }],
])(
  '%s offers a new category from now on, and is saved without it',
  async (method, call, body) => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    categoryMock.mockRejectedValue(new Error('no table'));
    const res = await call(request(method, body));

    expect(categoryMock).toHaveBeenCalledWith('user-1', 'Vivienda');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: ID });
  },
);

it.each([
  ['POST', POST],
  ['PUT', PUT],
  ['DELETE', DELETE],
])('%s answers 400 for a body that is not JSON', async (method, call) => {
  expect((await call(request(method, 'not json'))).status).toBe(400);
});

it('answers 400 without a name, and for a change without an id', async () => {
  const { name: _name, ...nameless } = PAYMENT;
  const res = await POST(request('POST', nameless));
  expect(res.status).toBe(400);
  expect((await res.json()).error).toBe('Todos los campos son requeridos');

  expect((await PUT(request('PUT', PAYMENT))).status).toBe(400);
  expect(createMock).not.toHaveBeenCalled();
  expect(updateMock).not.toHaveBeenCalled();
});

it('answers 500 when the database fails', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  deleteMock.mockRejectedValue(new Error('connection reset'));

  expect((await DELETE(request('DELETE', { id: ID }))).status).toBe(500);
});
