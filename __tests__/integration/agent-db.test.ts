/**
 * @jest-environment node
 */
/**
 * Entries from an agent against a real Postgres, through the same Neon driver
 * and local proxy the app uses. Opt-in, and only ever against this machine:
 *
 *   AGENT_DB_TEST=1 pnpm exec jest __tests__/integration/agent-db.test.ts
 *
 * with POSTGRES_URL and POSTGRES_URL_NON_POOLING (both required, both local)
 * and LOCAL_NEON_PROXY_PORT pointing at a throwaway local database (docs/local-database.md). Each run
 * uses a fresh random user id and deletes its rows afterwards. Only the image
 * model is replaced; everything else, including the lock, is the real code.
 */
import { randomUUID } from 'node:crypto';

import { neonConfig } from '@neondatabase/serverless';
import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';

import { GET as analytics } from '@/app/api/analytics/route';
import { GET as stats } from '@/app/api/stats/route';
import { toAgentEntry } from '@/lib/agent/entry';
import { loadGuide } from '@/lib/agent/lists';
import { readStoredEntry } from '@/lib/agent/repo';
import { saveForAgent, type SaveOutcome } from '@/lib/agent/save';
import { agentEntrySchema, guideSchema } from '@/lib/agent/schema';
import { parseOrigen } from '@/lib/captures/origen';
import { processCapture } from '@/lib/captures/process';
import { countPendingCaptures, listCaptures } from '@/lib/captures/repo';
import { STANDARD_CATEGORIES } from '@/lib/categories';
import { withClient } from '@/lib/db';
import { isLocalConnectionString } from '@/lib/db-host.mjs';
import { configureLocalDatabase } from '@/lib/db-local';
import {
  noteRefusedTry,
  promoteCapture,
  updateEntryById,
  type EntryInput,
} from '@/lib/entries/repo';
import { findSimilarReceiptEntry } from '@/lib/receipts/dedupe';
import {
  normalizeFacts,
  readPaymentImage,
  type PaymentFacts,
} from '@/lib/receipts/extract';
import type { GuardedImage } from '@/lib/receipts/image';
import { getSummaryStats } from '@/lib/server-data';

jest.setTimeout(20_000);

jest.mock('next-auth');
jest.mock('@/lib/receipts/extract', () => ({
  ...jest.requireActual('@/lib/receipts/extract'),
  readPaymentImage: jest.fn(),
}));
/**
 * The real similar-entry query, followed by a pause that holds the race
 * window open: without the lock, a spoken entry and its screenshot would both
 * finish their check before either inserts, and neither would be marked.
 */
jest.mock('@/lib/receipts/dedupe', () => {
  const actual = jest.requireActual('@/lib/receipts/dedupe');
  return {
    ...actual,
    findSimilarReceiptEntry: jest.fn(async (...args: unknown[]) => {
      const found = await actual.findSimilarReceiptEntry(...args);
      await new Promise((resolve) => {
        setTimeout(resolve, 300);
      });
      return found;
    }),
  };
});
jest.mock('@/lib/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

/*
 * Both variables must be set and local: `withClient` connects through one
 * and the app's pool through the other, so one local and one remote would
 * split the test across two databases and write to the remote one.
 */
const pooled = process.env.POSTGRES_URL;
const url = process.env.POSTGRES_URL_NON_POOLING;
const enabled =
  process.env.AGENT_DB_TEST === '1' &&
  pooled !== undefined &&
  url !== undefined &&
  isLocalConnectionString(pooled) &&
  isLocalConnectionString(url);
const describeDb = enabled ? describe : describe.skip;

const readMock = jest.mocked(readPaymentImage);
const similarMock = jest.mocked(findSimilarReceiptEntry);
const sessionMock = jest.mocked(getServerSession);

const USER = `agent-it-${randomUUID()}`;
const KEY = randomUUID();
/** The owner, in the app. */
const APP = { via: 'app' } as const;
/** A Friday, 18:30 in Madrid. */
const NOW = new Date('2026-12-25T17:30:00Z');

/** A bank screenshot of 43,20 € at Mercadona, paid today. */
const FACTS: PaymentFacts = {
  documento: 'movimiento',
  movimiento_destacado: false,
  comercio: 'MERCADONA AVDA DIAGONAL 0412',
  comercio_corto: 'Mercadona',
  clase: 'Comida > Supermercado',
  cantidad: 43.2,
  signo: '-',
  moneda: 'EUR',
  cantidad_eur: 43.2,
  fecha: '2026-12-25',
  anio_visible: true,
  hora: '14:32',
  direccion: 'gasto',
  banco: 'Revolut',
  plataforma_pago: '',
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

/** Save a screenshot on which the model read these facts. */
async function capture(change: Partial<PaymentFacts> = {}) {
  const facts = { ...FACTS, ...change };
  readMock.mockResolvedValue({
    success: true,
    facts: normalizeFacts(facts),
    raw: facts,
    provider: 'test',
    model: 'test',
  });
  const outcome = await processCapture({
    userId: USER,
    key: { id: KEY, name: 'iPhone' },
    image: image('capture'),
    now: NOW,
  });
  if (outcome.status !== 'saved' && outcome.status !== 'needs_review') {
    throw new Error(`not saved: ${outcome.status}`);
  }
  return outcome;
}

async function send(body: unknown, idempotencyKey = ''): Promise<SaveOutcome> {
  return await saveForAgent({
    userId: USER,
    author: {
      via: 'agent',
      key: { id: KEY, name: 'Atlas' },
      sent: JSON.stringify(body),
    },
    body,
    idempotencyKey,
    now: NOW,
  });
}

/** What the database holds for this entry, as an agent sees it. */
async function storedAnswer(id: string) {
  const stored = await readStoredEntry({ id }, USER);
  if (!stored) throw new Error('no such entry');
  return toAgentEntry(stored);
}

/**
 * Send a purchase that must be saved. The answer is made without a query, so
 * each one is compared with the row.
 */
async function save(body: unknown) {
  const outcome = await send(body);
  if (outcome.status !== 'saved' && outcome.status !== 'needs_review') {
    throw new Error(`not saved: ${outcome.status}. ${outcome.message}`);
  }
  expect(outcome.entry).toEqual(await storedAnswer(outcome.entry.id));
  expect(() => agentEntrySchema.parse(outcome.entry)).not.toThrow();
  return outcome;
}

/**
 * Wait for all of them before failing on any, so a rejected one never leaves
 * the others still writing after the clean-up.
 */
async function settleAll<T>(saves: Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(saves);
  return results.map((result) => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
}

async function rows() {
  return await withClient(async (client) => {
    const result = await client.query(
      `SELECT id, cantidad, origen, merchant_id
         FROM finance_entries WHERE user_id = $1 ORDER BY created_at`,
      [USER],
    );
    return result.rows as {
      id: string;
      cantidad: string;
      origen: string;
      merchant_id: string | null;
    }[];
  });
}

/** The lines in `entry_changes`, oldest first. */
async function lines() {
  return await withClient(async (client) => {
    const result = await client.query(
      `SELECT entry_id, action, api_key_id, before, after, sent, reason
         FROM entry_changes WHERE user_id = $1 ORDER BY id`,
      [USER],
    );
    return result.rows as {
      entry_id: string | null;
      action: string;
      api_key_id: string | null;
      before: unknown;
      after: unknown;
      sent: string | null;
      reason: string | null;
    }[];
  });
}

async function origenOf(id: string) {
  return (await rows()).find((row) => row.id === id)?.origen;
}

async function countMerchants(): Promise<number> {
  return await withClient(async (client) => {
    const result = await client.query(
      'SELECT COUNT(*)::int AS count FROM merchants WHERE user_id = $1',
      [USER],
    );
    return result.rows[0].count as number;
  });
}

async function cleanUp() {
  await withClient(async (client) => {
    await client.query('DELETE FROM finance_entries WHERE user_id = $1', [
      USER,
    ]);
    await client.query('DELETE FROM entry_changes WHERE user_id = $1', [USER]);
    await client.query('DELETE FROM merchants WHERE user_id = $1', [USER]);
    await client.query('DELETE FROM categories WHERE user_id = $1', [USER]);
  });
}

interface TypedEntry {
  comercio?: string;
  tipo?: string;
  que?: string;
  pago?: string;
}

/** Entries typed by hand, on days well before today, in one statement. */
async function typeByHand(entries: TypedEntry[]) {
  const params: unknown[] = [];
  const values = entries.map((entry, i) => {
    const n = params.length;
    params.push(
      randomUUID(),
      `2026-11-${String(i + 1).padStart(2, '0')}T12:00:00Z`,
      entry.tipo ?? 'Comida',
      entry.que ?? 'Supermercado',
      entry.pago ?? 'Revolut',
      10 + i,
      entry.comercio ?? null,
      USER,
    );
    const p = (offset: number) => `$${n + offset}`;
    return `(${p(1)}, ${p(2)}::timestamptz, ${p(3)}, 'Gasto', ${p(4)}, ${p(5)}, ${p(6)}, ${p(7)}, 'Yo', ${p(8)}, 'manual')`;
  });
  await withClient(async (client) => {
    await client.query(
      `INSERT INTO finance_entries (
         id, fecha, tipo, accion, que, plataforma_pago, cantidad,
         detalle2, quien, user_id, origen
       ) VALUES ${values.join(', ')}`,
      params,
    );
  });
}

const times = (count: number, entry: TypedEntry) =>
  Array.from({ length: count }, () => entry);

const REPSOL: TypedEntry = {
  comercio: 'Repsol',
  tipo: 'Coche',
  que: 'Gasolina',
  pago: 'Tarjeta',
};

/** Two known shops, and lines and payment methods used without a shop. */
const HISTORY: TypedEntry[] = [
  ...times(4, { comercio: 'Mercadona' }),
  ...times(3, REPSOL),
  { tipo: 'Ocio', que: 'Bares' },
  { tipo: 'Coche', que: 'Parking', pago: 'Joyntlanda' },
];

/** A purchase at a shop that is not in the history. */
const BAR_LUNA = {
  comercio: 'Bar Luna',
  categoria: 'Ocio > Bares',
  pago: 'Revolut',
};

/** An entry as the owner corrects it in the form. */
const corrected = (comercio: string, change: Partial<EntryInput> = {}) => ({
  fecha: NOW.toISOString(),
  tipo: 'Coche',
  accion: 'Gasto',
  que: 'Gasolina',
  plataforma_pago: 'Tarjeta',
  cantidad: 15,
  detalle1: '',
  detalle2: comercio,
  quien: 'Yo',
  ...change,
});

describeDb('entries from an agent on a real database', () => {
  beforeAll(() => {
    configureLocalDatabase(url);
    // Node's own WebSocket; jest's node environment does not expose it.
    neonConfig.webSocketConstructor ??= globalThis.WebSocket;
  });

  afterEach(async () => {
    similarMock.mockClear();
    await cleanUp();
  });

  it('files by the history of the shop, and leaves no merchant row', async () => {
    await typeByHand(HISTORY);
    const plain = await save({ importe: 3, comercio: 'mercadona' });
    expect(plain).toMatchObject({
      status: 'saved',
      message:
        'Guardado: 3,00 € en Mercadona (Comida > Supermercado, Revolut).',
      entry: { comercio: 'Mercadona', dia: '2026-12-25', hora: '18:30' },
    });
    expect(await origenOf(plain.entry.id)).toBe('agente');

    // Every field, and an odd amount: the shared account holds half a cent.
    const full = await save({
      importe: 12.51,
      comercio: 'Repsol',
      categoria: 'coche > gasolina',
      pago: 'joyntlanda',
      dia: '2026-12-24',
      nota: 'Viaje a la costa',
      etiquetas: ['viaje', 'Costa'],
      dato: { valor: 7.25, unidad: 'L' },
    });
    expect(full).toMatchObject({
      status: 'saved',
      entry: {
        importe: 12.51,
        mi_parte: 6.255,
        dia: '2026-12-24',
        hora: null,
        etiquetas: ['viaje', 'Costa'],
        dato: { valor: 7.25, unidad: 'L' },
      },
    });

    expect(await countMerchants()).toBe(0);
    expect((await rows()).every((row) => row.merchant_id === null)).toBe(true);
  });

  it('saves the same request once, one after the other and both at once', async () => {
    await typeByHand(HISTORY);
    const before = (await rows()).length;
    const coffee = { importe: 3, comercio: 'Mercadona' };
    const [first, second] = [
      await send(coffee, 'after'),
      await send(coffee, 'after'),
    ];
    if (first.status !== 'saved' || second.status !== 'duplicate') {
      throw new Error(`${first.status}, then ${second.status}`);
    }
    expect(second.entry).toEqual(first.entry);
    expect(await rows()).toHaveLength(before + 1);

    similarMock.mockClear();
    const petrol = { importe: 15, comercio: 'Repsol' };
    const answers = await settleAll([
      send(petrol, 'at once'),
      send(petrol, 'at once'),
    ]);
    // Both were past the first look for the request, so the unique index
    // refused one of them.
    expect(similarMock).toHaveBeenCalledTimes(2);
    expect(answers.map((answer) => answer.status).toSorted()).toEqual([
      'duplicate',
      'saved',
    ]);
    const ids = answers.map((answer) =>
      'entry' in answer ? answer.entry.id : null,
    );
    const stored = await rows();
    expect(stored).toHaveLength(before + 2);
    expect(ids).toEqual([stored.at(-1)?.id, stored.at(-1)?.id]);
  });

  it('takes the same request with another phrase for the same one', async () => {
    await typeByHand(HISTORY);
    const coffee = { ...BAR_LUNA, importe: 3 };
    const said = { ...coffee, frase: '3 euros en el Bar Luna' };
    const first = await send(said, 'coffee');
    const second = await send({ ...coffee, frase: 'un café, 3 €' }, 'coffee');

    expect([first.status, second.status]).toEqual([
      'needs_review',
      'duplicate',
    ]);
    expect(await rows()).toHaveLength(HISTORY.length + 1);
    const kept = await lines();
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({
      action: 'created',
      sent: JSON.stringify(said),
    });
  });

  it('saves a very long phrase, and keeps the start of it', async () => {
    await typeByHand(HISTORY);
    const said = { ...BAR_LUNA, importe: 3, frase: 'x'.repeat(6_000) };
    const { entry } = await save(said);
    const [line] = await lines();
    expect(line.entry_id).toBe(entry.id);
    expect(line.sent).toBe(JSON.stringify(said).slice(0, 4_000));
  });

  it('notes 100 refused tries a day for each key, and no more', async () => {
    const refuse = async (id: string, sent = '{"importe":0}') => {
      await noteRefusedTry({
        userId: USER,
        author: { via: 'agent', key: { id, name: 'Atlas' }, sent },
        reason: 'No se ha guardado nada.',
      });
    };
    const other = randomUUID();
    const noted = async () => {
      const kept = await lines();
      return [KEY, other].map(
        (id) => kept.filter((line) => line.api_key_id === id).length,
      );
    };

    // 99 in groups of eleven: none of them can reach the limit.
    for (let group = 0; group < 9; group += 1) {
      await settleAll(
        Array.from({ length: 11 }, async () => await refuse(KEY)),
      );
    }
    // One after the other: tries at the same moment do not see each other.
    await refuse(KEY);
    await refuse(KEY);
    await refuse(other, `{"comercio":"fa_agent_${'a'.repeat(64)}\0`);
    expect(await noted()).toEqual([100, 1]);

    const kept = await lines();
    expect(kept[0]).toEqual({
      entry_id: null,
      action: 'refused',
      api_key_id: KEY,
      before: null,
      after: null,
      sent: '{"importe":0}',
      reason: 'No se ha guardado nada.',
    });
    expect(kept.at(-1)?.sent).toBe('{"comercio":"fa_***');
    expect(await rows()).toHaveLength(0);

    // A try of yesterday makes room for one of today.
    await withClient(async (client) => {
      await client.query(
        `UPDATE entry_changes SET created_at = now() - interval '25 hours'
          WHERE id = (SELECT min(id) FROM entry_changes WHERE user_id = $1)`,
        [USER],
      );
    });
    await refuse(KEY);
    await refuse(KEY);
    expect(await noted()).toEqual([101, 1]);
  });

  it('marks the second of a spoken entry and its screenshot sent together', async () => {
    await typeByHand(HISTORY);
    const before = (await rows()).length;
    const [spoken, screenshot] = await settleAll<{ entry: { id: string } }>([
      save({ importe: 43.2, comercio: 'Mercadona' }),
      capture(),
    ]);

    expect(await rows()).toHaveLength(before + 2);
    const states = [
      await origenOf(spoken.entry.id),
      await origenOf(screenshot.entry.id),
    ].map(parseOrigen);
    expect(
      states.filter(
        (state) =>
          state.kind === 'pending' && state.reasons.includes('duplicado'),
      ),
    ).toHaveLength(1);
  });

  it('does not learn from entries that wait, of either kind', async () => {
    await typeByHand(HISTORY);
    expect((await save({ ...BAR_LUNA, importe: 12 })).reasons).toEqual([
      'comercio_nuevo',
    ]);
    const screenshot = await capture({
      comercio: 'BAR LUNA',
      comercio_corto: 'Bar Luna',
      clase: 'Ocio > Bares',
      cantidad: 20,
      cantidad_eur: 20,
    });
    expect(screenshot.review).toContain('comercio_nuevo');

    // Without a category or a payment method nothing is known there.
    const next = await save({ importe: 8, comercio: 'Bar Luna' });
    expect(next.reasons).toEqual(['comercio_nuevo', 'categoria', 'pago']);
    const { comercios } = await loadGuide(USER, NOW);
    expect(comercios).toEqual(['Mercadona', 'Repsol']);
  });

  it('keeps the source when the owner confirms, and then knows the shop', async () => {
    await typeByHand(HISTORY);
    const { entry } = await save({ ...BAR_LUNA, importe: 12 });
    expect(await origenOf(entry.id)).toBe('agente_revisar:n');

    expect(await promoteCapture(entry.id, USER, APP)).toBe(true);
    expect(await origenOf(entry.id)).toBe('agente');
    expect(await storedAnswer(entry.id)).toEqual({
      ...entry,
      por_revisar: false,
      motivos: [],
    });

    const next = await save({ importe: 8, comercio: 'bar luna' });
    expect(next).toMatchObject({
      status: 'saved',
      entry: {
        comercio: 'Bar Luna',
        categoria: 'Ocio > Bares',
        pago: 'Revolut',
      },
    });
  });

  it('lists what waits and what is finished of both kinds', async () => {
    await typeByHand(HISTORY);
    const saidDone = await save({ importe: 3, comercio: 'Mercadona' });
    const saidWaits = await save({ ...BAR_LUNA, importe: 12 });
    const shotDone = await capture();
    const shotWaits = await capture({ cantidad: 9, cantidad_eur: 9 });
    expect(await promoteCapture(shotDone.entry.id, USER, APP)).toBe(true);
    expect(await origenOf(shotDone.entry.id)).toBe('captura');

    const { pending, recent } = await listCaptures(USER);
    const ids = (entries: { id: string }[]) =>
      entries.map((entry) => entry.id).toSorted();
    expect(ids(pending)).toEqual(ids([saidWaits.entry, shotWaits.entry]));
    // Not what was typed by hand.
    expect(ids(recent)).toEqual(ids([saidDone.entry, shotDone.entry]));
    expect(await countPendingCaptures(USER)).toBe(2);
    expect((await loadGuide(USER, NOW)).por_revisar).toBe(2);
  });

  it('leaves a waiting entry of 0 € out of the counts, and does not confirm it', async () => {
    /** Everything the statistics views read for this user. */
    const everything = async () => {
      const session = { user: { id: USER } } as never;
      sessionMock.mockResolvedValue(session);
      const request = new NextRequest(
        'http://localhost/api/analytics?from=2026-01-01&to=2026-12-31',
      );
      const read = (await (await analytics(request)).json()) as {
        categoryStats: { category: string }[];
      };
      return {
        analytics: {
          ...read,
          // Its query names no order, so Postgres can change it at any time.
          categoryStats: read.categoryStats.toSorted((a, b) =>
            a.category.localeCompare(b.category),
          ),
        },
        stats: await (await stats()).json(),
        summary: await getSummaryStats('2026-12-01', session),
      };
    };
    await typeByHand(HISTORY);
    await save({ importe: 3, comercio: 'Mercadona' });
    const before = await everything();
    expect(before.stats.expenseCount).toBe(HISTORY.length + 1);

    const { entry, reasons } = await save({ comercio: 'Mercadona' });
    expect(reasons).toEqual(['falta_importe']);
    expect(entry.importe).toBeNull();
    expect(await everything()).toEqual(before);

    expect(await promoteCapture(entry.id, USER, APP)).toBe(false);
    expect(await origenOf(entry.id)).toBe('agente_revisar:i');
    expect(await countPendingCaptures(USER)).toBe(1);

    // With its amount it counts, and it waits no more.
    await updateEntryById(
      entry.id,
      corrected('Mercadona', {
        tipo: 'Comida',
        que: 'Supermercado',
        cantidad: 21.4,
      }),
      USER,
      APP,
    );
    expect((await everything()).stats.expenseCount).toBe(
      before.stats.expenseCount + 1,
    );
    // The edit with the amount was the owner reviewing it.
    expect(await origenOf(entry.id)).toBe('agente');
    expect(await promoteCapture(entry.id, USER, APP)).toBe(false);
  });

  it('still knows Repsol after an entry was corrected to Cepsa', async () => {
    await typeByHand(HISTORY);
    const misheard = await save({ importe: 15, comercio: 'Repsol' });
    await updateEntryById(misheard.entry.id, corrected('Cepsa'), USER, APP);

    const next = await save({ importe: 20, comercio: 'Repsol' });
    expect(next).toMatchObject({
      status: 'saved',
      entry: { comercio: 'Repsol', categoria: 'Coche > Gasolina' },
      reasons: [],
    });
    expect(
      (await save({ importe: 30, comercio: 'Cepsa' })).entry.comercio,
    ).toBe('Cepsa');

    // Also when the corrected entry was the only one with the name.
    const bar = await save({ ...BAR_LUNA, importe: 12 });
    await updateEntryById(bar.entry.id, corrected('Bar Sol'), USER, APP);
    expect(await origenOf(bar.entry.id)).toBe('agente');
    const again = await save({ ...BAR_LUNA, importe: 8 });
    expect(again.entry.comercio).toBe('Bar Luna');
    expect(again.reasons).toEqual(['comercio_nuevo']);
  });

  it('works for a new account', async () => {
    const guide = guideSchema.parse(await loadGuide(USER, NOW));
    expect(guide).toMatchObject({
      hoy: { dia: '2026-12-25', dia_semana: 'viernes', hora: '18:30' },
      categorias: [],
      categorias_base: [...STANDARD_CATEGORIES],
      pagos: ['Tarjeta', 'Efectivo'],
      comercios: [],
      etiquetas: [],
      personas: ['Yo'],
      por_revisar: 0,
    });

    const outcome = await save({ importe: 5 });
    expect(outcome).toMatchObject({
      status: 'needs_review',
      entry: {
        importe: 5,
        comercio: null,
        categoria: 'Otros gastos > Otros',
        pago: 'Tarjeta',
        quien: 'Yo',
      },
      reasons: ['categoria', 'pago'],
    });
  });
});
