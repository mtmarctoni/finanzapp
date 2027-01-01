/** @jest-environment node */

import { getServerSession } from 'next-auth';

import { DELETE, GET, POST } from '@/app/api/recurring/month/route';
import { PUT } from '@/app/api/recurring/month/row/route';
import { changeRow, saveMonth, undoMonth } from '@/lib/recurring/save-month';

// Automock, not a hand-written factory: see route.test.ts in this folder.
jest.mock('next-auth');
const mockQuery = jest.fn();
jest.mock('@/lib/db', () => ({
  withPool: async (run: (pool: unknown) => unknown) =>
    await run({ query: mockQuery }),
}));

jest.mock('@/lib/recurring/save-month', () => ({
  saveMonth: jest.fn(),
  undoMonth: jest.fn(),
  changeRow: jest.fn(),
}));

const saveMock = jest.mocked(saveMonth);
const undoMock = jest.mocked(undoMonth);
const changeMock = jest.mocked(changeRow);
const sessionMock = jest.mocked(getServerSession);

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: new Date('2027-01-05T12:00:00Z') });
  sessionMock.mockResolvedValue({ user: { id: 'user-1' } });
  mockQuery.mockResolvedValue({ rows: [] });
});
afterEach(() => jest.useRealTimers());

const get = async (query = '') =>
  await GET(new Request(`http://localhost/api/recurring/month${query}`));

describe('GET /api/recurring/month', () => {
  it('opens February at 00:30 on 1 February in Madrid', async () => {
    jest.setSystemTime(new Date('2027-01-31T23:30:00Z'));
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ mes: '2027-02', begun: true });
  });

  it('opens the month of the address, for the user of the session', async () => {
    const res = await get('?mes=2027-03');
    expect(await res.json()).toMatchObject({ mes: '2027-03', begun: false });
    expect(mockQuery).toHaveBeenCalled();
    for (const [, params] of mockQuery.mock.calls) {
      expect(params[0]).toBe('user-1');
    }
  });

  it('refuses a visitor who is not signed in', async () => {
    sessionMock.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('answers 500 when the month cannot be read', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockQuery.mockRejectedValue(new Error('down'));
    const res = await get();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: 'No se ha podido cargar el mes.',
    });
    error.mockRestore();
  });
});

const PAYMENT = '6f1c6c5e-3f0b-4c52-9a51-0c6c7d1f2a10';
const SAVE = {
  mes: '2027-01',
  rows: [
    { record_id: PAYMENT, due_date: '2027-01-12', seen: 48, importe: 51.37 },
  ],
  found: [{ record_id: PAYMENT, due_date: '2027-01-26', entry_id: 'e1' }],
};
const UNDO = { entries: ['e2'], found: ['e1'] };
const SKIP = { action: 'skip', record_id: PAYMENT, due_date: '2027-01-12' };

const send = async (
  handler: (request: Request) => Promise<Response>,
  body: unknown,
) =>
  await handler(
    new Request('http://localhost/api/recurring/month', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

describe.each([
  ['POST', POST, SAVE],
  ['DELETE', DELETE, UNDO],
  ['PUT', PUT, SKIP],
])('%s', (_name, handler, body) => {
  const nothingDone = () => {
    for (const mock of [saveMock, undoMock, changeMock]) {
      expect(mock).not.toHaveBeenCalled();
    }
  };

  it('refuses a visitor who is not signed in', async () => {
    sessionMock.mockResolvedValue(null);
    expect((await send(handler, body)).status).toBe(401);
    nothingDone();
  });

  it.each(['not json', 'null', {}])('answers 400 for %j', async (wrong) => {
    expect((await send(handler, wrong)).status).toBe(400);
    nothingDone();
  });
});

describe('POST /api/recurring/month', () => {
  const SAVED = { saved: 1, confirmed: 1, new_amounts: [], undo: UNDO };

  it('saves for the user of the session, and never of the body', async () => {
    saveMock.mockResolvedValue(SAVED);
    const res = await send(POST, { ...SAVE, user_id: 'other' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(SAVED);
    expect(saveMock).toHaveBeenCalledWith(SAVE, 'user-1', '2027-01-05');
  });

  it('says that the list has changed', async () => {
    saveMock.mockResolvedValue(null);
    const res = await send(POST, SAVE);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'La lista ha cambiado. Revísala y guarda otra vez.',
    });
  });

  it.each(['2027-02', '2026-12'])('does not save %s', async (mes) => {
    const res = await send(POST, { ...SAVE, mes });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      error: 'Este mes todavía no se puede guardar.',
    });
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('saves February at 00:30 on 1 February in Madrid', async () => {
    jest.setSystemTime(new Date('2027-01-31T23:30:00Z'));
    saveMock.mockResolvedValue(SAVED);
    const res = await send(POST, { ...SAVE, mes: '2027-02' });
    expect(res.status).toBe(200);
  });

  it.each([
    ['no euros', { importe: 0 }],
    ['euros below zero', { importe: -5 }],
    ['an amount as a text', { importe: '48' }],
    ['a day that does not exist', { due_date: '2027-02-30' }],
  ])('refuses a row with %s', async (_name, fields) => {
    const rows = [{ ...SAVE.rows[0], ...fields }];
    expect((await send(POST, { ...SAVE, rows })).status).toBe(400);
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('takes whole cents', async () => {
    saveMock.mockResolvedValue(SAVED);
    const rows = [{ ...SAVE.rows[0], importe: 51.374 }];
    await send(POST, { ...SAVE, rows });
    expect(saveMock.mock.calls[0][0].rows[0].importe).toBe(51.37);
  });
});

it('takes a save back', async () => {
  expect((await send(DELETE, UNDO)).status).toBe(200);
  expect(undoMock).toHaveBeenCalledWith(UNDO, 'user-1');
});

describe('PUT /api/recurring/month/row', () => {
  it.each([
    SKIP,
    { ...SKIP, action: 'unskip' },
    { action: 'refuse', record_id: PAYMENT, entry_id: 'e1' },
    { action: 'accept', record_id: PAYMENT, entry_id: 'e1' },
  ])('passes on $action', async (body) => {
    changeMock.mockResolvedValue(true);
    expect((await send(PUT, body)).status).toBe(200);
    expect(changeMock).toHaveBeenCalledWith(body, 'user-1');
  });

  it('answers 404 when the row is not there', async () => {
    changeMock.mockResolvedValue(false);
    expect((await send(PUT, SKIP)).status).toBe(404);
  });

  it('needs the entry for "No es este"', async () => {
    expect((await send(PUT, { ...SKIP, action: 'refuse' })).status).toBe(400);
  });
});
