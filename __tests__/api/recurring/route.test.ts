/** @jest-environment node */

import { getServerSession } from 'next-auth';

import { DELETE, POST, PUT } from '@/app/api/recurring/route';
import {
  createRecurringRecord,
  deleteRecurringRecord,
  updateRecurringRecord,
} from '@/lib/recurringActions';

// Automock, not a hand-written factory: `next-auth`'s barrel also exports
// `default`, and a partial factory would leave the real auth route, which
// imports that default, without one. There is no `^@/app/*` entry in
// `jest.config.mjs`, so `@/app/api/auth/[...nextauth]/route` cannot be mocked
// by path at all; the real `authOptions` object is harmless here.
jest.mock('next-auth');
jest.mock('@/lib/recurringActions', () => ({
  getRecurringRecords: jest.fn(),
  createRecurringRecord: jest.fn(),
  updateRecurringRecord: jest.fn(),
  deleteRecurringRecord: jest.fn(),
}));
jest.mock('@/lib/server-data', () => ({ ensureCategory: jest.fn() }));

const sessionMock = getServerSession as jest.MockedFunction<
  typeof getServerSession
>;
const createMock = createRecurringRecord as jest.MockedFunction<
  typeof createRecurringRecord
>;
const updateMock = updateRecurringRecord as jest.MockedFunction<
  typeof updateRecurringRecord
>;
const deleteMock = deleteRecurringRecord as jest.MockedFunction<
  typeof deleteRecurringRecord
>;

function request(method: string, body: string) {
  return new Request('http://localhost/api/recurring', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body,
  });
}

const RECORD = {
  name: 'Alquiler',
  accion: 'Gasto',
  tipo: 'Vivienda',
  amount: 800,
  frequency: 'monthly',
  plataforma_pago: 'Transferencia',
};

beforeEach(() => {
  jest.clearAllMocks();
  sessionMock.mockResolvedValue({ user: { id: 'user-1' } });
});

describe('POST /api/recurring', () => {
  it('returns 400 naming the problem when a required field is missing', async () => {
    const { name: _name, ...withoutName } = RECORD;
    const res = await POST(request('POST', JSON.stringify(withoutName)));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Todos los campos son requeridos');
    expect(createMock).not.toHaveBeenCalled();
  });

  it('returns 400 for a body that is not JSON', async () => {
    const res = await POST(request('POST', 'not json'));
    expect(res.status).toBe(400);
    expect(createMock).not.toHaveBeenCalled();
  });
});

describe('POST /api/recurring tags and payment counting', () => {
  beforeEach(() => {
    createMock.mockImplementation(async (data) => ({ id: 'r-1', ...data }));
  });

  async function post(extra: Record<string, unknown>) {
    const res = await POST(
      request('POST', JSON.stringify({ ...RECORD, ...extra })),
    );
    return { res, data: createMock.mock.calls.at(0)?.[0] };
  }

  it('stores a blank plan total as null', async () => {
    const { res, data } = await post({ cuenta_pagos: true, plan_total: '' });
    expect(res.status).toBe(200);
    expect(data).toEqual(
      expect.objectContaining({ cuenta_pagos: true, plan_total: null }),
    );
  });

  it.each([['abc'], [-5], [0], [null]])(
    'stores a plan total of %p as null',
    async (plan_total) => {
      const { data } = await post({ plan_total });
      expect(data?.plan_total).toBeNull();
    },
  );

  it('stores a positive plan total as a number', async () => {
    const { data } = await post({ cuenta_pagos: true, plan_total: '1299.5' });
    expect(data?.plan_total).toBe(1299.5);
  });

  it('defaults to no tags and no payment counting', async () => {
    const { data } = await post({});
    expect(data).toEqual(
      expect.objectContaining({
        tags: [],
        cuenta_pagos: false,
        plan_total: null,
      }),
    );
  });

  it('cleans the tags and ignores values that are not strings', async () => {
    const { data } = await post({
      tags: [' Cocina ', 'cocina', 7, '', 'Plazos'],
    });
    expect(data?.tags).toEqual(['Cocina', 'Plazos']);
  });

  it('treats tags that are not a list as none', async () => {
    const { data } = await post({ tags: 'Cocina' });
    expect(data?.tags).toEqual([]);
  });

  it('answers 400 with the reason when a tag is too long', async () => {
    const { res } = await post({ tags: ['x'.repeat(41)] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Etiqueta demasiado larga');
    expect(createMock).not.toHaveBeenCalled();
  });
});

describe('PUT /api/recurring', () => {
  it('passes the cleaned tags and payment counting to the update', async () => {
    const res = await PUT(
      request(
        'PUT',
        JSON.stringify({
          ...RECORD,
          id: 'r-1',
          tags: ['Viaje', 'VIAJE'],
          cuenta_pagos: true,
          plan_total: '',
          extra: 'ignored',
        }),
      ),
    );
    expect(res.status).toBe(200);
    const [, data] = updateMock.mock.calls[0];
    expect(data).toEqual(
      expect.objectContaining({
        tags: ['Viaje'],
        cuenta_pagos: true,
        plan_total: null,
      }),
    );
    expect(data).not.toHaveProperty('extra');
  });

  it('answers 400 when there are too many tags', async () => {
    const tags = Array.from({ length: 21 }, (_, i) => `t${i}`);
    const res = await PUT(
      request('PUT', JSON.stringify({ ...RECORD, id: 'r-1', tags })),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Demasiadas etiquetas');
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('returns 400 when the id is missing', async () => {
    const res = await PUT(request('PUT', JSON.stringify(RECORD)));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Todos los campos son requeridos');
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('returns 400 for a body that is not JSON', async () => {
    const res = await PUT(request('PUT', 'not json'));
    expect(res.status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/recurring', () => {
  it('returns 200 when the record was deleted', async () => {
    deleteMock.mockResolvedValue(true);
    const res = await DELETE(request('DELETE', JSON.stringify({ id: 'r-1' })));
    expect(res.status).toBe(200);
    expect(deleteMock).toHaveBeenCalledWith('r-1', 'user-1');
  });

  it('returns 404 when no record matched', async () => {
    deleteMock.mockResolvedValue(false);
    const res = await DELETE(request('DELETE', JSON.stringify({ id: 'r-1' })));
    expect(res.status).toBe(404);
  });

  it('returns 500 when the database fails', async () => {
    deleteMock.mockRejectedValue(new Error('connection reset'));
    const res = await DELETE(request('DELETE', JSON.stringify({ id: 'r-1' })));
    expect(res.status).toBe(500);
  });
});
