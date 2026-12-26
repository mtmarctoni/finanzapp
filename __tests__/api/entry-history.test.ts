/** @jest-environment node */

import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';

import { GET } from '@/app/api/entries/[id]/history/route';
import { getEntryHistory } from '@/lib/data';
import { withPool } from '@/lib/db';

// Automock rather than a factory: the real auth route imports next-auth's
// default export, and a partial factory would leave it undefined.
jest.mock('next-auth');
jest.mock('@/lib/db', () => ({ withPool: jest.fn() }));

const sessionMock = getServerSession as jest.MockedFunction<
  typeof getServerSession
>;
const withPoolMock = withPool as jest.MockedFunction<typeof withPool>;
const queryMock = jest.fn();

async function call(id: string) {
  return await GET(
    new NextRequest(`http://localhost:3000/api/entries/${id}/history`),
    { params: Promise.resolve({ id }) },
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  withPoolMock.mockImplementation(
    async (run) => await run({ query: queryMock } as never),
  );
  sessionMock.mockResolvedValue({ user: { id: 'user-1' } });
});

describe('GET /api/entries/[id]/history', () => {
  it('returns 401 without a session and never queries', async () => {
    sessionMock.mockResolvedValue(null);

    const response = await call('e-1');

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("returns 404 for another user's entry", async () => {
    queryMock.mockResolvedValue({ rows: [] });

    const response = await call('someone-elses-entry');

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Entry not found' });
    const [, values] = queryMock.mock.calls[0] as [string, unknown[]];
    expect(values).toEqual(['someone-elses-entry', 'user-1']);
  });

  it('gives the lines without the id of the key, and is not stored', async () => {
    queryMock.mockResolvedValue({
      rows: [
        {
          entry_created_at: new Date('2026-12-26T12:05:00Z'),
          id: '7',
          created_at: new Date('2026-12-26T12:05:00Z'),
          action: 'created',
          via: 'agent',
          actor_name: 'Atlas',
          api_key_id: 'key-1',
          before: null,
          after: { cantidad: 15 },
          sent: '{"importe":15}',
        },
      ],
    });

    const response = await call('e-1');

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      created_at: '2026-12-26T12:05:00.000Z',
      lines: [
        {
          id: '7',
          created_at: '2026-12-26T12:05:00.000Z',
          action: 'created',
          via: 'agent',
          actor_name: 'Atlas',
          before: null,
          after: { cantidad: 15 },
          sent: '{"importe":15}',
        },
      ],
    });
  });

  it('hides the text of a database error', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    queryMock.mockRejectedValue(new Error('relation does not exist'));

    const response = await call('e-1');

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Failed to fetch history' });
    log.mockRestore();
  });
});

describe('getEntryHistory', () => {
  const fetchMock = jest.spyOn(globalThis, 'fetch');

  afterAll(() => {
    fetchMock.mockRestore();
  });

  it('asks for the entry and takes no stored answer', async () => {
    const history = { created_at: null, lines: [] };
    fetchMock.mockResolvedValue(Response.json(history));

    expect(await getEntryHistory('e-1')).toEqual(history);
    expect(fetchMock).toHaveBeenCalledWith('/api/entries/e-1/history', {
      cache: 'no-store',
    });
  });

  it('throws when the answer is not ok', async () => {
    fetchMock.mockResolvedValue(Response.json({}, { status: 500 }));

    await expect(getEntryHistory('e-1')).rejects.toThrow('API error: 500');
  });
});
