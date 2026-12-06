/** @jest-environment node */

import { getServerSession } from 'next-auth';

import { GET } from '@/app/api/captures/pending/route';
import { countPendingCaptures } from '@/lib/captures/repo';

// Bare automock, as in __tests__/api/parse-receipt.test.ts: the auth route
// module must load for real because this route imports `authOptions` from it.
jest.mock('next-auth');
jest.mock('@/lib/captures/repo', () => ({ countPendingCaptures: jest.fn() }));

const sessionMock = getServerSession as jest.MockedFunction<
  typeof getServerSession
>;
const countMock = countPendingCaptures as jest.MockedFunction<
  typeof countPendingCaptures
>;

beforeEach(() => {
  jest.clearAllMocks();
  sessionMock.mockResolvedValue({ user: { id: 'user-1' } } as never);
});

describe('GET /api/captures/pending', () => {
  it('counts the session user captures waiting for review', async () => {
    countMock.mockResolvedValue(3);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ pending: 3 });
    expect(countMock).toHaveBeenCalledWith('user-1');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('refuses a caller without a session', async () => {
    sessionMock.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(401);
    expect(countMock).not.toHaveBeenCalled();
  });

  it('answers 500 with no count when the count fails', async () => {
    countMock.mockRejectedValue(new Error('db down'));
    const res = await GET();
    expect(res.status).toBe(500);
    expect(await res.json()).not.toHaveProperty('pending');
  });
});
