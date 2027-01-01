/** @jest-environment node */

import {
  listActiveCategories,
  listPeople,
  readStoredEntry,
  type StoredEntry,
} from '@/lib/agent/repo';
import { saveForAgent, type SaveOutcome } from '@/lib/agent/save';
import {
  agentEntrySchema,
  duplicateAnswerSchema,
  invalidAnswerSchema,
  rateLimitedAnswerSchema,
  savedAnswerSchema,
} from '@/lib/agent/schema';
import { checkRateLimit } from '@/lib/ai/rate-limit';
import { listPaymentPlatforms, withCaptureLock } from '@/lib/captures/repo';
import type { Queryable } from '@/lib/db';
import type { AgentAuthor } from '@/lib/entries/author';
import { insertEntry, listUserTags, type EntryInput } from '@/lib/entries/repo';
import {
  listComerciosByPrintedName,
  listLastEntriesAt,
  listPairsAt,
  listUsedComercios,
  listUsedPairs,
  otherExpensesCategory,
} from '@/lib/filing/repo';
import { recordMerchantSeen } from '@/lib/merchants/repo';
import {
  findSimilarReceiptEntry,
  type ExistingEntrySummary,
} from '@/lib/receipts/dedupe';
import { ensureCategory } from '@/lib/server-data';

jest.mock('@/lib/agent/repo', () => ({
  listActiveCategories: jest.fn(),
  listPeople: jest.fn(),
  readStoredEntry: jest.fn(),
}));
jest.mock('@/lib/ai/rate-limit', () => ({ checkRateLimit: jest.fn() }));
jest.mock('@/lib/captures/repo', () => ({
  countPendingCaptures: jest.fn(),
  listPaymentPlatforms: jest.fn(),
  withCaptureLock: jest.fn(),
}));
jest.mock('@/lib/entries/repo', () => ({
  insertEntry: jest.fn(),
  isUniqueViolation: (error: { code?: string }) => error.code === '23505',
  listUserTags: jest.fn(),
}));
jest.mock('@/lib/filing/repo', () => ({
  listComerciosByPrintedName: jest.fn(),
  listLastEntriesAt: jest.fn(),
  listPairsAt: jest.fn(),
  listUsedComercios: jest.fn(),
  listUsedPairs: jest.fn(),
  otherExpensesCategory: jest.fn(),
}));
jest.mock('@/lib/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('@/lib/merchants/repo', () => ({ recordMerchantSeen: jest.fn() }));
jest.mock('@/lib/receipts/dedupe', () => ({
  findSimilarReceiptEntry: jest.fn(),
}));
jest.mock('@/lib/server-data', () => ({ ensureCategory: jest.fn() }));

const insertMock = jest.mocked(insertEntry);
const lockMock = jest.mocked(withCaptureLock);
const limitMock = jest.mocked(checkRateLimit);
const readMock = jest.mocked(readStoredEntry);
const similarMock = jest.mocked(findSimilarReceiptEntry);
const ensureMock = jest.mocked(ensureCategory);

/** A Friday, 18:30 in Madrid. */
const NOW = new Date('2026-12-25T17:30:00Z');

/** The connection that holds the lock. */
const DB = { query: jest.fn() } as unknown as Queryable;

interface LedgerEntry {
  comercio: string;
  /** `tipo > que`. */
  par: string;
  pago?: string;
}

const pairOf = (par: string) => {
  const [tipo, que] = par.split(' > ');
  return { tipo, que };
};

const times = (count: number, entry: LedgerEntry) =>
  Array.from({ length: count }, () => entry);

/** Every entry is a Gasto, latest first. */
const LEDGER: LedgerEntry[] = [
  ...times(10, { comercio: 'Mercadona', par: 'Comida > Supermercado' }),
  ...times(8, { comercio: 'Repsol', par: 'Casa > Butano', pago: 'Tarjeta' }),
  ...times(2, { comercio: 'Repsol', par: 'Coche > Gasolina', pago: 'Tarjeta' }),
  { comercio: 'Cepsa', par: 'Coche > Gasolina', pago: 'Tarjeta' },
  { comercio: 'Ferretería Sol', par: 'Casa > Obras', pago: 'Joyntlanda' },
  { comercio: '24/7', par: 'Comida > Snacks', pago: 'Efectivo' },
  { comercio: '', par: 'Comida > Bocadillos' },
  { comercio: '', par: 'Comida > Restaurantes' },
  { comercio: '', par: 'Coche > Parking', pago: 'Efectivo' },
];

const at = (comercios: readonly string[]) =>
  LEDGER.filter((entry) => comercios.includes(entry.comercio));

const MERCADONA: StoredEntry = {
  id: 'e-old',
  fecha: new Date('2026-12-25T09:00:00Z'),
  tipo: 'Comida',
  accion: 'Gasto',
  que: 'Supermercado',
  plataforma_pago: 'Revolut',
  cantidad: '3.00',
  detalle1: null,
  detalle2: 'Mercadona',
  quien: 'Yo',
  tags: [],
  dato_valor: null,
  dato_unidad: null,
  origen: 'agente',
};

const limit = (allowed: boolean) => ({
  allowed,
  limit: 100,
  remaining: allowed ? 99 : 0,
  resetTime: 0,
  retryAfter: allowed ? 0 : 3600,
});

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(listActiveCategories).mockResolvedValue(['Salud', 'Ocio']);
  jest.mocked(listPeople).mockResolvedValue(['Yo', 'Marta']);
  jest
    .mocked(listPaymentPlatforms)
    .mockResolvedValue(['Revolut', 'Tarjeta', 'Efectivo', 'Joyntlanda']);
  jest.mocked(listUserTags).mockResolvedValue(['viaje']);
  jest.mocked(otherExpensesCategory).mockResolvedValue('Otros Gastos');
  jest.mocked(listComerciosByPrintedName).mockResolvedValue([]);
  jest.mocked(listUsedPairs).mockResolvedValue(
    [...new Set(LEDGER.map((entry) => entry.par))].map((par, i) => ({
      ...pairOf(par),
      veces: 1,
      orden: i + 1,
      deImagen: false,
      comercio: null,
    })),
  );
  jest.mocked(listUsedComercios).mockResolvedValue(
    [...new Set(LEDGER.map((entry) => entry.comercio))]
      .filter(Boolean)
      .map((comercio, i) => ({
        comercio,
        veces: at([comercio]).length,
        orden: i + 1,
      })),
  );
  jest
    .mocked(listLastEntriesAt)
    .mockImplementation(async (comercios, _userId, accion) =>
      at(comercios)
        .filter(() => accion !== 'Ingreso')
        .slice(0, 10)
        .map((entry) => ({
          ...pairOf(entry.par),
          plataforma_pago: entry.pago ?? 'Revolut',
        })),
    );
  jest
    .mocked(listPairsAt)
    .mockImplementation(async (comercios) =>
      at(comercios).map((entry) => pairOf(entry.par)),
    );
  lockMock.mockImplementation(async (_userId, fn) => await fn(DB));
  limitMock.mockResolvedValue(limit(true));
  readMock.mockResolvedValue(null);
  similarMock.mockResolvedValue(null);
  insertMock.mockResolvedValue('e-new');
  ensureMock.mockResolvedValue('');
});

/** Every answer, without the codes, fits the schema that describes it. */
function checkAnswer(outcome: SaveOutcome) {
  if (outcome.status === 'invalid') invalidAnswerSchema.parse(outcome);
  else if (outcome.status === 'rate_limited') {
    rateLimitedAnswerSchema.parse(outcome);
  } else {
    agentEntrySchema.parse(outcome.entry);
    if (outcome.status === 'duplicate') duplicateAnswerSchema.parse(outcome);
    else {
      const { reasons, ...answer } = outcome;
      savedAnswerSchema.parse(answer);
      expect(answer.entry.por_revisar).toBe(reasons.length > 0);
    }
  }
}

interface SaveOptions {
  idempotencyKey?: string;
  keyId?: string;
  now?: Date;
}

const authorWith = (keyId: string): AgentAuthor => ({
  via: 'agent',
  key: { id: keyId, name: 'Atlas' },
  sent: '{"importe":3}',
});

async function save(
  body: unknown,
  { keyId = 'key-1', ...rest }: SaveOptions = {},
) {
  const outcome = await saveForAgent({
    userId: 'user-1',
    author: authorWith(keyId),
    idempotencyKey: '',
    now: NOW,
    ...rest,
    body,
  });
  checkAnswer(outcome);
  return outcome;
}

const inserted = (call = 0): EntryInput => insertMock.mock.calls[call][0];

type Row = [
  sent: Record<string, unknown>,
  stored: Partial<EntryInput>,
  message: string,
];

const ROWS: Row[] = [
  [
    { importe: 3, comercio: 'Mercadona', pago: 'Revolut' },
    {
      origen: 'agente',
      fecha: '2026-12-25T17:30:00.000Z',
      quien: 'Yo',
      cantidad: 3,
      detalle2: 'Mercadona',
    },
    'Guardado: 3,00 € en Mercadona (Comida > Supermercado, Revolut).',
  ],
  [
    { importe: 15, comercio: 'Repsol', categoria: 'Coche > Gasolina' },
    { origen: 'agente', tipo: 'Coche', que: 'Gasolina' },
    'Guardado: 15,00 € en Repsol (Coche > Gasolina, Tarjeta).',
  ],
  [
    { importe: 8, comercio: 'Repsol', categoria: 'Comida > Bocadillos' },
    { origen: 'agente_revisar:t' },
    'Guardado para revisar (comprueba la categoría): 8,00 € en Repsol (Comida > Bocadillos, Tarjeta). Revísalo en Registros > Capturas.',
  ],
  [
    { importe: 12, comercio: 'Bar Luna' },
    { origen: 'agente_revisar:ntp', detalle2: 'Bar Luna' },
    'Guardado para revisar (comercio nuevo, comprueba la categoría, comprueba la forma de pago): 12,00 € en Bar Luna (Otros Gastos > Bar Luna, Revolut). Revísalo en Registros > Capturas.',
  ],
  [
    { importe: 5, categoria: 'Coche > Parking', pago: 'Efectivo' },
    { origen: 'agente', detalle2: '' },
    'Guardado: 5,00 € en Parking (Coche > Parking, Efectivo).',
  ],
  [
    { comercio: 'Mercadona' },
    { origen: 'agente_revisar:i', cantidad: 0 },
    'Guardado para revisar (falta el importe): sin importe en Mercadona (Comida > Supermercado, Revolut). Revísalo en Registros > Capturas.',
  ],
  [
    { importe: 40, comercio: 'Mercadona', pago: 'Joyntlanda' },
    { origen: 'agente', cantidad: 20 },
    'Guardado: 20,00 € (mitad de 40,00 €) en Mercadona (Comida > Supermercado, Joyntlanda).',
  ],
  [
    {
      categoria: 'Comida > Restaurantes',
      nota: '1.200 JPY',
      pago: 'Revolut',
    },
    { origen: 'agente_revisar:i', cantidad: 0, detalle1: '1.200 JPY' },
    'Guardado para revisar (falta el importe): sin importe en Restaurantes (Comida > Restaurantes, Revolut). Revísalo en Registros > Capturas.',
  ],
  [
    { importe: 3, comercio: 'Mercadona', pago: 'Revolut', dia: '2026-12-24' },
    { origen: 'agente', fecha: '2026-12-24T00:00:00.000Z' },
    'Guardado: 3,00 € en Mercadona, ayer (Comida > Supermercado, Revolut).',
  ],
  [
    { importe: 3, comercio: 'Mercadona', etiquetas: ['Viaje', 'barbacoa'] },
    { origen: 'agente', tags: ['viaje', 'barbacoa'] },
    'Guardado: 3,00 € en Mercadona (Comida > Supermercado, Revolut). Etiqueta nueva: barbacoa.',
  ],
  [
    { importe: 3, comercio: 'Mercadona', etiquetas: ['barbacoa', 'verano'] },
    { origen: 'agente', tags: ['barbacoa', 'verano'] },
    'Guardado: 3,00 € en Mercadona (Comida > Supermercado, Revolut). Etiquetas nuevas: barbacoa, verano.',
  ],
  [
    { importe: 8, comercio: 'Ferretería Sol' },
    { origen: 'agente_revisar:s', cantidad: 4 },
    'Guardado para revisar (cuenta compartida, guardada la mitad): 4,00 € (mitad de 8,00 €) en Ferretería Sol (Casa > Obras, Joyntlanda). Revísalo en Registros > Capturas.',
  ],
  [
    { comercio: 'Ferretería Sol' },
    { origen: 'agente_revisar:is', cantidad: 0 },
    'Guardado para revisar (falta el importe, cuenta compartida, guardada la mitad): sin importe en Ferretería Sol (Casa > Obras, Joyntlanda). Revísalo en Registros > Capturas.',
  ],
];

describe('saveForAgent', () => {
  it.each(ROWS)('%j', async (sent, stored, message) => {
    const outcome = await save(sent);
    expect(outcome.message).toBe(message);
    expect(outcome.status).toBe(
      stored.origen === 'agente' ? 'saved' : 'needs_review',
    );
    expect(insertMock).toHaveBeenCalledTimes(1);
    expect(inserted()).toMatchObject(stored);
    expect(insertMock.mock.calls[0].slice(1)).toEqual([
      'user-1',
      authorWith('key-1'),
      DB,
    ]);
  });

  it('answers with the entry as it was stored, without another query', async () => {
    const outcome = await save({
      importe: 12.51,
      comercio: 'mercadona',
      pago: 'joyntlanda',
      quien: 'marta',
      etiquetas: ['VIAJE'],
      dato: { valor: 2, unidad: 'kg' },
      dudoso: true,
    });
    expect(outcome).toMatchObject({
      status: 'needs_review',
      reasons: ['agente_dudoso'],
      entry: {
        id: 'e-new',
        importe: 12.51,
        mi_parte: 6.255,
        comercio: 'Mercadona',
        categoria: 'Comida > Supermercado',
        pago: 'Joyntlanda',
        dia: '2026-12-25',
        hora: '18:30',
        accion: 'Gasto',
        nota: null,
        etiquetas: ['viaje'],
        dato: { valor: 2, unidad: 'kg' },
        quien: 'Marta',
        por_revisar: true,
        motivos: ['El agente no estaba seguro'],
      },
    });
    expect(readMock).not.toHaveBeenCalled();
  });

  it('stores a purchase said just after midnight on the new day', async () => {
    const outcome = await save(
      { importe: 3, comercio: 'Mercadona' },
      { now: new Date('2026-12-25T23:10:00Z') },
    );
    expect(inserted().fecha).toBe('2026-12-26T00:00:00.000Z');
    expect(outcome).toMatchObject({ entry: { dia: '2026-12-26', hora: null } });
  });

  it('marks the same purchase of the same day and gives the other entry', async () => {
    similarMock.mockResolvedValue({
      entry: { id: 'e-old' } as ExistingEntrySummary,
      score: 1,
    });
    readMock.mockResolvedValue(MERCADONA);
    const outcome = await save({ importe: 3, comercio: 'Mercadona' });
    expect(inserted().origen).toBe('agente_revisar:d');
    expect(outcome).toMatchObject({
      status: 'needs_review',
      message:
        'Guardado para revisar (puede estar repetido): 3,00 € en Mercadona (Comida > Supermercado, Revolut). Revísalo en Registros > Capturas.',
      similar: { id: 'e-old', importe: 3, hora: '10:00' },
    });
    expect(readMock).toHaveBeenCalledWith({ id: 'e-old' }, 'user-1', DB);
  });

  it('asks for the same day only, for the whole payment', async () => {
    await save({ importe: 40, comercio: 'MERCADONA', pago: 'Joyntlanda' });
    expect(similarMock).toHaveBeenCalledWith(
      {
        fecha: '2026-12-25',
        hora: 18,
        minuto: 30,
        comercios: ['MERCADONA', 'Mercadona'],
        que: 'Supermercado',
        maxDayDifference: 0,
        byDueDate: true,
        cantidad: 40,
        plataforma_pago: 'Joyntlanda',
      },
      'user-1',
      'Gasto',
      DB,
    );
  });

  it.each([
    ['no shop was named', { categoria: 'Coche > Parking' }, 'Parking'],
    ['the shop has no letter in its name', { comercio: '24/7' }, 'Snacks'],
  ])('compares Qué when %s', async (_name, sent, que) => {
    await save({ importe: 5, ...sent });
    expect(similarMock.mock.calls[0][0]).toMatchObject({ comercios: [], que });
  });

  it('looks for a refund among the refunds', async () => {
    await save({ importe: 5, comercio: 'Mercadona', accion: 'Ingreso' });
    expect(similarMock.mock.calls[0][2]).toBe('Ingreso');
  });

  it('answers a repeated request with the first entry', async () => {
    readMock.mockResolvedValue(MERCADONA);
    const outcome = await save(
      { importe: 3, comercio: 'Mercadona' },
      { idempotencyKey: 'one' },
    );
    expect(outcome).toMatchObject({
      status: 'duplicate',
      message:
        'Este movimiento ya estaba guardado: 3,00 € en Mercadona (Comida > Supermercado, Revolut). No se ha añadido nada.',
      entry: { id: 'e-old' },
    });
    expect(readMock).toHaveBeenCalledWith(
      { contentHash: expect.stringMatching(/^[0-9a-f]{64}$/) },
      'user-1',
    );
    expect(insertMock).not.toHaveBeenCalled();
    expect(limitMock).not.toHaveBeenCalled();
  });

  it('takes the same key as new the next day, for other content and for another agent', async () => {
    const body = { importe: 3, comercio: 'Mercadona' };
    const idempotencyKey = 'one';
    await save(body, { idempotencyKey });
    await save(body, {
      idempotencyKey,
      now: new Date('2026-12-26T17:30:00Z'),
    });
    await save({ ...body, importe: 4 }, { idempotencyKey });
    await save(body, { idempotencyKey, keyId: 'key-2' });
    // An hour later, in another order and with a blank field: the same one.
    await save(
      { nota: '', comercio: 'Mercadona', importe: 3 },
      { idempotencyKey, now: new Date('2026-12-25T18:30:00Z') },
    );
    const hashes = [0, 1, 2, 3, 4].map((call) => inserted(call).content_hash);
    expect(new Set(hashes.slice(0, 4)).size).toBe(4);
    expect(hashes[4]).toBe(hashes[0]);
  });

  it('stores no hash without an Idempotency-Key', async () => {
    await save({ importe: 3, comercio: 'Mercadona' });
    expect(inserted().content_hash).toBeUndefined();
    expect(readMock).not.toHaveBeenCalled();
  });

  it('answers with the winner when the same request arrives twice at once', async () => {
    insertMock.mockRejectedValue(
      Object.assign(new Error('duplicate key'), { code: '23505' }),
    );
    readMock.mockResolvedValueOnce(null).mockResolvedValueOnce(MERCADONA);
    expect(
      await save(
        { importe: 3, comercio: 'Mercadona' },
        { idempotencyKey: 'one' },
      ),
    ).toMatchObject({ status: 'duplicate', entry: { id: 'e-old' } });
  });

  it('passes on every other error of the database', async () => {
    insertMock.mockRejectedValue(new Error('down'));
    await expect(
      save({ importe: 3, comercio: 'Mercadona' }, { idempotencyKey: 'one' }),
    ).rejects.toThrow('down');
  });

  it('saves nothing over the daily limit, and does not count what was refused', async () => {
    limitMock.mockResolvedValue(limit(false));
    expect(await save({ importe: 3, comercio: 'Mercadona' })).toEqual({
      status: 'rate_limited',
      message:
        'Límite diario alcanzado: un agente puede guardar 100 movimientos al día. No se ha guardado nada.',
      retryAfter: 3600,
    });
    expect(insertMock).not.toHaveBeenCalled();
    expect(limitMock).toHaveBeenCalledWith('agent-save:key-1', {
      maxRequests: 100,
      windowMs: 86_400_000,
    });

    limitMock.mockClear();
    await save({ importe: 0 });
    await save({ importe: 3, pago: 'cash' });
    expect(limitMock).not.toHaveBeenCalled();
  });

  it('is saved although the category could not be added to the list', async () => {
    ensureMock.mockRejectedValue(new Error('down'));
    expect(await save({ importe: 3, comercio: 'Mercadona' })).toMatchObject({
      status: 'saved',
    });
    expect(ensureMock).toHaveBeenCalledWith('user-1', 'Comida');
  });

  it.each([
    [
      { importe: 3, pago: 'cash' },
      'pago',
      'No conozco la forma de pago «cash». No se ha guardado nada. Usa una de estas: Revolut, Tarjeta, Efectivo, Joyntlanda.',
    ],
    [
      { importe: 3, quien: 'Ana' },
      'quien',
      'No conozco a «Ana». No se ha guardado nada. Usa uno de estos nombres: Yo, Marta.',
    ],
    [
      { importe: 3, categoria: 'Salud' },
      'categoria',
      '«Salud» no es «Categoría > Qué». No se ha guardado nada. Usa una de estas, seguida de «> Qué»: Comida, Casa, Coche, Salud, Ocio.',
    ],
  ])('refuses %j and inserts nothing', async (sent, field, message) => {
    expect(await save(sent)).toMatchObject({
      status: 'invalid',
      field,
      message,
      allowed: expect.any(Array),
    });
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('refuses a mistake in the form before it asks the database', async () => {
    expect(await save({ cantidad: 3 })).toMatchObject({
      status: 'invalid',
      field: 'cantidad',
    });
    expect(listUsedPairs).not.toHaveBeenCalled();
  });

  it('never teaches the app a name', async () => {
    await save({ importe: 12, comercio: 'Bar Luna' });
    expect(recordMerchantSeen).not.toHaveBeenCalled();
    expect(inserted().merchant_id).toBeUndefined();
  });
});
