/**
 * @jest-environment node
 */

import { createClient } from '@vercel/postgres';

import { createAgentApiKey, generateApiKey, hashApiKey } from '@/lib/api-keys';

jest.mock('@vercel/postgres', () => ({ createClient: jest.fn() }));

describe('api key helpers', () => {
  it('generates prefixed api keys and matching hashes', () => {
    const { plaintext, hash } = generateApiKey();

    expect(plaintext.startsWith('fa_')).toBe(true);
    expect(plaintext.length).toBeGreaterThan(10);
    expect(hash).toBe(hashApiKey(plaintext));
  });

  it('hashes equal keys to the same value', () => {
    expect(hashApiKey('fa_test_key')).toBe(hashApiKey('fa_test_key'));
  });

  it('hashes different keys differently', () => {
    expect(hashApiKey('fa_test_key_a')).not.toBe(hashApiKey('fa_test_key_b'));
  });

  it('makes an agent key and stores only its hash', async () => {
    const sql = jest.fn(
      async (_text: TemplateStringsArray, ..._values: unknown[]) => ({
        rows: [{ id: 'key-1', name: 'Muse' }],
      }),
    );
    jest.mocked(createClient).mockReturnValue({
      connect: jest.fn(),
      end: jest.fn(),
      sql,
    } as unknown as ReturnType<typeof createClient>);

    const { plaintext, name } = await createAgentApiKey('user-123', 'Muse');

    expect(name).toBe('Muse');
    expect(plaintext).toMatch(/^fa_agent_[0-9a-f]{64}$/);
    const stored = sql.mock.calls[0].slice(1);
    expect(stored).toEqual([
      expect.any(String),
      'user-123',
      hashApiKey(plaintext),
      'Muse',
    ]);
    expect(stored).not.toContain(plaintext);
  });
});
