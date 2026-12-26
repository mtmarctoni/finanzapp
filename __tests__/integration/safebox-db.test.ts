/**
 * @jest-environment node
 */
/**
 * The cash box against a real Postgres, through the same Neon driver and local
 * proxy the app uses. Opt-in, and only ever against this machine:
 *
 *   SAFEBOX_DB_TEST=1 pnpm exec jest __tests__/integration/safebox-db.test.ts
 *
 * with POSTGRES_URL and POSTGRES_URL_NON_POOLING (both required, both local)
 * and LOCAL_NEON_PROXY_PORT pointing at a throwaway local database
 * (docs/local-database.md). Each run uses a fresh random user id and deletes
 * its rows afterwards. Nothing is replaced: this is the real code.
 */
import { randomUUID } from 'node:crypto';

import { neonConfig } from '@neondatabase/serverless';

import { getPool, withClient } from '@/lib/db';
import { isLocalConnectionString } from '@/lib/db-host.mjs';
import { configureLocalDatabase } from '@/lib/db-local';
import { NO_BILLS } from '@/lib/safebox/bills';
import {
  deleteMovement,
  insertMovement,
  readSafebox,
} from '@/lib/safebox/movements';
import { countResult, type StoredRow } from '@/lib/safebox/replay';
import type { Bills, NewSafeboxMovement } from '@/types/finance';

import { BOX, count, OLD } from '../safebox/rows';

jest.setTimeout(20_000);

/*
 * Both variables must be set and local: `withClient` connects through one
 * and the app's pool through the other, so one local and one remote would
 * split the test across two databases and write to the remote one.
 */
const pooled = process.env.POSTGRES_URL;
const url = process.env.POSTGRES_URL_NON_POOLING;
const enabled =
  process.env.SAFEBOX_DB_TEST === '1' &&
  pooled !== undefined &&
  url !== undefined &&
  isLocalConnectionString(pooled) &&
  isLocalConnectionString(url);
const describeDb = enabled ? describe : describe.skip;

const USER = `safebox-it-${randomUUID()}`;
const DAY = 86_400_000;

/** Saves through the app. Without a date it is now. */
async function save(
  movementType: NewSafeboxMovement['movementType'],
  bills: Partial<Bills>,
  movementDate?: string,
) {
  return await insertMovement(
    {
      id: randomUUID(),
      movementType,
      bills: { ...NO_BILLS, ...bills },
      movementDate,
    },
    USER,
  );
}

/** Saves, and gives the id. */
async function saved(...args: Parameters<typeof save>): Promise<string> {
  const result = await save(...args);
  if (!result.ok) throw new Error(`refused, short of ${result.short}`);
  return result.id;
}

const read = async () => await readSafebox(USER);

/** The kinds, newest first, and how each count went. */
async function history() {
  const { rows } = await read();
  return rows.map((row) =>
    row.movementType === 'count' ? countResult(row) : row.movementType,
  );
}

/** Rows with a date of their own, as plain SQL. */
async function store(
  rows: Pick<StoredRow, 'movementType' | 'amount' | 'bills' | 'movementDate'>[],
) {
  await withClient(async (client) => {
    for (const { movementType, amount, bills, movementDate } of rows) {
      await client.query(
        `INSERT INTO safebox_movements (
           user_id, movement_type, amount, movement_date,
           bills_500, bills_200, bills_100, bills_50
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          USER,
          movementType,
          amount,
          movementDate,
          bills?.[500] ?? null,
          bills?.[200] ?? null,
          bills?.[100] ?? null,
          bills?.[50] ?? null,
        ],
      );
    }
  });
}

describeDb('the cash box on a real database', () => {
  beforeAll(() => {
    configureLocalDatabase(url);
    // Node's own WebSocket; jest's node environment does not expose it.
    neonConfig.webSocketConstructor ??= globalThis.WebSocket;
  });

  afterEach(async () => {
    await withClient(async (client) => {
      await client.query('DELETE FROM safebox_movements WHERE user_id = $1', [
        USER,
      ]);
    });
  });

  // An idle connection keeps Jest from ending.
  afterAll(async () => {
    await getPool().end();
  });

  it('starts with nothing', async () => {
    expect(await read()).toEqual({ amount: 0, bills: null, rows: [] });
  });

  it('gives back what was saved', async () => {
    const start = Date.now();
    const id = await saved('count', { 200: 2, 50: 1 });
    await insertMovement(
      {
        id: randomUUID(),
        movementType: 'deposit',
        bills: { ...NO_BILLS, 100: 1 },
        note: 'cajero',
      },
      USER,
    );

    const { amount, bills, rows } = await read();
    expect({ amount, bills }).toEqual({
      amount: 550,
      bills: { 500: 0, 200: 2, 100: 1, 50: 1 },
    });
    expect(rows).toEqual([
      expect.objectContaining({
        movementType: 'deposit',
        amount: 100,
        bills: { 500: 0, 200: 0, 100: 1, 50: 0 },
        note: 'cajero',
        balanceAfter: 550,
      }),
      expect.objectContaining({
        id,
        movementType: 'count',
        amount: 450,
        note: null,
        difference: null,
      }),
    ]);
    // Without a date it is now. The database has a clock of its own.
    const age = Math.abs(Date.parse(rows[1].movementDate) - start);
    expect(age).toBeLessThan(60_000);
  });

  it('keeps one row, as it was sent last, when a save is sent again', async () => {
    await store(BOX.slice(0, 3));
    const send = async (id: string, input: Partial<NewSafeboxMovement>) =>
      await insertMovement(
        { id, movementType: 'count', bills: NO_BILLS, ...input },
        USER,
      );
    const lost = randomUUID();
    const bills = { ...NO_BILLS, 200: 3, 100: 1, 50: 1 };
    await send(lost, { bills });
    expect(await send(lost, { bills })).toEqual({ ok: true, id: lost });
    // The second one does not match the first one.
    expect(await history()).toEqual([
      'differs',
      'withdrawal',
      'deposit',
      'start',
    ]);

    const corrected = randomUUID();
    await send(corrected, {
      movementType: 'deposit',
      bills: { ...NO_BILLS, 100: 1 },
      note: 'a',
    });
    const last = {
      movementType: 'withdrawal',
      bills: { ...NO_BILLS, 200: 1 },
      note: 'b',
      movementDate: '2026-12-20T11:00:00.000Z',
    } as const;
    await send(corrected, last);
    const { amount, rows } = await read();
    expect(amount).toBe(750);
    expect(rows).toHaveLength(5);
    expect(rows[1]).toMatchObject({ id: corrected, amount: 200, ...last });
  });

  it('makes a count match when the forgotten withdrawal is added', async () => {
    await store(BOX);
    expect(await history()).toEqual([
      'differs',
      'withdrawal',
      'deposit',
      'start',
    ]);
    expect((await read()).amount).toBe(750);

    await saved('withdrawal', { 50: 1 }, '2026-12-20T11:00:00.000Z');

    expect(await history()).toEqual([
      'match',
      'withdrawal',
      'withdrawal',
      'deposit',
      'start',
    ]);
    expect((await read()).amount).toBe(750);
  });

  it('refuses more bills than there are, and saves nothing', async () => {
    await saved('count', { 500: 1, 200: 1 });
    const before = await read();

    expect(await save('withdrawal', { 200: 2 })).toEqual({
      ok: false,
      short: 200,
    });
    expect(await read()).toEqual(before);

    await saved('withdrawal', { 200: 1 });
    expect((await read()).amount).toBe(500);
  });

  it('counts an empty box, and has nothing to take out of it', async () => {
    await saved('count', {});
    expect(await read()).toMatchObject({ amount: 0, bills: NO_BILLS });
    expect(await save('withdrawal', { 50: 1 })).toEqual({
      ok: false,
      short: 50,
    });
  });

  it('takes a withdrawal from before the last count, whatever it leaves', async () => {
    await saved('count', { 50: 1 });
    await saved(
      'withdrawal',
      { 500: 3 },
      new Date(Date.now() - DAY).toISOString(),
    );
    expect(await read()).toMatchObject({
      amount: 50,
      bills: { ...NO_BILLS, 50: 1 },
    });
  });

  it.each([
    // The browser gets 10:00:00.123 of both.
    '2026-12-20T10:00:00.123001Z',
    '2026-12-20T10:00:00.123999Z',
  ])(
    'keeps a movement on its side of a count at %s, one millisecond away',
    async (movementDate) => {
      await store([{ ...count('20', { 50: 4 }), movementDate }]);
      const at = Date.parse((await read()).rows[0].movementDate);

      await saved('withdrawal', { 50: 2 }, new Date(at - 1).toISOString());
      expect((await read()).amount).toBe(200);
      await saved('withdrawal', { 50: 1 }, new Date(at + 1).toISOString());

      const { amount, rows } = await read();
      expect(amount).toBe(150);
      expect(rows.map((row) => row.amount)).toEqual([50, 200, 100]);
    },
  );

  it('deletes a wrong count', async () => {
    await saved('count', { 50: 4 });
    await saved('withdrawal', { 50: 1 });
    const wrong = await saved('count', { 50: 1 });
    expect((await read()).amount).toBe(50);

    expect(await deleteMovement(wrong, USER)).toBe('deleted');

    expect((await read()).amount).toBe(150);
    expect(await history()).toEqual(['withdrawal', 'start']);
  });

  it('refuses a delete that leaves too little, and takes it after a new count', async () => {
    await saved('count', { 200: 1 });
    const deposit = await saved('deposit', { 50: 2 });
    await saved('withdrawal', { 50: 2 });
    const before = await read();

    expect(await deleteMovement(deposit, USER)).toBe('not-enough');
    expect(await read()).toEqual(before);

    await saved('count', { 200: 1 });
    expect(await deleteMovement(deposit, USER)).toBe('deleted');
    expect((await read()).amount).toBe(200);
  });

  it('goes on from rows of the version before', async () => {
    const midnight = { ...OLD[1], movementDate: '2026-12-02T00:00:00.000Z' };
    await store([OLD[0], midnight, OLD[2]]);
    expect(await read()).toMatchObject({ amount: 800, bills: null });
    expect((await read()).rows.map((row) => row.amount)).toEqual([
      -0.25, 30.25, 830.5,
    ]);

    await saved('withdrawal', { 50: 1 });
    expect(await read()).toMatchObject({ amount: 750, bills: null });
    expect(await save('withdrawal', { 500: 2 })).toEqual({
      ok: false,
      short: 'total',
    });

    await saved('count', { 500: 1, 200: 1 });
    const { amount, rows } = await read();
    expect(amount).toBe(700);
    expect(rows[0].difference).toEqual({ amount: -50, bills: null });
  });

  it.each([
    ['a count without bills', 'bills', 'count', 0, null],
    ['three of four values', 'bills', 'deposit', 50, { 50: 1 }],
    ['a wrong sum', 'bills', 'deposit', 100, { ...NO_BILLS, 50: 1 }],
    [
      'less than no bills',
      'bills',
      'deposit',
      50,
      { ...NO_BILLS, 100: 1, 50: -1 },
    ],
    ['a deposit of nothing', 'amount', 'deposit', 0, NO_BILLS],
    ['an unknown kind', 'type', 'loan', 50, { ...NO_BILLS, 50: 1 }],
  ])(
    'the table refuses %s',
    async (_name, check, movementType, amount, bills) => {
      await expect(
        store([
          {
            movementType,
            amount,
            bills,
            movementDate: '2026-12-20T10:00:00Z',
          } as StoredRow,
        ]),
      ).rejects.toMatchObject({
        constraint: `safebox_movements_${check}_check`,
      });
    },
  );

  it('never touches the rows of another user', async () => {
    const id = await saved('count', { 50: 1 });
    const other = `safebox-it-${randomUUID()}`;

    const before = await read();

    expect((await readSafebox(other)).rows).toEqual([]);
    expect(await deleteMovement(id, other)).toBe('not-found');
    await expect(
      insertMovement({ id, movementType: 'count', bills: NO_BILLS }, other),
    ).rejects.toThrow('This id belongs to another user');
    expect(await read()).toEqual(before);
    expect(await deleteMovement(randomUUID(), USER)).toBe('not-found');
  });
});
