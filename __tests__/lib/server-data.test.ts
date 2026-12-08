import { type Session } from 'next-auth';

import { getPool } from '@/lib/db';
import {
  getEntryById,
  getFormOptions,
  getSummaryStats,
} from '@/lib/server-data';

jest.mock('@/lib/db', () => ({
  getPool: jest.fn(() => ({
    query: jest.fn().mockRejectedValue(new Error('Database unavailable')),
  })),
}));

describe('getSummaryStats database-error fallback', () => {
  it('returns a complete stats shape including incomeBreakdown when queries fail', async () => {
    const session = { user: { id: 'user-1' } } as unknown as Session;

    const result = await getSummaryStats(undefined, session);

    expect(result.totalIncome).toBe(0);
    expect(result.expenseBreakdown).toEqual({
      total: 0,
      categories: [],
      averageMonthly: 0,
      hasMore: false,
    });
    expect(result.incomeBreakdown).toEqual({
      total: 0,
      categories: [],
      averageMonthly: 0,
      hasMore: false,
    });
  });
});

describe('getFormOptions', () => {
  const session = { user: { id: 'user-1' } } as unknown as Session;
  const query = jest.fn();

  beforeEach(() => {
    query.mockReset();
    jest
      .mocked(getPool)
      .mockReturnValue({ query } as unknown as ReturnType<typeof getPool>);
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('TRIM(detalle2) AS value')) {
        return { rows: [{ value: 'Mercadona' }, { value: 'Repsol' }] };
      }
      if (sql.includes('unnest(tags)')) {
        return { rows: [{ tag: 'viaje' }, { tag: 'coche' }] };
      }
      if (sql.includes('dato_unidad AS value')) {
        return { rows: [{ value: 'km' }, { value: 'L' }] };
      }
      return { rows: [] };
    });
  });

  it('offers merchants, tags and units, most used first', async () => {
    const options = await getFormOptions(session);

    expect(options.comercio).toEqual(['Mercadona', 'Repsol']);
    expect(options.tags).toEqual(['viaje', 'coche']);
    expect(options.dato_unidad).toEqual(['km', 'L']);
  });

  it('leaves out merchants that are only a number', async () => {
    await getFormOptions(session);

    const comercioSql = (query.mock.calls as [string][])
      .map(([sql]) => sql)
      .find((sql) => sql.includes('TRIM(detalle2) AS value'));
    expect(comercioSql).toContain(
      "TRIM(detalle2) !~ '^-?[0-9]+([.,][0-9]+)?$'",
    );
    expect(comercioSql).toMatch(/ORDER BY count DESC/);
  });

  it('scopes every options query to the signed-in user', async () => {
    await getFormOptions(session);

    for (const [, params] of query.mock.calls as [string, unknown[]][]) {
      expect(params).toEqual(['user-1']);
    }
  });
});

describe('getEntryById', () => {
  it('loads the tags and the dato the edit form saves back', async () => {
    const session = { user: { id: 'user-1' } } as unknown as Session;
    const query = jest.fn(async () => ({
      rows: [
        { id: 'e-1', tags: ['GSX'], dato_valor: '172', dato_unidad: 'km' },
      ],
    }));
    jest
      .mocked(getPool)
      .mockReturnValue({ query } as unknown as ReturnType<typeof getPool>);

    await getEntryById('e-1', session);

    const sql = (query.mock.calls[0] as unknown as [string])[0];
    expect(sql).toMatch(/\btags\b/);
    expect(sql).toMatch(/\bdato_valor\b/);
    expect(sql).toMatch(/\bdato_unidad\b/);
  });
});
