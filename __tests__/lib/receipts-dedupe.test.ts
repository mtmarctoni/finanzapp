/** @jest-environment node */

import { withPool } from '@/lib/db';
import {
  findEntryByContentHash,
  findSimilarReceiptEntry,
  receiptMatchScore,
  type ExistingEntrySummary,
  type ReceiptCandidate,
} from '@/lib/receipts/dedupe';

jest.mock('@/lib/db', () => ({ withPool: jest.fn() }));

const withPoolMock = withPool as jest.MockedFunction<typeof withPool>;

function mockRead(rows: unknown[]) {
  const query = jest.fn().mockResolvedValue({ rows, rowCount: rows.length });
  withPoolMock.mockImplementation(async (fn) => await fn({ query } as never));
  return query;
}

const CANDIDATE: ReceiptCandidate = {
  fecha: '2026-09-26',
  hora: 12,
  minuto: 30,
  comercios: ['MERCADONA S.A. 1234'],
  cantidad: 43.2,
  plataforma_pago: 'Visa',
};

function entry(
  overrides: Partial<ExistingEntrySummary> = {},
): ExistingEntrySummary {
  return {
    id: 'e-1',
    fecha: '2026-09-26',
    tipo: 'Supermercado',
    accion: 'Gasto',
    que: 'Mercadona',
    plataforma_pago: 'Visa',
    cantidad: 43.2,
    detalle1: 'Leche',
    detalle2: null,
    quien: 'Yo',
    ...overrides,
  };
}

const matches = (...args: Parameters<typeof receiptMatchScore>) =>
  receiptMatchScore(...args) !== null;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('receiptMatchScore', () => {
  // Review Focus #2
  it('matches the same purchase', () => {
    expect(matches(CANDIDATE, entry())).toBe(true);
  });

  it('matches when the merchant is spelled differently on the ticket', () => {
    expect(matches(CANDIDATE, entry({ que: 'MERCADONA*DON' }))).toBe(true);
  });

  it('matches across one day, to absorb the local/UTC date difference', () => {
    expect(matches(CANDIDATE, entry({ fecha: '2026-09-27' }))).toBe(true);
  });

  it('tolerates a one-cent rounding difference', () => {
    expect(
      matches({ ...CANDIDATE, cantidad: 43.2 }, entry({ cantidad: 43.21 })),
    ).toBe(true);
  });

  it('reads an entry on the shared account as twice its stored half', () => {
    expect(
      matches(
        CANDIDATE,
        entry({ cantidad: 21.6, plataforma_pago: 'Joyntlanda' }),
      ),
    ).toBe(true);
    expect(
      matches(
        CANDIDATE,
        entry({ cantidad: 21.6, detalle1: 'Cena joyntlanda' }),
      ),
    ).toBe(true);
  });

  it('does not take a half on another platform for the whole payment', () => {
    expect(matches(CANDIDATE, entry({ cantidad: 21.6 }))).toBe(false);
  });

  it('accepts the amount as the driver returns it, a string', () => {
    expect(matches(CANDIDATE, entry({ cantidad: '43.20' as never }))).toBe(
      true,
    );
  });

  it('rejects a different amount at the same shop', () => {
    expect(matches(CANDIDATE, entry({ cantidad: 18.55 }))).toBe(false);
  });

  it('rejects the same amount at a different shop', () => {
    expect(matches(CANDIDATE, entry({ que: 'Lidl' }))).toBe(false);
  });

  it('rejects the same shop and amount two days apart', () => {
    expect(matches(CANDIDATE, entry({ fecha: '2026-09-28' }))).toBe(false);
  });

  it('skips only the days for an entry that is right for its due date', () => {
    const late = { fecha: '2026-09-22' };
    expect(receiptMatchScore(CANDIDATE, entry(late), true)).not.toBeNull();
    expect(
      receiptMatchScore(CANDIDATE, entry({ ...late, cantidad: 45 }), true),
    ).toBeNull();
    expect(
      receiptMatchScore(CANDIDATE, entry({ ...late, que: 'Lidl' }), true),
    ).toBeNull();
  });

  it('rejects a malformed candidate date instead of matching everything', () => {
    expect(
      matches(
        { ...CANDIDATE, fecha: 'no-date' },
        entry({ fecha: 'also-not-a-date' }),
      ),
    ).toBe(false);
  });
});

describe('receiptMatchScore: which names count', () => {
  const FILED: ReceiptCandidate = {
    ...CANDIDATE,
    comercios: ['MKTPLACE 0412 AVDA DIAGONAL', 'Mercadona'],
  };

  it('finds the shop in Comercio when Qué says something else', () => {
    expect(
      matches(CANDIDATE, entry({ que: 'Supermercado', detalle2: 'Mercadona' })),
    ).toBe(true);
  });

  it('compares the shop it is filed under as well as the printed name', () => {
    const typed = entry({ que: 'Supermercado', detalle2: 'Mercadona' });
    expect(matches(FILED, typed)).toBe(true);
    expect(matches({ ...FILED, comercios: [FILED.comercios[0]] }, typed)).toBe(
      false,
    );
  });

  it('ignores a Comercio that holds one of the app notes', () => {
    expect(
      matches(
        { ...CANDIDATE, comercios: ['Importe original'] },
        entry({ que: 'Lidl', detalle2: 'Importe original: 12,00 USD' }),
      ),
    ).toBe(false);
  });

  const SCREENSHOT = { ...CANDIDATE, que: 'Panadería' };

  it('matches the same Qué on an entry that names no shop', () => {
    expect(receiptMatchScore(SCREENSHOT, entry({ que: ' panaderia ' }))).toBe(
      0,
    );
    expect(
      matches(SCREENSHOT, entry({ que: 'panaderia', detalle2: '12' })),
    ).toBe(true);
  });

  it('does not match on Qué when the entry names another shop', () => {
    expect(
      matches(
        SCREENSHOT,
        entry({ que: 'Panadería', detalle2: 'Frutería Paco' }),
      ),
    ).toBe(false);
  });

  it('needs a name to match a ticket photo, which gives no Qué', () => {
    expect(matches(CANDIDATE, entry({ que: 'Panadería' }))).toBe(false);
  });

  it('never matches on an empty Qué or a name of only digits', () => {
    expect(
      matches(
        { ...CANDIDATE, comercios: ['24/7'], que: '' },
        entry({ que: '' }),
      ),
    ).toBe(false);
  });
});

describe('receiptMatchScore: a purchase that was said', () => {
  const SPOKEN = {
    ...CANDIDATE,
    comercios: ['Mercadona'],
    maxDayDifference: 0,
  };

  it('leaves the same coffee of yesterday alone when only the same day counts', () => {
    expect(matches(SPOKEN, entry({ fecha: '2026-09-25' }))).toBe(false);
    expect(matches(SPOKEN, entry())).toBe(true);
  });

  it('compares Qué when the purchase names no shop', () => {
    const parking = { ...SPOKEN, comercios: [], que: 'Parking', cantidad: 5 };
    expect(
      matches(
        parking,
        entry({ que: 'Parking', detalle2: 'Garaje Centro', cantidad: 5 }),
      ),
    ).toBe(true);
  });

  it('does not compare Qué when both name a shop', () => {
    expect(
      matches(
        { ...SPOKEN, comercios: ['Bar Luna'], que: 'Bares' },
        entry({ que: 'Bares', detalle2: 'Bar Sol Rojo' }),
      ),
    ).toBe(false);
  });
});

describe('findEntryByContentHash', () => {
  it('returns null when nothing matches', async () => {
    mockRead([]);
    await expect(
      findEntryByContentHash('a'.repeat(64), 'user-1'),
    ).resolves.toBeNull();
  });

  it('scopes the lookup to the user and the hash', async () => {
    const query = mockRead([entry()]);
    const found = await findEntryByContentHash('a'.repeat(64), 'user-1');

    expect(found?.id).toBe('e-1');
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).toContain('user_id = $1');
    expect(sql).toContain('content_hash = $2');
    expect(params).toEqual(['user-1', 'a'.repeat(64)]);
  });

  // `pg` returns a timestamptz as a `Date`, so selecting the column raw would
  // put a Date in a field this module types as `YYYY-MM-DD`.
  it('formats the day in SQL instead of casting the row', () => {
    const query = mockRead([entry()]);
    void findEntryByContentHash('a'.repeat(64), 'user-1');
    const [sql] = query.mock.calls[0] ?? [];
    expect(sql).toContain("to_char(fecha AT TIME ZONE 'UTC', 'YYYY-MM-DD')");
  });
});

describe('findSimilarReceiptEntry', () => {
  it('returns null when the window holds nothing', async () => {
    mockRead([]);
    await expect(
      findSimilarReceiptEntry(CANDIDATE, 'user-1'),
    ).resolves.toBeNull();
  });

  it('returns the best-scoring match, not the first row', async () => {
    mockRead([
      entry({ id: 'e-weak', que: 'Lidl' }),
      entry({ id: 'e-strong', que: 'Mercadona S.A.' }),
      entry({ id: 'e-exact', que: 'Mercadona' }),
    ]);
    const found = await findSimilarReceiptEntry(CANDIDATE, 'user-1');
    expect(found?.entry.id).toBe('e-strong');
    expect(found?.score).toBeGreaterThan(0.5);
  });

  it('returns null when the rows in the window are all different purchases', async () => {
    mockRead([entry({ id: 'e-1', que: 'Lidl', cantidad: 12 })]);
    await expect(
      findSimilarReceiptEntry(CANDIDATE, 'user-1'),
    ).resolves.toBeNull();
  });

  it('prefers a match by name over one by Qué alone', async () => {
    mockRead([
      entry({ id: 'e-que', que: 'Supermercado' }),
      entry({ id: 'e-name', que: 'Comida', detalle2: 'Mercadona' }),
    ]);
    const found = await findSimilarReceiptEntry(
      { ...CANDIDATE, que: 'Supermercado' },
      'user-1',
    );
    expect(found?.entry.id).toBe('e-name');
  });

  it('asks only for the user own expenses around that date', async () => {
    const query = mockRead([]);
    await findSimilarReceiptEntry(CANDIDATE, 'user-1');
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).toContain('user_id = $1');
    expect(sql).toContain('accion = $3');
    expect(params?.[2]).toBe('Gasto');
    // Whole days, so midnight of the day before is in the window.
    expect(sql).toContain('fecha >= ($2::date - 1)');
    expect(sql).toContain('fecha < ($2::date + 2)');
    expect(params?.[1]).toBe('2026-09-26');
  });

  it('keeps one day for a photo, also for an entry of Recurrentes', async () => {
    const query = mockRead([entry({ fecha: '2026-09-22' })]);
    await expect(
      findSimilarReceiptEntry(CANDIDATE, 'user-1'),
    ).resolves.toBeNull();
    // No payment is read.
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0]).not.toContain('recurring_');
    expect(query.mock.calls[0]?.[1]?.[5]).toEqual([]);
  });

  it('narrows by amount in SQL and applies no row limit before the match test', async () => {
    const query = mockRead([]);
    await findSimilarReceiptEntry(CANDIDATE, 'user-1');
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).toContain('ABS(cantidad - $4::numeric) <= $5::numeric');
    // A stored half on the shared account is also a candidate.
    expect(sql).toContain('ABS(cantidad * 2 - $4::numeric) <= $5::numeric');
    expect(sql).not.toMatch(/LIMIT/i);
    expect(params?.[3]).toBe(43.2);
    expect(params?.[4]).toBeCloseTo(0.011);
  });

  it('compares a refund only with other incoming money', async () => {
    const query = mockRead([]);
    await findSimilarReceiptEntry(CANDIDATE, 'user-1', 'Ingreso');
    const [, params] = query.mock.calls[0] ?? [];
    expect(params?.[2]).toBe('Ingreso');
  });
});
