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
  it('turns a pending capture of this user into a reviewed captura', async () => {
    query.mockResolvedValue({
      rows: [{ que: 'Mercadona', tipo: 'Hogar', plataforma_pago: 'Revolut' }],
    });
    await expect(promoteCapture('e-1', 'user-1')).resolves.toEqual({
      que: 'Mercadona',
      tipo: 'Hogar',
      plataforma_pago: 'Revolut',
    });
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).toContain("SET origen = 'captura'");
    expect(sql).toContain('user_id = $2');
    // Only captures still waiting: a reviewed one is never promoted again.
    expect(sql).toContain('origen LIKE $3');
    // A capture saved without its euros cannot be promoted.
    expect(sql).toContain('cantidad > 0');
    expect(params).toEqual(['e-1', 'user-1', 'captura\\_revisar%']);
  });

  it('answers null when there is nothing to promote', async () => {
    query.mockResolvedValue({ rows: [] });
    await expect(promoteCapture('e-1', 'user-1')).resolves.toBeNull();
  });
});
