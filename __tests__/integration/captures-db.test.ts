/**
 * @jest-environment node
 */
/**
 * Screenshot captures against a real Postgres, through the same Neon driver
 * and local proxy the app uses. Opt-in, and only ever against this machine:
 *
 *   CAPTURES_DB_TEST=1 pnpm exec jest __tests__/integration
 *
 * with POSTGRES_URL / POSTGRES_URL_NON_POOLING / LOCAL_NEON_PROXY_PORT
 * pointing at a throwaway local database (docs/local-database.md). Each run
 * uses a fresh random user id and deletes its rows afterwards. Only the model
 * is replaced; everything else, including the lock, is the real code.
 */
import { randomUUID } from 'node:crypto';

import { neonConfig } from '@neondatabase/serverless';
import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';

import { GET as analytics } from '@/app/api/analytics/route';
import { updateEntry } from '@/lib/actions';
import { parseOrigen } from '@/lib/captures/origen';
import { processCapture } from '@/lib/captures/process';
import { countPendingCaptures, listCaptures } from '@/lib/captures/repo';
import { withClient } from '@/lib/db';
import { isLocalConnectionString } from '@/lib/db-host.mjs';
import { configureLocalDatabase } from '@/lib/db-local';
import { promoteCapture, updateEntryById } from '@/lib/entries/repo';
import {
  normalizeFacts,
  readPaymentImage,
  type PaymentFacts,
} from '@/lib/receipts/extract';
import type { GuardedImage } from '@/lib/receipts/image';

jest.mock('next-auth');
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
// The server action reads the session cookie; outside a request it cannot.
jest.mock('@/lib/session', () => ({
  requireSessionUserId: jest.fn(async () => USER),
}));
jest.mock('@/lib/receipts/extract', () => ({
  ...jest.requireActual('@/lib/receipts/extract'),
  readPaymentImage: jest.fn(),
}));
/**
 * The real similar-entry query, followed by a pause that holds the race
 * window open: without the lock, every capture would finish its check before
 * any of them inserts, and all of them would be saved unflagged.
 */
jest.mock('@/lib/receipts/dedupe', () => {
  const actual = jest.requireActual('@/lib/receipts/dedupe');
  return {
    ...actual,
    findSimilarReceiptEntry: jest.fn(async (...args: unknown[]) => {
      const found = await actual.findSimilarReceiptEntry(...args);
      await new Promise((resolve) => setTimeout(resolve, 300));
      return found;
    }),
  };
});
jest.mock('@/lib/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

const url = process.env.POSTGRES_URL_NON_POOLING ?? process.env.POSTGRES_URL;
const enabled =
  process.env.CAPTURES_DB_TEST === '1' &&
  url !== undefined &&
  isLocalConnectionString(url);
const describeDb = enabled ? describe : describe.skip;

const readMock = readPaymentImage as jest.MockedFunction<
  typeof readPaymentImage
>;
const sessionMock = getServerSession as jest.MockedFunction<
  typeof getServerSession
>;

const USER = `capture-it-${randomUUID()}`;
const NOW = new Date('2026-12-06T13:40:00Z');

const FACTS: PaymentFacts = {
  documento: 'movimiento',
  movimiento_destacado: false,
  comercio: 'Mercadona',
  cantidad: 43.2,
  signo: '-',
  moneda: 'EUR',
  cantidad_eur: 43.2,
  fecha: '2026-12-06',
  hora: '14:32',
  direccion: 'gasto',
  banco: 'Revolut',
  plataforma_pago: '',
  tipo: 'Supermercado',
  detalle1: '',
  confianza: 0.95,
};

function image(seed: string): GuardedImage {
  const bytes = Buffer.from(seed);
  return {
    bytes,
    mediaType: 'image/png',
    contentHash: randomUUID().replace(/-/g, '').padEnd(64, '0'),
    byteLength: bytes.length,
  };
}

/** The model read, slowed down so concurrent captures overlap. */
function readAs(facts: PaymentFacts, delayMs = 50) {
  readMock.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return {
      success: true,
      facts: normalizeFacts(facts),
      raw: facts,
      provider: 'test',
      model: 'test',
    };
  });
}

async function rows() {
  return withClient(async (client) => {
    const result = await client.query(
      `SELECT id, cantidad, origen, detalle2
         FROM finance_entries WHERE user_id = $1 ORDER BY created_at`,
      [USER],
    );
    return result.rows as {
      id: string;
      cantidad: string;
      origen: string;
      detalle2: string | null;
    }[];
  });
}

async function cleanUp() {
  await withClient(async (client) => {
    await client.query('DELETE FROM finance_entries WHERE user_id = $1', [
      USER,
    ]);
    await client.query('DELETE FROM merchants WHERE user_id = $1', [USER]);
    await client.query('DELETE FROM categories WHERE user_id = $1', [USER]);
  });
}

describeDb('captures on a real database', () => {
  beforeAll(() => {
    configureLocalDatabase(url);
    // Node's own WebSocket; jest's node environment does not expose it.
    neonConfig.webSocketConstructor ??= globalThis.WebSocket;
  });

  afterEach(cleanUp);

  it('flags the second of two different screenshots of one payment sent together', async () => {
    readAs(FACTS);
    const outcomes = await Promise.all(
      ['first', 'second', 'third'].map(async (seed) =>
        processCapture({ userId: USER, image: image(seed), now: NOW }),
      ),
    );

    const statuses = outcomes.map((outcome) => outcome.status).sort();
    expect(statuses).toEqual(['needs_review', 'needs_review', 'saved']);
    const stored = await rows();
    expect(stored).toHaveLength(3);
    const states = stored.map((row) => parseOrigen(row.origen));
    expect(states.filter((state) => state.kind === 'reviewed')).toHaveLength(1);
    expect(
      states.filter(
        (state) =>
          state.kind === 'pending' && state.reasons.includes('duplicado'),
      ),
    ).toHaveLength(2);
  });

  it('answers duplicate for the same image sent twice at once', async () => {
    readAs(FACTS);
    const same = image('same');
    const outcomes = await Promise.all([
      processCapture({ userId: USER, image: same, now: NOW }),
      processCapture({ userId: USER, image: same, now: NOW }),
    ]);
    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual([
      'duplicate',
      'saved',
    ]);
    expect(await rows()).toHaveLength(1);
  });

  it('keeps an unconverted payment at 0 € until the owner enters the euros', async () => {
    readAs({ ...FACTS, moneda: 'JPY', cantidad: 1500, cantidad_eur: 0 });
    const outcome = await processCapture({
      userId: USER,
      image: image('yen'),
      now: NOW,
    });
    expect(outcome.status).toBe('needs_review');

    const [row] = await rows();
    expect(Number(row.cantidad)).toBe(0);
    expect(row.detalle2).toBe('Importe original: 1.500,00 JPY');
    expect(parseOrigen(row.origen)).toEqual({
      kind: 'pending',
      reasons: ['moneda'],
    });

    // It is listed and counted as pending.
    const { pending } = await listCaptures(USER);
    expect(pending.map((entry) => entry.id)).toEqual([row.id]);
    expect(await countPendingCaptures(USER)).toBe(1);

    // Sums are untouched and it stays out of the per-merchant statistics.
    sessionMock.mockResolvedValue({ user: { id: USER } } as never);
    const response = await analytics(
      new NextRequest('http://localhost/api/analytics'),
    );
    const body = await response.json();
    expect(body.categoryStats).toEqual([]);

    // Confirming it as it is is refused.
    expect(await promoteCapture(row.id, USER)).toBeNull();
    expect(await countPendingCaptures(USER)).toBe(1);

    // After the euros are entered, it can be confirmed.
    await updateEntryById(
      row.id,
      {
        fecha: '2026-12-06T13:32:00.000Z',
        tipo: 'Supermercado',
        accion: 'Gasto',
        que: 'Mercadona',
        plataforma_pago: 'Revolut',
        cantidad: 9.3,
        detalle1: '',
        detalle2: row.detalle2 ?? '',
        quien: 'Yo',
      },
      USER,
    );
    expect(await promoteCapture(row.id, USER)).toMatchObject({
      que: 'Mercadona',
    });
    const [after] = await rows();
    expect(after.origen).toBe('captura');
    expect(Number(after.cantidad)).toBe(9.3);
  });

  it('puts a payment at 00:30 Madrid on the first of a month in that month', async () => {
    readAs({ ...FACTS, fecha: '2026-12-01', hora: '00:30' });
    const outcome = await processCapture({
      userId: USER,
      image: image('midnight'),
      now: new Date('2026-12-01T00:05:00Z'),
    });
    expect(outcome.status).toBe('saved');

    const { recent } = await listCaptures(USER);
    expect(new Date(recent[0].fecha).toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );

    sessionMock.mockResolvedValue({ user: { id: USER } } as never);
    const response = await analytics(
      new NextRequest('http://localhost/api/analytics?groupBy=month'),
    );
    const { temporalData } = (await response.json()) as {
      temporalData: { period: string; total: string }[];
    };
    expect(temporalData).toHaveLength(1);
    expect(temporalData[0].period).toMatch(/^2026-12-01T00:00:00/);
  });

  it('teaches the merchant memory once, however often the capture is edited', async () => {
    readAs({ ...FACTS, confianza: 0.4 });
    const outcome = await processCapture({
      userId: USER,
      image: image('edit-twice'),
      now: NOW,
    });
    expect(outcome.status).toBe('needs_review');
    const [row] = await rows();

    sessionMock.mockResolvedValue({ user: { id: USER } } as never);
    const edit = {
      fecha: '2026-12-06T13:32:00.000Z',
      tipo: 'Supermercado',
      accion: 'Gasto',
      que: 'Mercadona',
      plataforma_pago: 'Revolut',
      cantidad: 43.2,
      detalle1: '',
      detalle2: '',
      quien: 'Yo',
    };
    await updateEntry(row.id, edit);
    await updateEntry(row.id, { ...edit, detalle1: 'Compra semanal' });
    await updateEntry(row.id, { ...edit, detalle1: 'Compra de la semana' });

    const confirmed = await withClient(async (client) => {
      const result = await client.query(
        'SELECT veces_confirmado FROM merchants WHERE user_id = $1',
        [USER],
      );
      return result.rows.map((merchant) => Number(merchant.veces_confirmado));
    });
    expect(confirmed).toEqual([1]);
    expect((await rows())[0].origen).toBe('captura');
  });
});
