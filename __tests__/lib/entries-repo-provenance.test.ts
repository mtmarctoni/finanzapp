/** @jest-environment node */

import { createClient } from '@vercel/postgres';

import { insertEntry, type EntryInput } from '@/lib/entries/repo';

jest.mock('@vercel/postgres');

const mockedCreateClient = createClient as jest.MockedFunction<
  typeof createClient
>;

const query = jest.fn();
const connect = jest.fn();
const end = jest.fn();

/** The owner, in the app. */
const APP = { via: 'app' } as const;

const BASE: EntryInput = {
  fecha: '2026-09-20T12:00:00.000Z',
  tipo: 'Supermercado',
  accion: 'Gasto',
  que: 'Mercadona',
  plataforma_pago: 'Visa',
  cantidad: 43.2,
  detalle1: 'Leche',
  quien: 'Yo',
};

function lastCall(): [string, ...unknown[]] {
  const [text, params] = (query.mock.calls.at(-1) ?? []) as [string, unknown[]];
  return [text, ...params];
}

beforeEach(() => {
  jest.spyOn(crypto, 'randomUUID').mockReturnValue('entry-id');
  jest.clearAllMocks();
  mockedCreateClient.mockReturnValue({
    connect,
    query,
    end,
  } as unknown as ReturnType<typeof createClient>);
  connect.mockResolvedValue(undefined);
  end.mockResolvedValue(undefined);
  query.mockResolvedValue({ rows: [{ id: 'entry-id' }], rowCount: 1 });
});

describe('insertEntry provenance', () => {
  it('stores manual defaults when nothing is known about a receipt', async () => {
    await insertEntry(BASE, 'user-1', APP);
    const [text, ...values] = lastCall();
    expect(text).toContain('origen');
    expect(values).toContain('manual');
    expect(values).toContain('user-1');
  });

  it('stores the receipt provenance when the form supplies it', async () => {
    await insertEntry(
      {
        ...BASE,
        merchant_id: 'm-1',
        content_hash: 'a'.repeat(64),
        origen: 'receipt',
        confianza: 0.92,
      },
      'user-1',
      APP,
    );
    const [sqlText, ...values] = lastCall();
    expect(sqlText).toContain('merchant_id');
    expect(sqlText).toContain('content_hash');
    expect(sqlText).toContain('confianza');
    expect(values).toContain('m-1');
    expect(values).toContain('a'.repeat(64));
    expect(values).toContain('receipt');
    expect(values).toContain(0.92);
  });

  it('writes provenance as NULL rather than an empty string', async () => {
    await insertEntry(
      { ...BASE, content_hash: '', merchant_id: '' },
      'user-1',
      APP,
    );
    const [, ...values] = lastCall();
    expect(values).toContain(null);
    expect(values).not.toContain('');
  });

  it('runs inside the caller transaction when given its client', async () => {
    const tx = {
      query: jest.fn().mockResolvedValue({ rows: [{ id: 'entry-id' }] }),
    };
    await expect(insertEntry(BASE, 'user-1', APP, tx)).resolves.toBe(
      'entry-id',
    );
    expect(tx.query).toHaveBeenCalledTimes(1);
    expect(mockedCreateClient).not.toHaveBeenCalled();
  });
});
