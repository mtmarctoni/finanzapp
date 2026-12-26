/** @jest-environment node */

import { z } from 'zod';

import * as unknown from '@/app/api/v1/agent/[[...path]]/route';
import * as entries from '@/app/api/v1/agent/entries/route';
import * as guide from '@/app/api/v1/agent/guide/route';
import * as openapi from '@/app/api/v1/agent/openapi.json/route';
import { loadGuide } from '@/lib/agent/lists';
import { saveForAgent, type SaveOutcome } from '@/lib/agent/save';
import {
  errorAnswerSchema,
  type AgentEntry,
  type Guide,
} from '@/lib/agent/schema';
import { verifyApiKey } from '@/lib/api-keys';
import { noteRefusedTry } from '@/lib/entries/repo';
import { logger } from '@/lib/logger';

// The real key check and the real limit per minute run.
jest.mock('@/lib/api-keys', () => ({ verifyApiKey: jest.fn() }));
jest.mock('@/lib/agent/lists', () => ({ loadGuide: jest.fn() }));
jest.mock('@/lib/agent/save', () => ({ saveForAgent: jest.fn() }));
jest.mock('@/lib/entries/repo', () => ({ noteRefusedTry: jest.fn() }));
jest.mock('@/lib/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

const verifyMock = jest.mocked(verifyApiKey);
const guideMock = jest.mocked(loadGuide);
const saveMock = jest.mocked(saveForAgent);
const noteMock = jest.mocked(noteRefusedTry);

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const METHODS: Method[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const ROUTES = { guide, entries, openapi, unknown };
const KEY = { 'x-api-key': 'fa_agent_1' };

const GUIDE: Guide = {
  status: 'ok',
  message: 'Hoy es viernes, 2026-12-25, y son las 18:30 en Madrid.',
  hoy: { dia: '2026-12-25', dia_semana: 'viernes', hora: '18:30' },
  categorias: ['Comida > Supermercado'],
  categorias_base: ['Comida'],
  pagos: ['Revolut'],
  comercios: ['Mercadona'],
  etiquetas: [],
  personas: ['Yo'],
  por_revisar: 0,
};

const ENTRY: AgentEntry = {
  id: 'e-1',
  importe: 43.2,
  comercio: 'Mercadona',
  categoria: 'Comida > Supermercado',
  pago: 'Revolut',
  dia: '2026-12-25',
  hora: '18:30',
  accion: 'Gasto',
  nota: null,
  etiquetas: [],
  dato: null,
  quien: 'Yo',
  por_revisar: false,
  motivos: [],
};

const OUTCOMES = {
  saved: {
    status: 'saved',
    message: 'Guardado: 43,20 € en Mercadona.',
    entry: ENTRY,
    reasons: [],
  },
  needs_review: {
    status: 'needs_review',
    message: 'Guardado para revisar (puede estar repetido).',
    entry: { ...ENTRY, por_revisar: true, motivos: ['Posible duplicado'] },
    similar: { ...ENTRY, id: 'e-0' },
    reasons: ['duplicado'],
  },
  duplicate: {
    status: 'duplicate',
    message: 'Este movimiento ya estaba guardado.',
    entry: ENTRY,
  },
  invalid: {
    status: 'invalid',
    message: 'No conozco la forma de pago «cash». No se ha guardado nada.',
    field: 'pago',
    allowed: ['Revolut'],
  },
  rate_limited: {
    status: 'rate_limited',
    message: 'Límite diario alcanzado.',
    retryAfter: 3600,
  },
} satisfies Record<SaveOutcome['status'], SaveOutcome>;

const BODY = { importe: 43.2, comercio: 'Mercadona' };

const ERROR = {
  status: 'error',
  message:
    'Error inesperado en FinanzApp. No se ha guardado nada; inténtalo de nuevo.',
};

type JsonSchema = Parameters<typeof z.fromJSONSchema>[0];

/** For each operation and HTTP status, the answer that the description names. */
let described: Record<string, Record<string, JsonSchema>>;

beforeAll(async () => {
  const response = openapi.GET(
    new Request('http://localhost/api/v1/agent/openapi.json'),
  );
  const { paths } = await response.json();
  const answers = (operation: {
    responses: Record<
      string,
      { content: { 'application/json': { schema: JsonSchema } } }
    >;
  }) =>
    Object.fromEntries(
      Object.entries(operation.responses).map(([status, { content }]) => [
        status,
        content['application/json'].schema,
      ]),
    );
  described = {
    getGuide: answers(paths['/api/v1/agent/guide'].get),
    saveEntry: answers(paths['/api/v1/agent/entries'].post),
  };
});

async function read(response: Response) {
  expect(response.headers.get('content-type')).toContain('application/json');
  expect(response.headers.get('cache-control')).toBe('no-store');
  return { response, body: await response.json() };
}

/** Reads an answer, and checks it against the description of its status. */
async function readAs(operation: string, response: Response) {
  const answer = await read(response);
  const schema = described[operation][response.status];
  expect(schema).toBeDefined();
  // Every object there is strict: a field it does not name fails here.
  expect(z.fromJSONSchema(schema).parse(answer.body)).toEqual(answer.body);
  return answer;
}

const getGuide = async (headers: Record<string, string> = KEY) =>
  await readAs(
    'getGuide',
    await guide.GET(
      new Request('http://localhost/api/v1/agent/guide', { headers }),
    ),
  );

const save = async (
  headers: Record<string, string> = {},
  body: string = JSON.stringify(BODY),
) =>
  await readAs(
    'saveEntry',
    await entries.POST(
      new Request('http://localhost/api/v1/agent/entries', {
        method: 'POST',
        headers: { ...KEY, ...headers },
        body,
      }),
    ),
  );

beforeEach(() => {
  jest.clearAllMocks();
  verifyMock.mockImplementation(async (key) =>
    key.endsWith('revoked')
      ? null
      : { userId: 'user-1', keyId: key, keyName: 'Atlas' },
  );
  guideMock.mockResolvedValue(GUIDE);
  saveMock.mockResolvedValue(OUTCOMES.saved);
  noteMock.mockResolvedValue();
});

describe('the key', () => {
  it.each([
    [{}, 401, 'unauthorized'],
    [{ 'x-api-key': 'fa_1' }, 403, 'wrong_key'],
    [{ 'x-api-key': 'fa_agent_revoked' }, 401, 'unauthorized'],
    [
      { 'x-api-key': 'fa_1', authorization: 'Bearer fa_agent_revoked' },
      401,
      'unauthorized',
    ],
    [{ authorization: 'Bearer fa_agent_1' }, 200, 'ok'],
  ])('the guide with %j answers %i', async (headers, http, status) => {
    const { response, body } = await getGuide(headers);
    expect(response.status).toBe(http);
    expect(body.status).toBe(status);
    expect(guideMock).toHaveBeenCalledTimes(http === 200 ? 1 : 0);
  });

  it('says which key is needed, without a database query', async () => {
    const wrong = await getGuide({ 'x-api-key': 'fa_1' });
    expect(wrong.body.message).toBe(
      'Esta clave no es para un agente. Crea una con «Para un agente» en FinanzApp > Perfil > Claves API. No se ha guardado nada.',
    );
    const none = await getGuide({});
    expect(none.body.message).toBe(
      'Falta la clave o ya no es válida. Crea una con «Para un agente» en FinanzApp > Perfil > Claves API. No se ha guardado nada.',
    );
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it('saves nothing without an agent key', async () => {
    const { response } = await save({ 'x-api-key': 'fa_1' });
    expect(response.status).toBe(403);
    expect(saveMock).not.toHaveBeenCalled();
  });
});

describe('the guide', () => {
  it('is the guide of the owner of the key', async () => {
    const { body } = await getGuide();
    expect(body).toEqual(GUIDE);
    expect(guideMock).toHaveBeenCalledWith('user-1', expect.any(Date));
  });
});

describe('a save', () => {
  it.each([
    ['saved', 201],
    ['needs_review', 201],
    ['duplicate', 200],
    ['invalid', 422],
    ['rate_limited', 429],
  ] as const)('that is %s answers %i', async (status, http) => {
    saveMock.mockResolvedValue(OUTCOMES[status]);
    const { response, body } = await save();
    expect(response.status).toBe(http);
    const { reasons: _, ...answer } = { reasons: [], ...OUTCOMES[status] };
    expect(body).toEqual(answer);
  });

  it('says in the headers when the limit of the day is over', async () => {
    saveMock.mockResolvedValue(OUTCOMES.rate_limited);
    const { response } = await save();
    expect(response.headers.get('retry-after')).toBe('3600');
  });

  it('passes the Idempotency-Key on, and an empty text without one', async () => {
    await save({ 'idempotency-key': 'compra-1' });
    expect(saveMock).toHaveBeenLastCalledWith({
      userId: 'user-1',
      author: {
        via: 'agent',
        key: { id: 'fa_agent_1', name: 'Atlas' },
        sent: JSON.stringify(BODY),
      },
      body: BODY,
      idempotencyKey: 'compra-1',
    });
    await save();
    expect(saveMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ idempotencyKey: '' }),
    );
  });

  it.each(['{"importe": 43.2', ''])(
    'answers broken JSON with 400: %j',
    async (text) => {
      const { response, body } = await save({}, text);
      expect(response.status).toBe(400);
      expect(body).toEqual({
        status: 'invalid',
        message: 'El texto recibido no es JSON. No se ha guardado nada.',
      });
      expect(saveMock).not.toHaveBeenCalled();
    },
  );
});

describe('a refused try', () => {
  const BROKEN = '{"importe": 43.2';

  it.each([
    ['invalid', JSON.stringify(BODY), 422],
    ['rate_limited', JSON.stringify(BODY), 429],
    ['saved', BROKEN, 400],
  ] as const)(
    'is noted with what was sent and answered: %s, %s',
    async (status, text, http) => {
      saveMock.mockResolvedValue(OUTCOMES[status]);
      const { response, body } = await save({}, text);
      expect(response.status).toBe(http);
      expect(noteMock).toHaveBeenCalledTimes(1);
      expect(noteMock).toHaveBeenCalledWith({
        userId: 'user-1',
        author: {
          via: 'agent',
          key: { id: 'fa_agent_1', name: 'Atlas' },
          sent: text,
        },
        reason: body.message,
      });
    },
  );

  it.each(['saved', 'needs_review', 'duplicate'] as const)(
    'is not one that is %s',
    async (status) => {
      saveMock.mockResolvedValue(OUTCOMES[status]);
      await save();
      expect(noteMock).not.toHaveBeenCalled();
    },
  );

  it('is not a wrong key or an error in FinanzApp', async () => {
    await save({ 'x-api-key': 'fa_1' });
    await save({ 'x-api-key': 'fa_agent_revoked' });
    saveMock.mockRejectedValueOnce(new Error('db down'));
    await save();
    expect(noteMock).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid', JSON.stringify(BODY)],
    ['rate_limited', JSON.stringify(BODY)],
    ['saved', BROKEN],
  ] as const)(
    'gets the same answer when it cannot be noted: %s, %s',
    async (status, text) => {
      saveMock.mockResolvedValue(OUTCOMES[status]);
      const noted = await save({}, text);
      noteMock.mockRejectedValueOnce(new Error('db down'));
      const notNoted = await save({}, text);

      expect(notNoted.response.status).toBe(noted.response.status);
      expect(notNoted.body).toEqual(noted.body);
      expect(notNoted.response.headers.get('retry-after')).toBe(
        noted.response.headers.get('retry-after'),
      );
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith(
        '[Agent] Refused try not noted',
        { keyId: 'fa_agent_1', error: 'db down' },
      );
    },
  );
});

describe('trouble', () => {
  it('answers in JSON when the database is down', async () => {
    verifyMock.mockRejectedValueOnce(new Error('db down'));
    const atTheKey = await save();
    expect(atTheKey.response.status).toBe(500);
    expect(atTheKey.body).toEqual(ERROR);

    saveMock.mockRejectedValueOnce(new Error('db down'));
    const atTheSave = await save();
    expect(atTheSave.response.status).toBe(500);
    expect(atTheSave.body).toEqual(ERROR);

    guideMock.mockRejectedValueOnce(new Error('db down'));
    const atTheGuide = await getGuide();
    expect(atTheGuide.response.status).toBe(500);
    expect(atTheGuide.body).toEqual(ERROR);
  });

  it('stops an agent after 60 requests in a minute, and says for how long', async () => {
    const busy = { 'x-api-key': 'fa_agent_busy' };
    // The limit counts both addresses together.
    for (let i = 0; i < 30; i += 1) {
      expect((await getGuide(busy)).response.status).toBe(200);
      expect((await save(busy)).response.status).toBe(201);
    }
    const { response, body } = await save(busy);
    expect(response.status).toBe(429);
    expect(body).toEqual({
      status: 'rate_limited',
      message: `Demasiadas peticiones seguidas. Espera ${body.retryAfter} s. No se ha guardado nada.`,
      retryAfter: expect.any(Number),
    });
    expect(body.retryAfter).toBeGreaterThan(0);
    expect(body.retryAfter).toBeLessThanOrEqual(60);
    expect(response.headers.get('retry-after')).toBe(String(body.retryAfter));
    expect(saveMock).toHaveBeenCalledTimes(30);
    expect(noteMock).not.toHaveBeenCalled();

    expect((await getGuide()).response.status).toBe(200);
  });
});

describe('the log', () => {
  it('has the key, the entry and the reasons', async () => {
    saveMock.mockResolvedValue(OUTCOMES.needs_review);
    await save();
    expect(logger.info).toHaveBeenCalledWith('[Agent] needs_review', {
      keyId: 'fa_agent_1',
      entryId: 'e-1',
      review: ['duplicado'],
    });
  });

  it('keeps shops and amounts out of the log', async () => {
    for (const outcome of Object.values(OUTCOMES)) {
      saveMock.mockResolvedValue(outcome);
      await save();
    }
    await save({}, '{"comercio": "Mercadona", "importe": 43.2');
    saveMock.mockRejectedValueOnce(new Error('db down'));
    await save();

    const calls = [logger.info, logger.warn, logger.error].flatMap(
      (log) => jest.mocked(log).mock.calls,
    );
    expect(calls.length).toBeGreaterThan(5);
    const text = JSON.stringify(calls);
    expect(text).not.toContain('Mercadona');
    expect(text).not.toMatch(/43[.,]2/);
  });
});

describe('what does not exist', () => {
  const NOT_FOUND = {
    status: 'not_found',
    message:
      'Esta dirección no existe. Las que hay están en /api/v1/agent/openapi.json. No se ha guardado nada.',
  };

  it.each(METHODS)(
    '%s to an unknown address answers in JSON',
    async (method) => {
      const { response, body } = await read(await ROUTES.unknown[method]());
      expect(response.status).toBe(404);
      expect(body).toEqual(NOT_FOUND);
      expect(errorAnswerSchema.parse(body)).toEqual(body);
    },
  );

  it.each([
    ['guide', 'POST'],
    ['guide', 'PUT'],
    ['guide', 'PATCH'],
    ['guide', 'DELETE'],
    ['entries', 'GET'],
    ['entries', 'PUT'],
    ['entries', 'PATCH'],
    ['entries', 'DELETE'],
    ['openapi', 'POST'],
    ['openapi', 'PUT'],
    ['openapi', 'PATCH'],
    ['openapi', 'DELETE'],
  ] as const)('%s has no %s and says so in JSON', async (address, method) => {
    const handlers = ROUTES[address] as unknown as Record<
      Method,
      () => Promise<Response>
    >;
    const { response, body } = await read(await handlers[method]());
    expect(response.status).toBe(404);
    expect(body).toEqual(NOT_FOUND);
    expect(verifyMock).not.toHaveBeenCalled();
  });
});
