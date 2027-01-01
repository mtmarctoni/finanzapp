/**
 * @jest-environment node
 */
/**
 * Screenshot captures on a real Postgres (see real-database.ts). Only the model
 * is replaced; the rest, also the lock, is the real code.
 */
import { randomUUID } from 'node:crypto';

import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';

import { GET as analytics } from '@/app/api/analytics/route';
import { GET as stats } from '@/app/api/stats/route';
import { updateEntry } from '@/lib/actions';
import { COUNTED_ENTRY_SQL, parseOrigen } from '@/lib/captures/origen';
import { processCapture, type CaptureOutcome } from '@/lib/captures/process';
import { countPendingCaptures, listCaptures } from '@/lib/captures/repo';
import { withClient } from '@/lib/db';
import {
  insertEntry,
  promoteCapture,
  updateEntryById,
} from '@/lib/entries/repo';
import { loadOwnerPairs } from '@/lib/filing/file-entry';
import {
  listLastEntriesAt,
  listUsedComercios,
  otherExpensesCategory,
} from '@/lib/filing/repo';
import {
  normalizeFacts,
  readPaymentImage,
  type PaymentFacts,
} from '@/lib/receipts/extract';
import type { GuardedImage } from '@/lib/receipts/image';
import { ensureCategory, getSummaryStats } from '@/lib/server-data';

import { describeDb } from './real-database';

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

const readMock = readPaymentImage as jest.MockedFunction<
  typeof readPaymentImage
>;
const sessionMock = getServerSession as jest.MockedFunction<
  typeof getServerSession
>;

const USER = `capture-it-${randomUUID()}`;
/** The key of the phone that sends the screenshots. */
const KEY = { id: randomUUID(), name: 'iPhone' };
/** The owner, in the app. */
const APP = { via: 'app' } as const;
const NOW = new Date('2026-12-06T13:40:00Z');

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
  fecha: '2026-12-06',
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

/** The model read, slowed down so concurrent captures overlap. */
function readAs(facts: PaymentFacts, delayMs = 50) {
  readMock.mockImplementation(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs);
    });
    return {
      success: true,
      facts: normalizeFacts(facts),
      raw: facts,
      provider: 'test',
      model: 'test',
    };
  });
}

/**
 * Wait for every concurrent capture to finish before failing on any of them,
 * so a rejected one never leaves the others still writing after the clean-up.
 */
async function settleAll(
  captures: Promise<CaptureOutcome>[],
): Promise<CaptureOutcome[]> {
  const results = await Promise.allSettled(captures);
  return results.map((result) => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
}

async function rows() {
  return await withClient(async (client) => {
    const result = await client.query(
      `SELECT id, cantidad, origen, detalle1, detalle2
         FROM finance_entries WHERE user_id = $1 ORDER BY created_at`,
      [USER],
    );
    return result.rows as {
      id: string;
      cantidad: string;
      origen: string;
      detalle1: string | null;
      detalle2: string | null;
    }[];
  });
}

async function cleanUp() {
  await withClient(async (client) => {
    await client.query('DELETE FROM recurring_records WHERE user_id = $1', [
      USER,
    ]);
    await client.query('DELETE FROM finance_entries WHERE user_id = $1', [
      USER,
    ]);
    await client.query('DELETE FROM entry_changes WHERE user_id = $1', [USER]);
    await client.query('DELETE FROM merchants WHERE user_id = $1', [USER]);
    await client.query('DELETE FROM categories WHERE user_id = $1', [USER]);
  });
}

/** Plain existing entries, as if typed in the form, in one statement. */
async function insertEntryRows(
  entries: {
    fecha: string;
    cantidad: number;
    que?: string;
    tipo?: string;
    accion?: string;
    plataforma_pago?: string;
    detalle1?: string;
    detalle2?: string;
    origen?: string;
    merchant_id?: string;
  }[],
) {
  const params: unknown[] = [];
  const values = entries.map((entry) => {
    const n = params.length;
    params.push(
      randomUUID(),
      entry.fecha,
      entry.que ?? 'Supermercado',
      entry.plataforma_pago ?? 'Revolut',
      entry.cantidad,
      entry.detalle1 ?? '',
      USER,
      entry.tipo ?? 'Comida',
      entry.accion ?? 'Gasto',
      entry.detalle2 ?? '',
      entry.origen ?? 'manual',
      entry.merchant_id ?? null,
    );
    const p = (i: number) => `$${n + i}`;
    return `(${p(1)}, ${p(2)}::timestamptz, ${p(8)}, ${p(9)}, ${p(3)}, ${p(4)}, ${p(5)}, ${p(6)}, ${p(10)}, 'Yo', ${p(7)}, ${p(11)}, ${p(12)})`;
  });
  await withClient(async (client) => {
    await client.query(
      `INSERT INTO finance_entries (
         id, fecha, tipo, accion, que, plataforma_pago, cantidad,
         detalle1, detalle2, quien, user_id, origen, merchant_id
       ) VALUES ${values.join(', ')}`,
      params,
    );
  });
}

describeDb('captures on a real database', [USER], () => {
  afterEach(cleanUp);

  it('flags the second of two different screenshots of one payment sent together', async () => {
    readAs(FACTS);
    const outcomes = await settleAll(
      ['first', 'second', 'third'].map(
        async (seed) =>
          await processCapture({
            userId: USER,
            key: KEY,
            image: image(seed),
            now: NOW,
          }),
      ),
    );

    expect(outcomes.map((outcome) => outcome.status)).toEqual([
      'needs_review',
      'needs_review',
      'needs_review',
    ]);
    const stored = await rows();
    expect(stored).toHaveLength(3);
    const states = stored.map((row) => parseOrigen(row.origen));
    expect(states.every((state) => state.kind === 'pending')).toBe(true);
    expect(
      states.filter(
        (state) =>
          state.kind === 'pending' && state.reasons.includes('duplicado'),
      ),
    ).toHaveLength(2);
  });

  it('finds the earlier payment behind more than twenty other expenses', async () => {
    // The payment, typed by hand the evening before (still inside the
    // window), then 25 other expenses on the day itself. The lookup used to
    // keep only 20 rows, newest day first, before comparing amounts.
    await insertEntryRows([
      { fecha: '2026-12-05T20:00:00Z', que: 'Mercadona', cantidad: 43.2 },
      ...Array.from({ length: 25 }, (_, i) => ({
        fecha: `2026-12-06T10:${String(i).padStart(2, '0')}:00Z`,
        que: `Tienda ${i}`,
        cantidad: 5 + i,
      })),
    ]);
    readAs(FACTS);
    const outcome = await processCapture({
      userId: USER,
      key: KEY,
      image: image('behind-twenty'),
      now: NOW,
    });
    expect(outcome.status).toBe('needs_review');
    if (outcome.status !== 'needs_review') return;
    expect(outcome.review).toContain('duplicado');
  });

  // The shared account stores only the owner's half, so the same payment can
  // sit in the ledger as 21,60 € on one side and 43,20 € on the other.
  it('flags a payment already typed by hand as a half on the shared account', async () => {
    await insertEntryRows([
      {
        fecha: '2026-12-06T09:00:00Z',
        que: 'Mercadona',
        cantidad: 21.6,
        plataforma_pago: 'Joyntlanda',
      },
    ]);
    readAs(FACTS);
    const outcome = await processCapture({
      userId: USER,
      key: KEY,
      image: image('typed-half'),
      now: NOW,
    });
    expect(outcome.status).toBe('needs_review');
    if (outcome.status !== 'needs_review') return;
    expect(outcome.review).toContain('duplicado');
  });

  it('flags a shared-account capture of a payment already stored in full', async () => {
    await insertEntryRows([
      {
        fecha: '2026-12-06T09:00:00Z',
        cantidad: 43.2,
        detalle2: 'Mercadona',
      },
    ]);
    readAs({ ...FACTS, detalle1: 'Cena joyntlanda' });
    const outcome = await processCapture({
      userId: USER,
      key: KEY,
      image: image('shared-capture'),
      now: NOW,
    });
    expect(outcome.status).toBe('needs_review');
    if (outcome.status !== 'needs_review') return;
    expect(outcome.review).toEqual(['compartido', 'duplicado']);
    const saved = (await rows()).find((row) => row.id === outcome.entry.id);
    expect(Number(saved?.cantidad)).toBe(21.6);
  });

  describe('after the list of Recurrentes', () => {
    /** "Internet", 42 € every month, with 20 January saved by the list. */
    async function saveInternet(firstDate = '2027-01-20') {
      const entryId = await insertEntry(
        {
          fecha: '2027-01-20T00:00:00.000Z',
          tipo: 'Casa',
          accion: 'Gasto',
          que: 'Internet',
          plataforma_pago: 'Banco',
          cantidad: 42,
        },
        USER,
        APP,
      );
      await withClient(
        async (client) =>
          await client.query(
            `WITH payment AS (
               INSERT INTO recurring_records (
                 name, amount, every_n, unit, first_dates, accion, user_id
               ) VALUES ('Internet', 42, 1, 'month', $1::text[]::date[], 'Gasto', $2)
               RETURNING id
             )
             INSERT INTO recurring_due_dates (record_id, due_date, entry_id)
             SELECT id, '2027-01-20', $3 FROM payment`,
            [[firstDate], USER, entryId],
          ),
      );
    }

    /** Why the screenshot of this bill waits. */
    async function reviewOf(fecha: string, cantidad = 42) {
      readAs({
        ...FACTS,
        comercio: 'INTERNET',
        comercio_corto: 'Internet',
        clase: 'Casa > Internet',
        cantidad,
        cantidad_eur: cantidad,
        fecha,
      });
      const outcome = await processCapture({
        userId: USER,
        key: KEY,
        image: image(`internet ${fecha}`),
        now: new Date(`${fecha}T18:00:00Z`),
      });
      if (outcome.status === 'needs_review') return outcome.review;
      expect(outcome.status).toBe('saved');
      return [];
    }

    it('marks the screenshot of a bill that the list already saved', async () => {
      await saveInternet();
      expect(await reviewOf('2027-01-24')).toContain('duplicado');
    });

    it('knows the saved due date after the payment got another one', async () => {
      await saveInternet('2027-02-22');
      expect(await reviewOf('2027-01-22')).toContain('duplicado');
    });

    it('does not mark another amount, or a day near the next due date', async () => {
      await saveInternet();
      expect(await reviewOf('2027-01-24', 45)).not.toContain('duplicado');
      expect(await reviewOf('2027-02-15')).not.toContain('duplicado');
    });

    it('finds an entry at midnight of the day before', async () => {
      await insertEntryRows([
        { fecha: '2027-01-19T00:00:00Z', que: 'Internet', cantidad: 42 },
      ]);
      expect(await reviewOf('2027-01-20')).toContain('duplicado');
    });
  });

  it('answers duplicate for the same image sent twice at once', async () => {
    readAs(FACTS);
    const same = image('same');
    const outcomes = await settleAll([
      processCapture({ userId: USER, key: KEY, image: same, now: NOW }),
      processCapture({ userId: USER, key: KEY, image: same, now: NOW }),
    ]);
    expect(outcomes.map((outcome) => outcome.status).toSorted()).toEqual([
      'duplicate',
      'needs_review',
    ]);
    expect(await rows()).toHaveLength(1);
  });

  it('keeps an unconverted payment at 0 € until the owner enters the euros', async () => {
    // No entries yet, so the reader picked from the standard categories.
    readAs({
      ...FACTS,
      clase: 'Supermercado',
      moneda: 'JPY',
      cantidad: 1500,
      cantidad_eur: 0,
    });
    const outcome = await processCapture({
      userId: USER,
      key: KEY,
      image: image('yen'),
      now: NOW,
    });
    expect(outcome.status).toBe('needs_review');

    const [row] = await rows();
    expect(Number(row.cantidad)).toBe(0);
    expect(row.detalle1).toBe('Importe original: 1.500,00 JPY');
    expect(row.detalle2).toBe('Mercadona');
    expect(parseOrigen(row.origen)).toEqual({
      kind: 'pending',
      reasons: ['moneda', 'comercio_nuevo'],
    });

    // It is listed and counted as pending.
    const { pending } = await listCaptures(USER);
    expect(pending.map((entry) => entry.id)).toEqual([row.id]);
    expect(await countPendingCaptures(USER)).toBe(1);

    // Sums are untouched and it stays out of the per-merchant statistics.
    sessionMock.mockResolvedValue({ user: { id: USER } });
    const response = await analytics(
      new NextRequest('http://localhost/api/analytics'),
    );
    const body = await response.json();
    expect(body.categoryStats).toEqual([]);

    // Confirming it as it is is refused.
    expect(await promoteCapture(row.id, USER, APP)).toBe(false);
    expect(await countPendingCaptures(USER)).toBe(1);

    // Entering the euros is the owner reviewing it.
    await updateEntryById(
      row.id,
      {
        fecha: '2026-12-06T13:32:00.000Z',
        tipo: 'Supermercado',
        accion: 'Gasto',
        que: 'Mercadona',
        plataforma_pago: 'Revolut',
        cantidad: 9.3,
        detalle1: row.detalle1 ?? '',
        detalle2: row.detalle2 ?? '',
        quien: 'Yo',
      },
      USER,
      APP,
    );
    expect(await promoteCapture(row.id, USER, APP)).toBe(false);
    const [after] = await rows();
    expect(after.origen).toBe('captura');
    expect(Number(after.cantidad)).toBe(9.3);
  });

  it('names who saved each entry, also after the owner confirmed it', async () => {
    const id = await insertEntry(
      {
        fecha: '2026-12-06T09:00:00Z',
        tipo: 'Ocio',
        accion: 'Gasto',
        que: 'Bares',
        plataforma_pago: 'Revolut',
        cantidad: 12,
        origen: 'agente_revisar:n',
      },
      USER,
      {
        via: 'agent',
        key: { id: randomUUID(), name: 'Atlas' },
        sent: '{"importe":12}',
      },
    );
    // As it was saved before the history: no line.
    await insertEntryRows([
      {
        fecha: '2026-12-05T09:00:00Z',
        cantidad: 5,
        origen: 'agente_revisar:n',
      },
    ]);
    const { pending } = await listCaptures(USER);
    expect(pending.map((entry) => entry.creado_por)).toEqual(['Atlas', null]);

    expect(await promoteCapture(id, USER, APP)).toBe(true);
    const { recent } = await listCaptures(USER);
    expect(recent).toMatchObject([{ id, creado_por: 'Atlas' }]);
  });

  it('puts a payment at 00:30 Madrid on the first of a month in that month', async () => {
    readAs({ ...FACTS, fecha: '2026-12-01', hora: '00:30' });
    const outcome = await processCapture({
      userId: USER,
      key: KEY,
      image: image('midnight'),
      now: new Date('2026-12-01T00:05:00Z'),
    });
    expect(outcome.status).toBe('needs_review');

    const { pending } = await listCaptures(USER);
    expect(new Date(pending[0].fecha).toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );

    sessionMock.mockResolvedValue({ user: { id: USER } });
    const response = await analytics(
      new NextRequest('http://localhost/api/analytics?groupBy=month'),
    );
    const { temporalData } = (await response.json()) as {
      temporalData: { period: string; total: string }[];
    };
    expect(temporalData).toHaveLength(1);
    expect(temporalData[0].period).toMatch(/^2026-12-01T00:00:00/);
  });

  it('confirms a pending capture when the owner edits it', async () => {
    readAs(FACTS);
    await processCapture({
      userId: USER,
      key: KEY,
      image: image('edit'),
      now: NOW,
    });
    const [row] = await rows();
    expect(parseOrigen(row.origen).kind).toBe('pending');

    await updateEntry(row.id, {
      fecha: '2026-12-06T13:32:00.000Z',
      tipo: 'Comida',
      accion: 'Gasto',
      que: 'Supermercado',
      plataforma_pago: 'Revolut',
      cantidad: 43.2,
      detalle1: '',
      detalle2: 'Mercadona',
      quien: 'Yo',
    });
    expect((await rows())[0].origen).toBe('captura');
  });

  describe('filing the way the owner does', () => {
    /** Twelve purchases typed by hand, on days well before the capture. */
    const TWELVE = Array.from({ length: 12 }, (_, i) => ({
      fecha: `2026-11-${String(i + 1).padStart(2, '0')}T12:00:00Z`,
      cantidad: 10 + i,
      detalle2: 'Mercadona',
    }));
    /** No bank on screen. */
    const NO_BANK = { ...FACTS, banco: '', plataforma_pago: '' };

    async function capture(facts: PaymentFacts, seed = 'capture') {
      readAs(facts, 0);
      const outcome = await processCapture({
        userId: USER,
        key: KEY,
        image: image(seed),
        now: NOW,
      });
      if (outcome.status !== 'saved' && outcome.status !== 'needs_review') {
        throw new Error(`not saved: ${outcome.status}`);
      }
      return outcome;
    }

    it('saves a new payment at a known shop as the owner would have typed it', async () => {
      await insertEntryRows(TWELVE);
      const outcome = await capture(NO_BANK);

      expect(outcome.status).toBe('saved');
      expect(outcome.message).toBe(
        'Guardado: 43,20 € en Mercadona (Supermercado, Revolut). Confírmalo en Registros > Capturas.',
      );
      // The reader was given the owner's own list.
      expect(readMock.mock.calls.at(-1)?.[1].clases).toEqual([
        'Comida > Supermercado',
      ]);

      const { pending } = await listCaptures(USER);
      expect(pending).toHaveLength(1);
      expect(pending[0]).toMatchObject({
        id: outcome.entry.id,
        accion: 'Gasto',
        tipo: 'Comida',
        que: 'Supermercado',
        plataforma_pago: 'Revolut',
        // An empty text is stored as NULL.
        detalle1: null,
        detalle2: 'Mercadona',
        quien: 'Yo',
        origen: 'captura_revisar',
      });
      expect(Number(pending[0].cantidad)).toBe(43.2);
    });

    it('remembers under which Comercio the owner confirmed a print', async () => {
      const print = {
        ...NO_BANK,
        comercio: 'MKTP 0412 PACO E HIJOS',
        comercio_corto: 'Mktp',
      };
      await insertEntryRows(TWELVE);
      const first = await capture(print, 'first');
      expect(first.review).toContain('comercio_nuevo');

      // While it waits it is only the app's guess: the same print is new.
      const second = await capture(
        { ...print, cantidad: 9, cantidad_eur: 9 },
        'second',
      );
      expect(second.review).toContain('comercio_nuevo');
      expect(second.entry.detalle2).toBe('Mktp');

      await updateEntry(first.entry.id, {
        fecha: first.entry.fecha,
        tipo: 'Comida',
        accion: 'Gasto',
        que: 'Fruta',
        plataforma_pago: 'BBVA',
        cantidad: 43.2,
        detalle1: '',
        detalle2: 'Frutería Paco',
        quien: 'Yo',
      });
      const third = await capture(
        { ...print, cantidad: 12, cantidad_eur: 12 },
        'third',
      );
      expect(third.review).toEqual([]);
      expect(third.entry).toMatchObject({
        detalle2: 'Frutería Paco',
        que: 'Fruta',
        plataforma_pago: 'BBVA',
      });
    });

    it('finds a payment typed by hand as Supermercado at Mercadona', async () => {
      await insertEntryRows([
        {
          fecha: '2026-12-06T09:00:00Z',
          cantidad: 43.2,
          detalle2: 'Mercadona',
        },
      ]);
      expect((await capture(FACTS)).review).toEqual(['duplicado']);
    });

    it('warns about the same Qué only when the entry names no shop', async () => {
      await insertEntryRows([
        ...TWELVE,
        { fecha: '2026-12-06T09:00:00Z', cantidad: 43.2 },
      ]);
      expect((await capture(FACTS)).review).toEqual(['duplicado']);

      await cleanUp();
      await insertEntryRows([
        ...TWELVE,
        {
          fecha: '2026-12-06T09:00:00Z',
          cantidad: 43.2,
          detalle2: 'Frutería Paco',
        },
      ]);
      expect((await capture(FACTS, 'other')).review).toEqual([]);
    });
  });

  describe('what the ledger says', () => {
    it('lists the pairs of the last 24 months, confirmed entries only', async () => {
      const at = '2026-11-01T12:00:00Z';
      await insertEntryRows([
        { fecha: at, cantidad: 1 },
        { fecha: '2024-12-07T12:00:00Z', cantidad: 1, que: 'Dentro' },
        { fecha: '2024-12-05T12:00:00Z', cantidad: 1, que: 'Antiguo' },
        { fecha: at, cantidad: 1, que: 'Fondo', accion: 'Inversión' },
        { fecha: at, cantidad: 1, que: 'Nómina', accion: 'Ingreso' },
        {
          fecha: at,
          cantidad: 1,
          que: 'Pendiente',
          detalle2: 'Mercadona',
          origen: 'captura_revisar:n',
        },
        { fecha: at, cantidad: 1, que: 'Mercadona', origen: 'captura' },
        {
          fecha: at,
          cantidad: 1,
          que: 'Lidl',
          origen: 'receipt',
          detalle2: 'mitad de 2,00 €',
        },
        {
          fecha: at,
          cantidad: 1,
          que: 'Fruta',
          origen: 'captura',
          detalle2: 'Frutería Paco',
        },
      ]);
      const pairs = await loadOwnerPairs(USER, NOW);
      expect(pairs.map((pair) => pair.que).toSorted()).toEqual([
        'Dentro',
        'Fruta',
        'Nómina',
        'Supermercado',
      ]);
    });

    it('reads the last 10 confirmed entries of a shop, in every spelling', async () => {
      await insertEntryRows([
        ...Array.from({ length: 12 }, (_, i) => ({
          fecha: `2026-10-${String(i + 1).padStart(2, '0')}T12:00:00Z`,
          cantidad: 1,
          que: `q${i + 1}`,
          detalle2: i % 2 === 0 ? 'Mercadona' : ' MERCADONA ',
        })),
        {
          fecha: '2026-11-01T12:00:00Z',
          cantidad: 1,
          que: 'devolución',
          accion: 'Ingreso',
          detalle2: 'Mercadona',
        },
        {
          fecha: '2026-11-02T12:00:00Z',
          cantidad: 1,
          que: 'pendiente',
          detalle2: 'Mercadona',
          origen: 'captura_revisar',
        },
      ]);
      const spellings = ['Mercadona', 'MERCADONA'];
      const ques = async (accion?: string) =>
        (await listLastEntriesAt(spellings, USER, accion)).map(
          (entry) => entry.que,
        );
      const latest = Array.from({ length: 10 }, (_, i) => `q${12 - i}`);
      expect(await ques('Gasto')).toEqual(latest);
      expect(await ques('Ingreso')).toEqual(['devolución']);
      expect(await ques()).toEqual(['devolución', ...latest.slice(0, 9)]);

      expect(await listUsedComercios(USER)).toEqual(
        expect.arrayContaining([
          { comercio: 'Mercadona', veces: 7, orden: 1 },
          { comercio: 'MERCADONA', veces: 6, orden: 2 },
        ]),
      );
    });

    it('takes the entry created last when two are on the same moment', async () => {
      const same = { fecha: '2026-11-01T00:00:00Z', cantidad: 1 };
      await insertEntryRows([{ ...same, que: 'a', detalle2: 'Lidl' }]);
      await insertEntryRows([{ ...same, que: 'b', detalle2: 'Lidl' }]);
      const entries = await listLastEntriesAt(['Lidl'], USER);
      expect(entries.map((entry) => entry.que)).toEqual(['b', 'a']);
    });

    it('spells Otros gastos as the categories do, else the entries, and adds nothing', async () => {
      expect(await otherExpensesCategory(USER)).toBe('Otros gastos');
      await insertEntryRows([
        {
          fecha: '2026-11-01T12:00:00Z',
          cantidad: 1,
          tipo: 'OTROS GASTOS',
        },
      ]);
      expect(await otherExpensesCategory(USER)).toBe('OTROS GASTOS');

      const categories = async () =>
        await withClient(async (client) => {
          const result = await client.query(
            'SELECT name FROM categories WHERE user_id = $1',
            [USER],
          );
          return result.rows.map((row) => row.name as string);
        });
      expect(await categories()).toEqual([]);
      await ensureCategory(USER, 'Otros Gastos');
      expect(await otherExpensesCategory(USER)).toBe('Otros Gastos');
      expect(await categories()).toEqual(['Otros Gastos']);
    });
  });

  describe('what counts in statistics', () => {
    async function insertRaw(
      cantidad: number,
      origen: string | null,
      que: string,
    ) {
      await withClient(async (client) => {
        await client.query(
          `INSERT INTO finance_entries (
             id, fecha, tipo, accion, que, plataforma_pago, cantidad,
             detalle1, detalle2, quien, user_id, origen
           ) VALUES ($1, '2026-11-10T12:00:00Z', 'Supermercado', 'Gasto', $2,
                     'Revolut', $3, '', '', 'Yo', $4, $5)`,
          [randomUUID(), que, cantidad, USER, origen],
        );
      });
    }

    /** Everything the statistics views read for this user. */
    async function everything() {
      sessionMock.mockResolvedValue({ user: { id: USER } });
      const session = { user: { id: USER } } as never;
      const request = new NextRequest(
        'http://localhost/api/analytics?from=2026-01-01&to=2026-12-31',
      );
      return {
        analytics: await (await analytics(request)).json(),
        stats: await (await stats()).json(),
        summary: await getSummaryStats('2026-11-01', session),
      };
    }

    async function counts() {
      return await withClient(async (client) => {
        const result = await client.query(
          `SELECT COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE ${COUNTED_ENTRY_SQL})::int AS counted
             FROM finance_entries WHERE user_id = $1`,
          [USER],
        );
        return result.rows[0] as { total: number; counted: number };
      });
    }

    it('counts every row saved before captures, and leaves out only pending captures at 0 €', async () => {
      // Shaped like data from before this change, including amounts of 0
      // and every kind of origen other than a capture.
      await insertRaw(0, 'manual', 'Ajuste');
      await insertRaw(0, 'csv', 'Importado');
      await insertRaw(0, 'api', 'Atajo');
      await insertRaw(12.5, 'receipt', 'Mercadona');
      await insertRaw(5, 'manual', 'Ajuste');
      await insertRaw(0, 'captura', 'Revisada');

      // Every one of them passes, so every query reads what main read.
      expect(await counts()).toEqual({ total: 6, counted: 6 });
      const before = await everything();
      expect(
        (before.analytics.categoryStats as { category: string }[])
          .map((r) => r.category)
          .toSorted(),
      ).toEqual(['Ajuste', 'Atajo', 'Importado', 'Mercadona', 'Revisada']);

      // Pending captures at 0 € change nothing anywhere.
      await insertRaw(0, 'captura_revisar:m', 'Yen');
      await insertRaw(0, 'captura_revisar', 'Antigua');
      expect(await counts()).toEqual({ total: 8, counted: 6 });
      expect(await everything()).toEqual(before);

      // A pending capture with an amount does count.
      await insertRaw(7, 'captura_revisar:c', 'Dudosa');
      expect(await counts()).toEqual({ total: 9, counted: 7 });
      expect((await everything()).stats.expenseCount).toBe(
        before.stats.expenseCount + 1,
      );
    });
  });
});
