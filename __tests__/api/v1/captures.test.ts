/** @jest-environment node */

import { generateObject } from 'ai';
import { NextRequest } from 'next/server';

import { POST } from '@/app/api/v1/captures/route';
import { raceFreeProviders } from '@/lib/ai/fallback';
import { checkRateLimit } from '@/lib/ai/rate-limit';
import { authenticateApiRequest } from '@/lib/api-auth';
import { listPaymentPlatforms, withCaptureLock } from '@/lib/captures/repo';
import { insertEntry } from '@/lib/entries/repo';
import { recordMerchantSeen } from '@/lib/merchants/repo';
import {
  findEntryByContentHash,
  findSimilarReceiptEntry,
  type ExistingEntrySummary,
} from '@/lib/receipts/dedupe';
import { resolveMerchantClassification } from '@/lib/receipts/resolve';
import { ensureCategory } from '@/lib/server-data';

jest.mock('ai', () => ({ generateObject: jest.fn() }));
jest.mock('@/lib/ai/fallback', () => ({ raceFreeProviders: jest.fn() }));
jest.mock('@/lib/ai/rate-limit', () => ({
  checkRateLimit: jest.fn(),
  getRateLimitHeaders: jest.fn(() => ({ 'X-RateLimit-Limit': '6' })),
}));
jest.mock('@/lib/api-auth', () => ({ authenticateApiRequest: jest.fn() }));
/** The transaction client `withCaptureLock` hands to the locked section. */
const LOCKED_DB = { query: jest.fn() };
jest.mock('@/lib/captures/repo', () => ({
  listPaymentPlatforms: jest.fn(),
  withCaptureLock: jest.fn(),
}));
jest.mock('@/lib/entries/repo', () => ({
  insertEntry: jest.fn(),
  // The real predicate: the race between two identical uploads depends on it.
  isUniqueViolation: (error: unknown) =>
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === '23505',
}));
jest.mock('@/lib/merchants/repo', () => ({ recordMerchantSeen: jest.fn() }));
jest.mock('@/lib/receipts/dedupe', () => ({
  findEntryByContentHash: jest.fn(),
  findSimilarReceiptEntry: jest.fn(),
}));
jest.mock('@/lib/receipts/resolve', () => ({
  resolveMerchantClassification: jest.fn(),
}));
jest.mock('@/lib/server-data', () => ({ ensureCategory: jest.fn() }));
jest.mock('@/lib/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

const authMock = authenticateApiRequest as jest.MockedFunction<
  typeof authenticateApiRequest
>;
const rateLimitMock = checkRateLimit as jest.MockedFunction<
  typeof checkRateLimit
>;
const raceMock = raceFreeProviders as jest.MockedFunction<
  typeof raceFreeProviders
>;
// oxlint-disable-next-line typescript/no-deprecated -- mocks the call the code still makes
const generateMock = generateObject as jest.MockedFunction<
  // oxlint-disable-next-line typescript/no-deprecated
  typeof generateObject
>;
const exactMock = findEntryByContentHash as jest.MockedFunction<
  typeof findEntryByContentHash
>;
const similarMock = findSimilarReceiptEntry as jest.MockedFunction<
  typeof findSimilarReceiptEntry
>;
const resolveMock = resolveMerchantClassification as jest.MockedFunction<
  typeof resolveMerchantClassification
>;
const seenMock = recordMerchantSeen as jest.MockedFunction<
  typeof recordMerchantSeen
>;
const insertMock = insertEntry as jest.MockedFunction<typeof insertEntry>;
const platformsMock = listPaymentPlatforms as jest.MockedFunction<
  typeof listPaymentPlatforms
>;
const lockMock = withCaptureLock as jest.MockedFunction<typeof withCaptureLock>;
const categoryMock = ensureCategory as jest.MockedFunction<
  typeof ensureCategory
>;

const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04,
]);

/** A Revolut card payment shown on its detail screen, "Hoy, 14:32". */
const FACTS = {
  documento: 'movimiento',
  movimiento_destacado: false,
  comercio: 'Mercadona',
  cantidad: 43.2,
  moneda: 'EUR',
  cantidad_eur: 43.2,
  fecha: '2026-12-06',
  hora: '14:32',
  direccion: 'gasto',
  signo: '',
  banco: 'Revolut',
  plataforma_pago: 'Mastercard',
  tipo: 'Supermercado',
  detalle1: '',
  confianza: 0.92,
};

const EXISTING: ExistingEntrySummary = {
  id: 'e-old',
  fecha: '2026-12-06',
  tipo: 'Supermercado',
  accion: 'Gasto',
  que: 'Mercadona',
  plataforma_pago: 'Revolut',
  // `numeric` arrives from the driver as a string.
  cantidad: '43.20' as unknown as number,
  detalle1: null,
  detalle2: null,
  quien: 'Yo',
};

function request(
  form: FormData | null = withImage(),
  headers: Record<string, string> = { 'x-api-key': 'sk_test' },
): NextRequest {
  return new NextRequest('http://localhost/api/v1/captures', {
    method: 'POST',
    body: form ?? new FormData(),
    headers,
  });
}

function withImage(bytes: Buffer = PNG): FormData {
  const form = new FormData();
  form.set(
    'image',
    new File([new Uint8Array(bytes)], 'captura.png', { type: 'image/png' }),
  );
  return form;
}

function readAs(facts: Record<string, unknown>) {
  generateMock.mockResolvedValue({
    object: facts,
    usage: { inputTokens: 100, outputTokens: 20 },
  } as never);
  raceMock.mockImplementation(async (operation) => {
    const outcome = await operation({} as never, {
      provider: 'opencode',
      modelId: 'mimo-v2.5-free',
      name: 'MiMo',
      timeoutMs: 1,
    });
    return {
      success: true,
      result: outcome.result,
      provider: 'opencode',
      model: 'mimo-v2.5-free',
      costUsd: 0,
      inputTokens: 100,
      outputTokens: 20,
    };
  });
}

async function send(req: NextRequest = request()) {
  const res = await POST(req);
  return { res, body: await res.json() };
}

beforeAll(() => {
  // Only `Date` is faked: "today" in Madrid is 6 Dec 2026 for every test.
  jest.useFakeTimers({
    now: new Date('2026-12-06T13:40:00Z'),
    doNotFake: [
      'nextTick',
      'setImmediate',
      'setTimeout',
      'setInterval',
      'clearTimeout',
      'clearInterval',
      'queueMicrotask',
    ],
  });
});

afterAll(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
  authMock.mockResolvedValue({ userId: 'user-1', keyId: 'key-1' });
  rateLimitMock.mockResolvedValue({
    allowed: true,
    limit: 6,
    remaining: 5,
    resetTime: Date.now() + 60_000,
    retryAfter: 60,
  });
  exactMock.mockResolvedValue(null);
  similarMock.mockResolvedValue(null);
  platformsMock.mockResolvedValue(['Tarjeta', 'Revolut', 'Efectivo']);
  resolveMock.mockImplementation(async (input) => ({
    tipo: 'Supermercado',
    plataforma_pago: input.modelPlataformaPago,
    source: 'model',
    merchantId: null,
    trusted: false,
    plataforma_recordada: '',
  }));
  seenMock.mockResolvedValue({
    id: 'm-1',
    canonical_name: 'Mercadona',
    normalized_name: 'mercadona',
    tipo: 'Supermercado',
    plataforma_pago: 'Revolut',
    veces_visto: 1,
    veces_confirmado: 0,
    veces_corregido: 0,
  });
  insertMock.mockResolvedValue('e-new');
  lockMock.mockImplementation(async (_userId, fn) => await fn(LOCKED_DB));
  categoryMock.mockResolvedValue('Supermercado');
  readAs(FACTS);
});

describe('POST /api/v1/captures: access', () => {
  it('rejects a missing or wrong API key with a message', async () => {
    authMock.mockResolvedValue(null);
    const { res, body } = await send();
    expect(res.status).toBe(401);
    expect(body.status).toBe('unauthorized');
    expect(body.message).toContain('X-API-Key');
    expect(raceMock).not.toHaveBeenCalled();
  });

  it('answers in JSON with a message when the key lookup itself fails', async () => {
    authMock.mockRejectedValue(new Error('db down'));
    const { res, body } = await send();
    expect(res.status).toBe(500);
    expect(body.status).toBe('error');
    expect(body.message).toContain('No se ha guardado nada');
    expect(raceMock).not.toHaveBeenCalled();
  });

  it('rate limits per user with a message that says how long to wait', async () => {
    rateLimitMock.mockResolvedValue({
      allowed: false,
      limit: 6,
      remaining: 0,
      resetTime: Date.now() + 30_000,
      retryAfter: 30,
    });
    const { res, body } = await send();
    expect(res.status).toBe(429);
    expect(body.status).toBe('rate_limited');
    expect(body.message).toContain('30 s');
    expect(rateLimitMock).toHaveBeenCalledWith(
      'capture:user-1',
      expect.any(Object),
    );
    expect(raceMock).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/captures: upload problems', () => {
  it('asks for multipart', async () => {
    const req = new NextRequest('http://localhost/api/v1/captures', {
      method: 'POST',
      body: JSON.stringify({ image: 'x' }),
      headers: { 'content-type': 'application/json', 'x-api-key': 'k' },
    });
    const { res, body } = await send(req);
    expect(res.status).toBe(400);
    expect(body.status).toBe('invalid_image');
    expect(body.message).toContain('campo image');
  });

  it('asks for the image field', async () => {
    const { res, body } = await send(request(new FormData()));
    expect(res.status).toBe(400);
    expect(body.status).toBe('invalid_image');
  });

  it('rejects a file that is not an image', async () => {
    const { res, body } = await send(
      request(withImage(Buffer.from('<html></html>'))),
    );
    expect(res.status).toBe(415);
    expect(body.message).toContain('no es una imagen');
  });

  it('rejects an oversized image and suggests JPEG', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(4_194_304, 0x41)]);
    const { res, body } = await send(request(withImage(big)));
    expect(res.status).toBe(413);
    expect(body.message).toContain('JPEG');
  });

  it('turns away a body declared too big without reading it', async () => {
    const req = request(withImage(), {
      'x-api-key': 'sk_test',
      'content-length': String(4_194_304 + 64 * 1024 + 1),
    });
    const read = jest.spyOn(req, 'formData');
    const { res, body } = await send(req);
    expect(res.status).toBe(413);
    expect(body.status).toBe('invalid_image');
    expect(body.message).toContain('JPEG');
    expect(read).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/captures: saving rules', () => {
  it('saves a confident read straight away as captura', async () => {
    const { res, body } = await send();
    expect(res.status).toBe(201);
    expect(body.status).toBe('saved');
    expect(body.message).toBe('Guardado: 43,20 € en Mercadona (Supermercado).');
    expect(body.entry).toMatchObject({
      id: 'e-new',
      origen: 'captura',
      accion: 'Gasto',
      cantidad: 43.2,
      plataforma_pago: 'Revolut',
      fecha: '2026-12-06T13:32:00.000Z',
    });
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        origen: 'captura',
        content_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
        merchant_id: 'm-1',
        confianza: 0.92,
        quien: 'Yo',
      }),
      'user-1',
      LOCKED_DB,
    );
  });

  it('matches the bank to the owner platform label', async () => {
    readAs({ ...FACTS, banco: 'revolut' });
    await send();
    expect(resolveMock).toHaveBeenCalledWith(
      expect.objectContaining({ modelPlataformaPago: 'Revolut' }),
    );
  });

  it('uses the bank name when no owner label corresponds', async () => {
    readAs({ ...FACTS, banco: 'Wirex' });
    const { body } = await send();
    expect(body.entry.plataforma_pago).toBe('Wirex');
  });

  it('falls back to Tarjeta when nothing names a platform', async () => {
    readAs({ ...FACTS, banco: '', plataforma_pago: '' });
    const { body } = await send();
    expect(body.entry.plataforma_pago).toBe('Tarjeta');
  });

  it('lets merchant memory decide the category', async () => {
    resolveMock.mockResolvedValue({
      tipo: 'Hogar',
      plataforma_pago: 'Revolut',
      source: 'memory',
      merchantId: 'm-9',
      trusted: true,
      plataforma_recordada: '',
    });
    const { body } = await send();
    expect(body.entry.tipo).toBe('Hogar');
    expect(resolveMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        comercio: 'Mercadona',
        modelTipo: 'Supermercado',
      }),
    );
    expect(categoryMock).toHaveBeenCalledWith('user-1', 'Hogar');
  });

  it('saves a refund as Ingreso and checks duplicates among incoming money', async () => {
    readAs({ ...FACTS, direccion: 'ingreso', comercio: 'Zalando' });
    const { body } = await send();
    expect(body.entry.accion).toBe('Ingreso');
    expect(body.message).toContain('ingreso de 43,20 € de Zalando');
    expect(similarMock).toHaveBeenCalledWith(
      expect.objectContaining({ comercio: 'Zalando', fecha: '2026-12-06' }),
      'user-1',
      'Ingreso',
      LOCKED_DB,
    );
  });

  it.each([
    ['low confidence', { confianza: 0.5 }, 'confianza'],
    [
      'a highlighted movement in a list',
      { documento: 'lista', movimiento_destacado: true },
      'lista',
    ],
    [
      'a foreign amount with no euro charge',
      { moneda: 'USD', cantidad: 12, cantidad_eur: 0 },
      'moneda',
    ],
    ['a missing date', { fecha: '' }, 'fecha'],
    ['a future date', { fecha: '2026-12-20' }, 'fecha'],
    [
      'an amount with no currency at all',
      { moneda: '', cantidad: 1500, cantidad_eur: 1500 },
      'sin_moneda',
    ],
    [
      'an unrecognised currency',
      { moneda: 'pesos', cantidad: 1500, cantidad_eur: 0 },
      'sin_moneda',
    ],
    ['an unknown document label', { documento: 'saldo' }, 'documento'],
    ['an unknown direction', { direccion: 'incoming' }, 'direccion'],
    ['an empty direction', { direccion: '' }, 'direccion'],
    [
      'a payment above 1000 €',
      { cantidad: 1500, cantidad_eur: 1500 },
      'importe_alto',
    ],
    [
      'a sign that contradicts the direction',
      { direccion: 'gasto', signo: '+' },
      'direccion',
    ],
    [
      'a negative amount read as income',
      { direccion: 'ingreso', cantidad: -43.2 },
      'direccion',
    ],
  ])('saves %s for review with its reason', async (_label, facts, reason) => {
    readAs({ ...FACTS, ...facts });
    const { res, body } = await send();
    expect(res.status).toBe(201);
    expect(body.status).toBe('needs_review');
    expect(body.review).toEqual([reason]);
    expect(body.entry.origen).toMatch(/^captura_revisar:[a-z]$/);
    expect(body.message).toMatch(/^Guardado para revisar/);
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({ origen: body.entry.origen }),
      'user-1',
      LOCKED_DB,
    );
  });

  it('words an unconverted foreign amount in its own currency', async () => {
    readAs({ ...FACTS, moneda: 'GBP', cantidad: 4.2, cantidad_eur: 0 });
    const { body } = await send();
    expect(body.entry.cantidad).toBe(0);
    expect(body.entry.detalle2).toBe('Importe original: 4,20 GBP');
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({ cantidad: 0 }),
      'user-1',
      LOCKED_DB,
    );
    expect(body.message).toContain('4,20 GBP en Mercadona');
    expect(body.message).not.toContain('€');
  });

  it('saves a negative amount from the model as its absolute value', async () => {
    readAs({ ...FACTS, cantidad: -43.2, signo: '-' });
    const { body } = await send();
    expect(body.status).toBe('saved');
    expect(body.entry).toMatchObject({ cantidad: 43.2, accion: 'Gasto' });
  });

  it('saves an unknown direction with a plus sign as income, for review', async () => {
    readAs({ ...FACTS, direccion: 'deposit', signo: '+' });
    const { body } = await send();
    expect(body.entry.accion).toBe('Ingreso');
    expect(body.review).toEqual(['direccion']);
    expect(body.message).toContain('no sé si es gasto o ingreso');
  });

  describe('shared account', () => {
    function onSharedAccount() {
      resolveMock.mockImplementation(async () => ({
        tipo: 'Supermercado',
        plataforma_pago: 'Joyntlanda',
        source: 'memory',
        merchantId: 'm-1',
        trusted: true,
        plataforma_recordada: 'Joyntlanda',
      }));
    }

    /** The screenshot names `shown`; the shop's memory says `remembered`. */
    function readVersusMemory(shown: string, remembered: string) {
      resolveMock.mockImplementation(async () => ({
        tipo: 'Supermercado',
        plataforma_pago: shown,
        source: 'memory',
        merchantId: 'm-1',
        trusted: true,
        plataforma_recordada: remembered,
      }));
    }

    // The stored platform decides the stored amount, so the edit form
    // (which doubles any entry on the shared account) shows the screenshot's
    // total. `__tests__/components/finance-form-shared.test.tsx` opens these
    // exact stored entries in the form.
    it('stores the full amount under a bank, flagged, when memory says shared', async () => {
      readVersusMemory('BBVA', 'Joyntlanda');
      readAs({ ...FACTS, banco: 'BBVA', cantidad: 40, cantidad_eur: 40 });
      const { body } = await send();
      expect(body.status).toBe('needs_review');
      expect(body.review).toEqual(['compartido']);
      expect(body.entry).toMatchObject({
        cantidad: 40,
        plataforma_pago: 'BBVA',
        detalle2: '',
      });
      expect(body.message).toContain(
        'puede ser de la cuenta compartida, guardado entero',
      );
    });

    it('stores the half under the shared account, flagged, when memory says a bank', async () => {
      readVersusMemory('Joyntlanda', 'BBVA');
      readAs({ ...FACTS, cantidad: 40, cantidad_eur: 40 });
      const { body } = await send();
      expect(body.review).toEqual(['compartido']);
      expect(body.entry).toMatchObject({
        cantidad: 20,
        plataforma_pago: 'Joyntlanda',
        detalle2: 'mitad de 40,00 €',
      });
      expect(body.message).toContain('cuenta compartida, guardada la mitad');
    });

    it('halves when the shared account is shown and nothing is remembered', async () => {
      readVersusMemory('Joyntlanda', '');
      readAs({ ...FACTS, cantidad: 40, cantidad_eur: 40 });
      const { body } = await send();
      expect(body.review).toEqual(['compartido']);
      expect(body.entry.cantidad).toBe(20);
    });

    it('raises nothing when neither the screen nor memory is the shared account', async () => {
      readVersusMemory('BBVA', 'Revolut');
      readAs({ ...FACTS, cantidad: 40, cantidad_eur: 40 });
      const { body } = await send();
      expect(body.review).toEqual([]);
      expect(body.entry.cantidad).toBe(40);
    });

    it('stores the same half as the form for an odd number of cents', async () => {
      onSharedAccount();
      readAs({ ...FACTS, cantidad: 12.51, cantidad_eur: 12.51 });
      const { body } = await send();
      // The form stores total / 2 unrounded; doubling it gives the total back.
      expect(body.entry.cantidad).toBe(6.255);
      expect(body.entry.cantidad * 2).toBe(12.51);
    });

    it('stores the owner half, says so, and always asks for review', async () => {
      onSharedAccount();
      readAs({ ...FACTS, cantidad: 40, cantidad_eur: 40 });
      const { body } = await send();
      expect(body.status).toBe('needs_review');
      expect(body.review).toEqual(['compartido']);
      expect(body.entry).toMatchObject({
        cantidad: 20,
        plataforma_pago: 'Joyntlanda',
        detalle2: 'mitad de 40,00 €',
      });
      expect(body.message).toContain('20,00 € (mitad de 40,00 €) en Mercadona');
      expect(insertMock).toHaveBeenCalledWith(
        expect.objectContaining({ cantidad: 20 }),
        'user-1',
        LOCKED_DB,
      );
    });

    it('looks for duplicates with the whole payment, not the stored half', async () => {
      onSharedAccount();
      readAs({ ...FACTS, cantidad: 40, cantidad_eur: 40 });
      similarMock.mockResolvedValue({
        entry: { ...EXISTING, cantidad: 20 },
        score: 1,
      });
      const { body } = await send();
      expect(similarMock).toHaveBeenCalledWith(
        expect.objectContaining({ cantidad: 40 }),
        'user-1',
        'Gasto',
        LOCKED_DB,
      );
      expect(body.review).toEqual(['compartido', 'duplicado']);
    });

    it('applies when the description names the shared account', async () => {
      readAs({ ...FACTS, detalle1: 'Cena joyntlanda', cantidad: 43.2 });
      const { body } = await send();
      expect(body.entry.cantidad).toBe(21.6);
      expect(body.review).toEqual(['compartido']);
    });

    it('never splits incoming money', async () => {
      onSharedAccount();
      readAs({ ...FACTS, direccion: 'ingreso' });
      const { body } = await send();
      expect(body.entry.cantidad).toBe(43.2);
      expect(body.review).toEqual([]);
    });

    it('keeps an unconverted shared payment at 0 € and flags both', async () => {
      onSharedAccount();
      readAs({ ...FACTS, moneda: 'USD', cantidad: 30, cantidad_eur: 0 });
      const { body } = await send();
      expect(body.entry.cantidad).toBe(0);
      expect(body.entry.detalle2).toBe('Importe original: 30,00 USD');
      expect(body.review).toEqual(['moneda', 'compartido']);
    });
  });

  it('checks for a similar entry and inserts under the user capture lock', async () => {
    await send();
    expect(lockMock).toHaveBeenCalledWith('user-1', expect.any(Function));
    const locked = lockMock.mock.invocationCallOrder[0];
    expect(similarMock.mock.invocationCallOrder[0]).toBeGreaterThan(locked);
    expect(insertMock.mock.invocationCallOrder[0]).toBeGreaterThan(
      similarMock.mock.invocationCallOrder[0],
    );
  });

  it('saves a possible duplicate for review instead of dropping it', async () => {
    similarMock.mockResolvedValue({ entry: EXISTING, score: 1 });
    const { body } = await send();
    expect(body.status).toBe('needs_review');
    expect(body.review).toEqual(['duplicado']);
    expect(body.message).toContain('puede estar repetido');
    expect(insertMock).toHaveBeenCalledTimes(1);
  });

  it('never converts currencies: a foreign charge uses the euros on screen, flagged', async () => {
    readAs({ ...FACTS, moneda: 'USD', cantidad: 12, cantidad_eur: 11.05 });
    const { body } = await send();
    expect(body.status).toBe('needs_review');
    expect(body.review).toEqual(['moneda']);
    expect(body.message).toContain('comprueba el importe en euros');
    expect(body.entry.cantidad).toBe(11.05);
    expect(body.entry.detalle2).toBe('Importe original: 12,00 USD');
  });

  it('flags a euro read whose euro amounts disagree', async () => {
    readAs({ ...FACTS, moneda: 'EUR', cantidad: 23.8, cantidad_eur: 21.95 });
    const { body } = await send();
    expect(body.status).toBe('needs_review');
    expect(body.review).toEqual(['moneda']);
    expect(body.entry.cantidad).toBe(23.8);
    expect(body.entry.origen).toBe('captura_revisar:m');
  });

  it('does not save the same image twice', async () => {
    exactMock.mockResolvedValue(EXISTING);
    const { res, body } = await send();
    expect(res.status).toBe(200);
    expect(body.status).toBe('duplicate');
    expect(body.message).toContain('ya estaba guardada');
    expect(body.entry).toMatchObject({ id: 'e-old', cantidad: 43.2 });
    expect(raceMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('answers duplicate when an identical upload won the race to insert', async () => {
    insertMock.mockRejectedValue(
      Object.assign(new Error('dup'), { code: '23505' }),
    );
    exactMock.mockResolvedValueOnce(null).mockResolvedValueOnce(EXISTING);
    const { res, body } = await send();
    expect(res.status).toBe(200);
    expect(body.status).toBe('duplicate');
  });

  it.each([
    ['not a payment', { documento: 'otro' }, 'no_es_pago'],
    [
      'a list with nothing highlighted',
      { documento: 'lista', movimiento_destacado: false },
      'varios_movimientos',
    ],
    ['no amount', { cantidad: 0, cantidad_eur: 0 }, 'sin_importe'],
    ['no merchant', { comercio: '  ' }, 'sin_comercio'],
    [
      'an implausible amount',
      { cantidad: 123_456_789, cantidad_eur: 123_456_789 },
      'importe_imposible',
    ],
  ])('saves nothing for %s', async (_label, facts, reason) => {
    readAs({ ...FACTS, ...facts });
    const { res, body } = await send();
    expect(res.status).toBe(422);
    expect(body.status).toBe('unreadable');
    expect(body.reason).toBe(reason);
    expect(body.message).toMatch(/a mano/);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('saves nothing when every free vision model fails', async () => {
    raceMock.mockResolvedValue({
      success: false,
      error: 'all failed',
      attempts: ['MiMo: timeout'],
    });
    const { res, body } = await send();
    expect(res.status).toBe(503);
    expect(body.status).toBe('unavailable');
    expect(body.message).toBe(
      'No he podido leer la captura: ningún modelo ha respondido. No se ha guardado nada; inténtalo en unos minutos o añádelo a mano.',
    );
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('says when to try again when the daily limit is the cause', async () => {
    raceMock.mockResolvedValue({
      success: false,
      error: 'all failed',
      attempts: ['Qwen: tokens per day'],
      dailyLimit: { retryAt: new Date('2026-12-06T16:20:18Z') },
    });
    const { res, body } = await send();
    expect(res.status).toBe(503);
    expect(body).toEqual({
      status: 'unavailable',
      message:
        'Límite diario de capturas alcanzado. Inténtalo a partir de las 17:21 o añádelo a mano. No se ha guardado nada.',
    });
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('only ever races the free vision models', async () => {
    await send();
    expect(raceMock).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ visionOnly: true }),
    );
  });

  it('tells the model what today is in Madrid', async () => {
    await send();
    const call = generateMock.mock.calls[0]?.[0] as { system: string };
    expect(call.system).toContain('"Hoy" es 2026-12-06');
    expect(call.system).toContain('"Ayer" es 2026-12-05');
  });

  it('still saves when remembering the merchant fails', async () => {
    seenMock.mockRejectedValue(new Error('db down'));
    platformsMock.mockRejectedValue(new Error('db down'));
    categoryMock.mockRejectedValue(new Error('db down'));
    const { res, body } = await send();
    expect(res.status).toBe(201);
    expect(body.entry.plataforma_pago).toBe('Revolut');
  });

  it('answers 500 with a message when the save itself fails', async () => {
    insertMock.mockRejectedValue(new Error('db down'));
    const { res, body } = await send();
    expect(res.status).toBe(500);
    expect(body.status).toBe('error');
    expect(body.message).toContain('No se ha guardado nada');
  });
});
