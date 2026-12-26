/** @jest-environment node */

import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';

import { DELETE } from '@/app/api/safebox/movements/[id]/route';
import { POST } from '@/app/api/safebox/movements/route';
import { GET } from '@/app/api/safebox/route';
import {
  createSafeboxMovement,
  deleteSafeboxMovement,
  getSafebox,
} from '@/lib/safeboxActions';

// Automock rather than a factory: the real auth route imports next-auth's
// default export, and a partial factory would leave it undefined.
jest.mock('next-auth');
jest.mock('@/lib/safeboxActions', () => ({
  createSafeboxMovement: jest.fn(),
  deleteSafeboxMovement: jest.fn(),
  getSafebox: jest.fn(),
}));

const sessionMock = jest.mocked(getServerSession);
const createMock = jest.mocked(createSafeboxMovement);
const deleteMock = jest.mocked(deleteSafeboxMovement);
const readMock = jest.mocked(getSafebox);

const OWNER = { user: { id: 'user-1' } };
const WITHDRAWAL = {
  id: '0b7f7a52-6a53-4c55-9d3e-2f7f0c1f8a11',
  movementType: 'withdrawal',
  bills: { 500: 0, 200: 1, 100: 0, 50: 2 },
  note: 'a la cartera',
};

const post = async (body: unknown) =>
  await POST(
    new NextRequest('http://localhost:3000/api/safebox/movements', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );

const remove = async (id: string) =>
  await DELETE(
    new Request(`http://localhost:3000/api/safebox/movements/${id}`, {
      method: 'DELETE',
    }),
    { params: Promise.resolve({ id }) },
  );

beforeEach(() => {
  jest.clearAllMocks();
  sessionMock.mockResolvedValue(OWNER);
});

it('answers 401 without a session, and does nothing', async () => {
  sessionMock.mockResolvedValue(null);

  const answers = [await GET(), await post(WITHDRAWAL), await remove('m-1')];

  expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401]);
  for (const action of [readMock, createMock, deleteMock]) {
    expect(action).not.toHaveBeenCalled();
  }
});

it('gives the cash of the session user, with every row', async () => {
  const state = {
    amount: 50,
    bills: { 500: 0, 200: 0, 100: 0, 50: 1 },
    rows: [],
  };
  readMock.mockResolvedValue(state);

  const response = await GET();

  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual(state);
  expect(readMock).toHaveBeenCalledWith(OWNER);
});

describe('a save', () => {
  it('stores the movement for the session user, and answers with its id', async () => {
    createMock.mockResolvedValue({ ok: true, id: WITHDRAWAL.id });

    const response = await post(WITHDRAWAL);

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ id: WITHDRAWAL.id });
    expect(createMock).toHaveBeenCalledWith(WITHDRAWAL, OWNER);
  });

  it('answers 400 to a page of the version before, and stores nothing', async () => {
    const response = await post({
      movementType: 'deposit',
      amount: 50,
      movementDate: '2026-12-01T00:00:00.000Z',
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: 'Invalid movement data',
      details: [{ path: 'id' }, { path: 'bills' }],
    });
    expect(createMock).not.toHaveBeenCalled();
  });

  it.each([
    [
      200,
      'No hay tantos billetes de 200 € según lo anotado. Cuenta la caja antes de retirar.',
    ],
    [
      'total',
      'No hay tanto dinero según lo anotado. Cuenta la caja antes de retirar.',
    ],
  ] as const)(
    'answers 409 when it leaves less than zero (%s)',
    async (short, error) => {
      createMock.mockResolvedValue({ ok: false, short });

      const response = await post(WITHDRAWAL);

      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toEqual({
        error,
        reason: 'not-enough',
      });
    },
  );
});

describe('a delete', () => {
  it.each([
    ['deleted', 200, { deleted: true }],
    ['not-found', 404, { error: 'Movimiento no encontrado' }],
    [
      'not-enough',
      409,
      {
        error:
          'No se puede eliminar: el resto de movimientos no cuadraría. Cuenta la caja y vuelve a intentarlo.',
        reason: 'not-enough',
      },
    ],
  ] as const)('answers %s with %i', async (result, status, body) => {
    deleteMock.mockResolvedValue(result);

    const response = await remove('m-1');

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual(body);
    expect(deleteMock).toHaveBeenCalledWith('m-1', OWNER);
  });
});
