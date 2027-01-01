/** @jest-environment node */

import { getServerSession } from 'next-auth';

import { GET } from '@/app/api/recurring/month/route';

// Automock, not a hand-written factory: see route.test.ts in this folder.
jest.mock('next-auth');
const mockQuery = jest.fn();
jest.mock('@/lib/db', () => ({
  withPool: async (run: (pool: unknown) => unknown) =>
    await run({ query: mockQuery }),
}));

const sessionMock = jest.mocked(getServerSession);

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: new Date('2027-01-05T12:00:00Z') });
  sessionMock.mockResolvedValue({ user: { id: 'user-1' } });
  mockQuery.mockResolvedValue({ rows: [] });
});
afterEach(() => jest.useRealTimers());

const get = async (query = '') =>
  await GET(new Request(`http://localhost/api/recurring/month${query}`));

describe('GET /api/recurring/month', () => {
  it('opens February at 00:30 on 1 February in Madrid', async () => {
    jest.setSystemTime(new Date('2027-01-31T23:30:00Z'));
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ mes: '2027-02', begun: true });
  });

  it('opens the month of the address, for the user of the session', async () => {
    const res = await get('?mes=2027-03');
    expect(await res.json()).toMatchObject({ mes: '2027-03', begun: false });
    expect(mockQuery).toHaveBeenCalled();
    for (const [, params] of mockQuery.mock.calls) {
      expect(params[0]).toBe('user-1');
    }
  });

  it('refuses a visitor who is not signed in', async () => {
    sessionMock.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('answers 500 when the month cannot be read', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockQuery.mockRejectedValue(new Error('down'));
    const res = await get();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: 'No se ha podido cargar el mes.',
    });
    error.mockRestore();
  });
});
