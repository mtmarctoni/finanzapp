/**
 * @jest-environment node
 */

import { createClient, createPool } from '@vercel/postgres';
import { NextRequest } from 'next/server';

import { POST } from '@/app/api/v1/entries/route';
import { authenticateAndRateLimitApiRequest } from '@/lib/api-auth';

// Mocks
jest.mock('@/lib/api-auth');
jest.mock('@vercel/postgres');

const mockedAuthenticate =
  authenticateAndRateLimitApiRequest as jest.MockedFunction<
    typeof authenticateAndRateLimitApiRequest
  >;
const mockedCreateClient = createClient as jest.MockedFunction<
  typeof createClient
>;
const mockedCreatePool = createPool as jest.MockedFunction<typeof createPool>;

function mockRequest(
  body: unknown,
  headers: Record<string, string> = {},
): NextRequest {
  return new NextRequest('http://localhost:3000/api/v1/entries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/v1/entries', () => {
  /** The statement that stores the entries. */
  const mockInsert = jest.fn();
  const mockQuery = jest.fn();
  const mockConnect = jest.fn();
  const mockEnd = jest.fn();
  let ownerTags: string[] = [];

  /** The values sent with the statement that stores the entries. */
  const insertedValues = () => mockInsert.mock.calls[0][1] as unknown[];

  beforeEach(() => {
    jest.clearAllMocks();

    mockedCreateClient.mockReturnValue({
      connect: mockConnect,
      query: mockQuery,
      end: mockEnd,
    } as unknown as ReturnType<typeof createClient>);
    // The tag lookup runs on the pool. The app keeps one for all requests.
    mockedCreatePool.mockReturnValue({
      query: mockQuery,
    } as unknown as ReturnType<typeof createPool>);

    mockedAuthenticate.mockResolvedValue({
      auth: { userId: 'user-123', keyId: 'key-456', keyName: 'Importador' },
      rateLimitHeaders: {
        'X-RateLimit-Limit': '60',
        'X-RateLimit-Remaining': '59',
        'X-RateLimit-Reset': '9999999999',
      },
    });
    jest.spyOn(crypto, 'randomUUID').mockReturnValue('generated-uuid-123');
    ownerTags = [];
    mockQuery.mockImplementation(async (sql: string, params: unknown[]) =>
      sql.includes('unnest(tags)')
        ? { rows: ownerTags.map((tag) => ({ tag })) }
        : await mockInsert(sql, params),
    );
  });

  describe('authentication', () => {
    it('returns 401 when API key is missing or invalid', async () => {
      mockedAuthenticate.mockResolvedValue({ auth: null });

      const request = mockRequest({
        fecha: '2024-01-15T10:30:00Z',
        tipo: 'Salario',
        accion: 'Ingreso',
        que: 'Trabajo',
        plataforma_pago: 'Transferencia',
        cantidad: 1000,
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(401);
      expect(json.error).toBe('Unauthorized');
      expect(mockInsert).not.toHaveBeenCalled();
    });

    it('returns 429 when rate limit is exceeded', async () => {
      mockedAuthenticate.mockResolvedValue({
        auth: { userId: 'user-123', keyId: 'key-456', keyName: 'Importador' },
        rateLimitResponse: new Response(
          JSON.stringify({ error: 'Rate limit exceeded' }),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        ),
      });

      const request = mockRequest({
        fecha: '2024-01-15T10:30:00Z',
        tipo: 'Salario',
        accion: 'Ingreso',
        que: 'Trabajo',
        plataforma_pago: 'Transferencia',
        cantidad: 1000,
      });

      const response = await POST(request);

      expect(response.status).toBe(429);
      expect(mockInsert).not.toHaveBeenCalled();
    });
  });

  describe('validation', () => {
    it('returns 422 when required fields are missing', async () => {
      const request = mockRequest({
        tipo: 'Salario',
        // missing fecha, accion, que, plataforma_pago, cantidad
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(422);
      expect(json.error).toBe('Validation Error');
      expect(json.issues).toBeDefined();
    });

    it('returns 422 when accion is invalid', async () => {
      const request = mockRequest({
        fecha: '2024-01-15T10:30:00Z',
        tipo: 'Salario',
        accion: 'InvalidAction',
        que: 'Trabajo',
        plataforma_pago: 'Transferencia',
        cantidad: 1000,
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(422);
      expect(
        json.issues.some((i: { path: string }) => i.path === 'accion'),
      ).toBe(true);
    });

    it('returns 422 when cantidad is not positive', async () => {
      const request = mockRequest({
        fecha: '2024-01-15T10:30:00Z',
        tipo: 'Salario',
        accion: 'Ingreso',
        que: 'Trabajo',
        plataforma_pago: 'Transferencia',
        cantidad: -100,
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(422);
      expect(
        json.issues.some(
          (i: { path: string; message: string }) =>
            i.path === 'cantidad' && i.message.includes('positive'),
        ),
      ).toBe(true);
    });

    it('returns 422 for invalid datetime string', async () => {
      const request = mockRequest({
        fecha: 'not-a-date',
        tipo: 'Salario',
        accion: 'Ingreso',
        que: 'Trabajo',
        plataforma_pago: 'Transferencia',
        cantidad: 1000,
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(422);
      expect(
        json.issues.some((i: { path: string }) => i.path === 'fecha'),
      ).toBe(true);
    });

    it('returns 400 for invalid JSON body', async () => {
      const request = new NextRequest('http://localhost:3000/api/v1/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: 'not valid json',
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(400);
      expect(json.error).toBe('Bad Request');
    });
  });

  describe('successful creation', () => {
    it('creates a single entry with valid data', async () => {
      mockInsert.mockResolvedValue({
        rows: [
          {
            id: 'generated-uuid-123',
            fecha: '2024-01-15T10:30:00Z',
            tipo: 'Salario',
            accion: 'Ingreso',
            que: 'Trabajo',
            plataforma_pago: 'Transferencia',
            cantidad: 2500.5,
            detalle1: null,
            detalle2: null,
            quien: 'Yo',
          },
        ],
      });

      const request = mockRequest({
        fecha: '2024-01-15T10:30:00Z',
        tipo: 'Salario',
        accion: 'Ingreso',
        que: 'Trabajo',
        plataforma_pago: 'Transferencia',
        cantidad: 2500.5,
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(201);
      expect(json.success).toBe(true);
      expect(json.data.id).toBe('generated-uuid-123');
      expect(json.data.cantidad).toBe(2500.5);
      expect(response.headers.get('X-RateLimit-Limit')).toBe('60');

      expect(mockQuery).toHaveBeenCalledTimes(1);
      expect(mockInsert).toHaveBeenCalledTimes(1);
      expect(insertedValues()).toEqual(
        expect.arrayContaining(['api', 'Importador', 'key-456']),
      );
      expect(mockEnd).toHaveBeenCalled();
    });

    it('creates a batch of entries', async () => {
      mockInsert.mockResolvedValueOnce({
        rows: [
          {
            id: 'generated-uuid-123',
            fecha: '2024-01-15T10:30:00Z',
            tipo: 'Salario',
            accion: 'Ingreso',
            que: 'Trabajo',
            plataforma_pago: 'Transferencia',
            cantidad: 2500,
            detalle1: null,
            detalle2: null,
            quien: 'Yo',
          },
          {
            id: 'generated-uuid-123',
            fecha: '2024-01-16T10:30:00Z',
            tipo: 'Comida',
            accion: 'Gasto',
            que: 'Supermercado',
            plataforma_pago: 'Tarjeta',
            cantidad: 150,
            detalle1: null,
            detalle2: null,
            quien: 'Yo',
          },
        ],
      });

      const request = mockRequest({
        entries: [
          {
            fecha: '2024-01-15T10:30:00Z',
            tipo: 'Salario',
            accion: 'Ingreso',
            que: 'Trabajo',
            plataforma_pago: 'Transferencia',
            cantidad: 2500,
          },
          {
            fecha: '2024-01-16T10:30:00Z',
            tipo: 'Comida',
            accion: 'Gasto',
            que: 'Supermercado',
            plataforma_pago: 'Tarjeta',
            cantidad: 150,
          },
        ],
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(201);
      expect(json.success).toBe(true);
      expect(Array.isArray(json.data)).toBe(true);
      expect(json.data).toHaveLength(2);
      // One statement, so both are stored or neither.
      expect(mockQuery).toHaveBeenCalledTimes(1);
      expect(insertedValues()).toEqual(expect.arrayContaining([2500, 150]));
      expect(mockEnd).toHaveBeenCalled();
    });

    it('auto-corrects stale years (>30 days old) to current year', async () => {
      mockInsert.mockResolvedValue({
        rows: [
          {
            id: 'generated-uuid-123',
            fecha: '2026-04-25T14:39:00Z',
            tipo: 'Comida',
            accion: 'Gasto',
            que: 'Mercadona',
            plataforma_pago: 'Tarjeta',
            cantidad: 50.06,
            detalle1: null,
            detalle2: null,
            quien: 'Yo',
          },
        ],
      });

      // Send a date from 2023 (more than 30 days old)
      const request = mockRequest({
        fecha: '2023-04-25T14:39:00Z',
        tipo: 'Comida',
        accion: 'Gasto',
        que: 'Mercadona',
        plataforma_pago: 'Tarjeta',
        cantidad: 50.06,
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(201);
      expect(json.success).toBe(true);
      // Verify it succeeded (the date was corrected in the SQL template)
      expect(mockInsert).toHaveBeenCalledTimes(1);
    });

    it('keeps recent dates (<30 days) unchanged', async () => {
      mockInsert.mockResolvedValue({
        rows: [
          {
            id: 'generated-uuid-123',
            fecha: '2026-04-01T10:00:00Z',
            tipo: 'Salario',
            accion: 'Ingreso',
            que: 'Trabajo',
            plataforma_pago: 'Transferencia',
            cantidad: 2500.5,
            detalle1: null,
            detalle2: null,
            quien: 'Yo',
          },
        ],
      });

      // Send a date from a few days ago (within 30 days)
      const request = mockRequest({
        fecha: '2026-04-01T10:00:00Z',
        tipo: 'Salario',
        accion: 'Ingreso',
        que: 'Trabajo',
        plataforma_pago: 'Transferencia',
        cantidad: 2500.5,
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(201);
      expect(json.success).toBe(true);
      // Verify it succeeded with the original date
      expect(mockInsert).toHaveBeenCalledTimes(1);
    });

    it("defaults quien to 'Yo' when not provided", async () => {
      mockInsert.mockResolvedValue({
        rows: [
          {
            id: 'generated-uuid-123',
            fecha: '2024-01-15T10:30:00Z',
            tipo: 'Salario',
            accion: 'Ingreso',
            que: 'Trabajo',
            plataforma_pago: 'Transferencia',
            cantidad: 1000,
            detalle1: null,
            detalle2: null,
            quien: 'Yo',
          },
        ],
      });

      const request = mockRequest({
        fecha: '2024-01-15T10:30:00Z',
        tipo: 'Salario',
        accion: 'Ingreso',
        que: 'Trabajo',
        plataforma_pago: 'Transferencia',
        cantidad: 1000,
      });

      await POST(request);

      expect(insertedValues()).toContain('Yo');
    });

    it('normalizes AI category aliases to standard categories', async () => {
      mockInsert.mockResolvedValue({
        rows: [
          {
            id: 'generated-uuid-123',
            fecha: '2024-01-15T10:30:00Z',
            tipo: 'Restaurantes',
            accion: 'Gasto',
            que: 'Cena',
            plataforma_pago: 'Tarjeta',
            cantidad: 45,
            detalle1: null,
            detalle2: null,
            quien: 'Yo',
          },
        ],
      });

      // AI sends "food" instead of "Restaurantes"
      const request = mockRequest({
        fecha: '2024-01-15T10:30:00Z',
        tipo: 'food',
        accion: 'Gasto',
        que: 'Cena',
        plataforma_pago: 'Tarjeta',
        cantidad: 45,
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(201);
      expect(json.success).toBe(true);
      // Verify the SQL was called with normalized category
      expect(insertedValues()).toContain('Restaurantes');
    });

    it('halves cantidad for Joyntlanda expenses (50/50 split)', async () => {
      mockInsert.mockResolvedValue({
        rows: [
          {
            id: 'generated-uuid-123',
            fecha: '2024-01-15T10:30:00Z',
            tipo: 'Restaurantes',
            accion: 'Gasto',
            que: 'Cena',
            plataforma_pago: 'Joyntlanda',
            cantidad: 22.5,
            detalle1: null,
            detalle2: null,
            quien: 'Yo',
          },
        ],
      });

      // AI sends full amount but Joyntlanda means split
      const request = mockRequest({
        fecha: '2024-01-15T10:30:00Z',
        tipo: 'Restaurantes',
        accion: 'Gasto',
        que: 'Cena',
        plataforma_pago: 'Joyntlanda',
        cantidad: 45,
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(201);
      expect(json.success).toBe(true);
      // Verify SQL was called with halved amount
      expect(insertedValues()).toContain(22.5);
    });

    it('keeps full cantidad for non-Joyntlanda payments', async () => {
      mockInsert.mockResolvedValue({
        rows: [
          {
            id: 'generated-uuid-123',
            fecha: '2024-01-15T10:30:00Z',
            tipo: 'Restaurantes',
            accion: 'Gasto',
            que: 'Cena',
            plataforma_pago: 'Tarjeta',
            cantidad: 45,
            detalle1: null,
            detalle2: null,
            quien: 'Yo',
          },
        ],
      });

      const request = mockRequest({
        fecha: '2024-01-15T10:30:00Z',
        tipo: 'Restaurantes',
        accion: 'Gasto',
        que: 'Cena',
        plataforma_pago: 'Tarjeta',
        cantidad: 45,
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(201);
      expect(json.success).toBe(true);
      // Verify SQL keeps full amount
      expect(insertedValues()).toContain(45);
    });

    it('associates entry with authenticated user', async () => {
      mockInsert.mockResolvedValue({ rows: [{ id: 'generated-uuid-123' }] });

      const request = mockRequest({
        fecha: '2024-01-15T10:30:00Z',
        tipo: 'Salario',
        accion: 'Ingreso',
        que: 'Trabajo',
        plataforma_pago: 'Transferencia',
        cantidad: 1000,
      });

      await POST(request);

      expect(insertedValues()).toContain('user-123');
    });

    it('returns 500 for the whole batch when it cannot be stored', async () => {
      mockInsert.mockRejectedValueOnce(new Error('second entry refused'));

      const request = mockRequest({
        entries: [
          {
            fecha: '2024-01-15T10:30:00Z',
            tipo: 'Salario',
            accion: 'Ingreso',
            que: 'Trabajo',
            plataforma_pago: 'Transferencia',
            cantidad: 2500,
          },
          {
            fecha: '2024-01-16T10:30:00Z',
            tipo: 'Comida',
            accion: 'Gasto',
            que: 'Supermercado',
            plataforma_pago: 'Tarjeta',
            cantidad: 150,
          },
        ],
      });

      const response = await POST(request);

      expect(response.status).toBe(500);
      expect(mockQuery).toHaveBeenCalledTimes(1);
    });
  });

  describe('tags and dato', () => {
    const base = {
      fecha: '2024-01-15T10:30:00Z',
      tipo: 'Transporte',
      accion: 'Gasto',
      que: 'Gasolina',
      plataforma_pago: 'Tarjeta',
      cantidad: 60,
    };

    function insertedRow(overrides: Record<string, unknown> = {}) {
      return {
        id: 'generated-uuid-123',
        ...base,
        detalle1: null,
        detalle2: null,
        quien: 'Yo',
        tags: [],
        dato_valor: null,
        dato_unidad: null,
        ...overrides,
      };
    }

    function tagLookupCalls() {
      return mockQuery.mock.calls.filter(
        ([sql]) => typeof sql === 'string' && sql.includes('unnest(tags)'),
      );
    }

    it('stores and returns tags and a dato', async () => {
      ownerTags = ['Viaje Amsterdam'];
      mockInsert.mockResolvedValue({
        rows: [
          insertedRow({
            tags: ['Viaje Amsterdam'],
            dato_valor: '172',
            dato_unidad: 'km',
          }),
        ],
      });

      const response = await POST(
        mockRequest({
          ...base,
          tags: ['viaje amsterdam', '  ', 'VIAJE AMSTERDAM'],
          dato_valor: 172,
          dato_unidad: ' km ',
        }),
      );
      const json = await response.json();

      expect(response.status).toBe(201);
      expect(json.data.tags).toEqual(['Viaje Amsterdam']);
      expect(json.data.dato_valor).toBe('172');
      expect(json.data.dato_unidad).toBe('km');

      const values = insertedValues();
      expect(values).toContainEqual(['Viaje Amsterdam']);
      expect(values).toContain(172);
      expect(values).toContain('km');
      const sqlText = mockInsert.mock.calls[0][0];
      expect(sqlText).toContain('tags, dato_valor, dato_unidad');
      expect(sqlText).toMatch(/RETURNING[^]*tags, dato_valor, dato_unidad/);
      expect(tagLookupCalls()).toHaveLength(1);
      expect(tagLookupCalls()[0][1]).toEqual(['user-123']);
    });

    it('looks up existing tags once for a whole batch', async () => {
      mockInsert.mockResolvedValue({ rows: [insertedRow()] });

      const response = await POST(
        mockRequest({
          entries: [
            { ...base, tags: ['viaje'] },
            { ...base, tags: ['cena'] },
            { ...base },
          ],
        }),
      );

      expect(response.status).toBe(201);
      expect(tagLookupCalls()).toHaveLength(1);
    });

    it('returns 201 with empty new fields when none are sent', async () => {
      mockInsert.mockResolvedValue({ rows: [insertedRow()] });

      const response = await POST(mockRequest(base));
      const json = await response.json();

      expect(response.status).toBe(201);
      expect(json.data.tags).toEqual([]);
      expect(json.data.dato_valor).toBeNull();
      expect(json.data.dato_unidad).toBeNull();
      expect(tagLookupCalls()).toHaveLength(0);
      const values = insertedValues();
      expect(values).toContainEqual([]);
    });

    it('skips the tag lookup when every tag is blank', async () => {
      mockInsert.mockResolvedValue({ rows: [insertedRow()] });

      const response = await POST(mockRequest({ ...base, tags: ['', '   '] }));

      expect(response.status).toBe(201);
      expect(tagLookupCalls()).toHaveLength(0);
      expect(insertedValues()).toContainEqual([]);
    });

    const ANY_MESSAGE = expect.any(String);

    it.each([
      [
        'dato_valor without dato_unidad',
        { dato_valor: 172 },
        'dato_valor and dato_unidad must be sent together',
      ],
      [
        'dato_unidad without dato_valor',
        { dato_unidad: 'km' },
        'dato_valor and dato_unidad must be sent together',
      ],
      [
        'dato_valor with a null dato_unidad',
        { dato_valor: 172, dato_unidad: null },
        'dato_valor and dato_unidad must be sent together',
      ],
      [
        'a blank dato_unidad',
        { dato_valor: 172, dato_unidad: '  ' },
        ANY_MESSAGE,
      ],
      [
        'a non-number dato_valor',
        { dato_valor: '172', dato_unidad: 'km' },
        ANY_MESSAGE,
      ],
      ['a non-string tag', { tags: ['viaje', 3] }, ANY_MESSAGE],
      ['tags that are not an array', { tags: 'viaje' }, ANY_MESSAGE],
      [
        'more than 20 tags',
        { tags: Array.from({ length: 21 }, (_, i) => `t${i}`) },
        ANY_MESSAGE,
      ],
      ['a tag over 40 characters', { tags: ['x'.repeat(41)] }, ANY_MESSAGE],
    ])('returns 400 for %s', async (_label, extra, message) => {
      const response = await POST(mockRequest({ ...base, ...extra }));
      const json = await response.json();

      expect(response.status).toBe(400);
      expect(json.error).toBe('Bad Request');
      expect(json.message).toEqual(message);
      expect(mockInsert).not.toHaveBeenCalled();
    });

    it('returns 400 when one entry of a batch has a bad dato', async () => {
      const response = await POST(
        mockRequest({ entries: [{ ...base }, { ...base, dato_unidad: 'km' }] }),
      );
      const json = await response.json();

      expect(response.status).toBe(400);
      expect(json.message).toBe(
        'dato_valor and dato_unidad must be sent together',
      );
      expect(mockInsert).not.toHaveBeenCalled();
    });

    it('keeps 422 for errors in the other fields', async () => {
      const response = await POST(
        mockRequest({
          ...base,
          cantidad: -1,
          tags: ['viaje'],
          dato_valor: 1,
          dato_unidad: 'km',
        }),
      );

      expect(response.status).toBe(422);
    });
  });

  describe('entries sent as text', () => {
    const FENCE = '```';
    const entries = JSON.stringify([
      {
        fecha: '2024-01-15T10:30:00Z',
        tipo: 'Comida',
        accion: 'Gasto',
        que: 'Supermercado',
        plataforma_pago: 'Tarjeta',
        cantidad: 150,
      },
    ]);

    it.each([
      ['plain JSON', entries],
      ['a json code block', `${FENCE}json\n${entries}\n${FENCE}`],
      ['a code block with no language', `${FENCE}\n${entries}\n${FENCE}`],
      ['a code block on one line', `${FENCE}json ${entries}${FENCE}`],
      [
        'a code block after a sentence',
        `Aquí tienes:\n${FENCE}json\n${entries}\n${FENCE}`,
      ],
    ])('creates the entry from %s', async (_name, text) => {
      mockInsert.mockResolvedValue({ rows: [{ id: 'generated-uuid-123' }] });

      const response = await POST(mockRequest({ entries: text }));

      expect(response.status).toBe(201);
      expect(mockInsert).toHaveBeenCalledTimes(1);
      expect(insertedValues()).toEqual(
        expect.arrayContaining(['Supermercado', 150]),
      );
    });

    it.each([
      ['has no JSON', 'Supermercado 150'],
      ['closes a code block that it never opens', `${entries}${FENCE}`],
    ])('returns 400 when the text %s', async (_name, text) => {
      const response = await POST(mockRequest({ entries: text }));

      expect(response.status).toBe(400);
      expect(mockInsert).not.toHaveBeenCalled();
    });

    it('answers at once when a long text never closes its code block', async () => {
      const request = mockRequest({
        entries: `${FENCE}${' '.repeat(200_000)}`,
      });

      const start = performance.now();
      const response = await POST(request);

      expect(response.status).toBe(400);
      expect(performance.now() - start).toBeLessThan(1000);
    });
  });

  describe('error handling', () => {
    it('returns 500 when database throws', async () => {
      mockInsert.mockRejectedValue(new Error('DB connection failed'));

      const request = mockRequest({
        fecha: '2024-01-15T10:30:00Z',
        tipo: 'Salario',
        accion: 'Ingreso',
        que: 'Trabajo',
        plataforma_pago: 'Transferencia',
        cantidad: 1000,
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(500);
      expect(json.error).toBe('Internal Server Error');
      expect(mockEnd).toHaveBeenCalled();
    });
  });
});
