/**
 * @jest-environment node
 */

import { getServerSession } from 'next-auth';
import { revalidatePath } from 'next/cache';
import { NextRequest } from 'next/server';

import { DELETE } from '@/app/api/entries/route';
import { deleteEntriesByIds } from '@/lib/entries/repo';

jest.mock('next-auth', () => ({
  __esModule: true,
  default: jest.fn(() => ({ handlers: {}, auth: jest.fn() })),
  getServerSession: jest.fn(),
}));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
jest.mock('@/lib/entries/repo', () => ({
  findEntries: jest.fn(),
  deleteEntriesByIds: jest.fn(),
}));

const sessionMock = getServerSession as jest.MockedFunction<
  typeof getServerSession
>;
const deleteMock = deleteEntriesByIds as jest.MockedFunction<
  typeof deleteEntriesByIds
>;

async function call(body: unknown) {
  return await DELETE(
    new NextRequest('http://localhost:3000/api/entries', {
      method: 'DELETE',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  sessionMock.mockResolvedValue({ user: { id: 'user-1' } });
  deleteMock.mockResolvedValue(undefined);
});

describe('DELETE /api/entries', () => {
  it('returns 401 without a session and deletes nothing', async () => {
    sessionMock.mockResolvedValue(null);

    const response = await call({ ids: ['e-1'] });

    expect(response.status).toBe(401);
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it('deletes the given ids, scoped to the signed-in user', async () => {
    const response = await call({ ids: ['e-1', 'e-2'] });

    expect(response.status).toBe(200);
    expect(deleteMock).toHaveBeenCalledWith(['e-1', 'e-2'], 'user-1', {
      via: 'app',
    });
    expect(revalidatePath).toHaveBeenCalledWith('/');
  });

  it.each([
    ['no ids', { ids: [] }],
    ['ids that are not strings', { ids: [1, 2] }],
    ['a body that is not JSON', 'not json'],
  ])('returns 400 for %s', async (_name, body) => {
    const response = await call(body);

    expect(response.status).toBe(400);
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it('returns 500 when the delete fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    deleteMock.mockRejectedValue(new Error('db down'));

    const response = await call({ ids: ['e-1'] });

    expect(response.status).toBe(500);
  });
});
