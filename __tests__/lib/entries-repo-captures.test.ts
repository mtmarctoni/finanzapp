/** @jest-environment node */

import { createClient } from '@vercel/postgres';

import { promoteCapture } from '@/lib/entries/repo';

jest.mock('@vercel/postgres');

const mockedCreateClient = createClient as jest.MockedFunction<
  typeof createClient
>;
const query = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  mockedCreateClient.mockReturnValue({
    connect: jest.fn(),
    sql: jest.fn(),
    query,
    end: jest.fn(),
  } as unknown as ReturnType<typeof createClient>);
});

describe('promoteCapture', () => {
  it('confirms a pending entry of this user and keeps its source', async () => {
    query.mockResolvedValue({ rows: [{ id: 'e-1' }] });
    await expect(promoteCapture('e-1', 'user-1', { via: 'app' })).resolves.toBe(
      true,
    );
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).toContain("SET origen = split_part(b.origen, '_revisar', 1)");
    expect(sql).toContain('user_id = $2');
    // Only captures still waiting: a reviewed one is never promoted again.
    expect(sql).toContain('origen LIKE $3');
    // A capture saved without its euros cannot be promoted.
    expect(sql).toContain('cantidad > 0');
    expect(params.slice(0, 3)).toEqual(['e-1', 'user-1', '%\\_revisar%']);
  });

  it('answers false when there is nothing to promote', async () => {
    query.mockResolvedValue({ rows: [] });
    await expect(promoteCapture('e-1', 'user-1', { via: 'app' })).resolves.toBe(
      false,
    );
  });
});
