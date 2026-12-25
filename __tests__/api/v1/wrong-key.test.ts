/**
 * @jest-environment node
 */

import { createClient } from '@vercel/postgres';
import { NextRequest } from 'next/server';

import { POST as postCapture } from '@/app/api/v1/captures/route';
import { POST as postEntry } from '@/app/api/v1/entries/route';

// The real key check runs; only the database is out of reach.
jest.mock('@vercel/postgres', () => ({ createClient: jest.fn() }));

const POST = { entries: postEntry, captures: postCapture };

const FORBIDDEN = {
  entries: {
    error: 'Forbidden',
    message:
      'This key is for agents and opens only /api/v1/agent. Use a key made without "Para un agente".',
  },
  captures: {
    status: 'wrong_key',
    message:
      'Esta clave es para un agente. Para las capturas crea otra sin «Para un agente» en FinanzApp > Perfil > Claves API. No se ha guardado nada.',
  },
};

const send = async (
  address: keyof typeof POST,
  headers: Record<string, string> = {},
) =>
  await POST[address](
    new NextRequest(`http://localhost/api/v1/${address}`, {
      method: 'POST',
      headers,
    }),
  );

const ADDRESSES = ['entries', 'captures'] as const;

describe('the wrong kind of key', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each(ADDRESSES)(
    '%s: 403 for an agent key, without a database query',
    async (address) => {
      for (const [header, value] of [
        ['x-api-key', 'fa_agent_1'],
        ['authorization', 'Bearer fa_agent_1'],
      ]) {
        const response = await send(address, { [header]: value });
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual(FORBIDDEN[address]);
      }
      expect(createClient).not.toHaveBeenCalled();
    },
  );

  it.each(ADDRESSES)('%s: 401 without a key, as before', async (address) => {
    const response = await send(address);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject(
      address === 'entries'
        ? { error: 'Unauthorized' }
        : { status: 'unauthorized' },
    );
  });
});
