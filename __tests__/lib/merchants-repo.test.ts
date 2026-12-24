/** @jest-environment node */

import { withClient } from '@/lib/db';
import { recordMerchantSeen } from '@/lib/merchants/repo';

jest.mock('@/lib/db', () => ({ withClient: jest.fn() }));

const withClientMock = withClient as jest.MockedFunction<typeof withClient>;

function mockWrite() {
  const sql = jest.fn().mockResolvedValue({ rows: [{ id: 'm-1' }] });
  withClientMock.mockImplementation(async (fn) => await fn({ sql } as never));
  return sql;
}

/** The statement as one string, and the values bound to it. */
function statement(sql: jest.Mock): { text: string; values: unknown[] } {
  const [strings, ...values] = sql.mock.calls[0] ?? [];
  return { text: (strings as string[]).join('?'), values };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('recordMerchantSeen', () => {
  it('counts one more sighting of the printed name and returns its id', async () => {
    const sql = mockWrite();
    await expect(
      recordMerchantSeen('user-1', 'MERCADONA S.A. 1234'),
    ).resolves.toBe('m-1');
    const { text, values } = statement(sql);
    expect(text).toContain('ON CONFLICT (user_id, normalized_name)');
    expect(text).toContain('veces_visto = merchants.veces_visto + 1');
    expect(values).toEqual(['user-1', 'MERCADONA S.A. 1234', 'mercadona']);
  });

  it('writes no category and no platform', async () => {
    const sql = mockWrite();
    await recordMerchantSeen('user-1', 'Mercadona');
    expect(statement(sql).text).not.toMatch(/tipo|plataforma_pago/);
  });

  it('cuts a name that is too long for the column', async () => {
    const sql = mockWrite();
    await recordMerchantSeen('user-1', 'a'.repeat(300));
    expect(statement(sql).values[1]).toHaveLength(255);
  });

  it('refuses a name with nothing to recognise it by', async () => {
    const sql = mockWrite();
    await expect(recordMerchantSeen('user-1', '24/7')).rejects.toThrow(
      'Merchant name is required',
    );
    expect(sql).not.toHaveBeenCalled();
  });
});
