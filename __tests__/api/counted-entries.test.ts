/**
 * @jest-environment node
 */
/**
 * Every statistics query filters with the one shared predicate, and nothing
 * else filters on the amount. The predicate's behaviour on real rows is
 * pinned in `__tests__/integration/captures-db.test.ts`.
 */

import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';

import { GET as analytics } from '@/app/api/analytics/route';
import { GET as stats } from '@/app/api/stats/route';
import { COUNTED_ENTRY_SQL } from '@/lib/captures/origen';
import { getPool } from '@/lib/db';
import { getSummaryStats } from '@/lib/server-data';

// Automock, as in parse-receipt.test.ts: the auth route needs the default.
jest.mock('next-auth');
jest.mock('@/lib/db', () => ({ getPool: jest.fn() }));

const sql: string[] = [];

beforeEach(() => {
  sql.length = 0;
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'u-1' } });
  (getPool as jest.Mock).mockReturnValue({
    query: jest.fn(async (text: string) => {
      sql.push(text);
      return { rows: [{ total: 0, count: 0 }] };
    }),
  });
});

function entryQueries() {
  return sql.filter((text) => text.includes('FROM finance_entries'));
}

describe('statistics leave out only pending captures at 0 €', () => {
  it.each([
    [
      'analytics',
      async () =>
        await analytics(new NextRequest('http://localhost/api/analytics')),
    ],
    ['stats', async () => await stats()],
    [
      'summary',
      async () =>
        await getSummaryStats(undefined, { user: { id: 'u-1' } } as never),
    ],
  ])('%s', async (_name, run) => {
    await run();
    const queries = entryQueries();
    expect(queries.length).toBeGreaterThan(0);
    for (const text of queries) {
      expect(text).toContain(COUNTED_ENTRY_SQL);
      // The old, broader filter dropped manual rows at 0 too.
      expect(text.replace(COUNTED_ENTRY_SQL, '')).not.toMatch(
        /cantidad\s*<>\s*0/,
      );
    }
  });

  it('lets every origen but a pending capture through', () => {
    expect(COUNTED_ENTRY_SQL).toBe(
      "(cantidad <> 0 OR COALESCE(origen, '') NOT LIKE 'captura\\_revisar%')",
    );
  });
});
