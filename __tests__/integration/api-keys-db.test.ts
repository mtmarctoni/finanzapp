/**
 * @jest-environment node
 */
/**
 * An API key on a real Postgres (see real-database.ts), from its first use until
 * it is revoked.
 */
import { randomUUID } from 'node:crypto';

import {
  createApiKey,
  getApiKeyById,
  listApiKeys,
  revokeApiKey,
  verifyApiKey,
} from '@/lib/api-keys';
import { withClient } from '@/lib/db';

import { describeDb } from './real-database';

const USER = `api-keys-it-${randomUUID()}`;

describeDb('API keys', [USER], () => {
  afterEach(async () => {
    await withClient(
      async (client) =>
        await client.query('DELETE FROM api_keys WHERE user_id = $1', [USER]),
    );
  });

  it('opens the door until it is revoked', async () => {
    const { id, plaintext } = await createApiKey(USER, 'Casa');
    expect(await listApiKeys(USER)).toMatchObject([{ last_used_at: null }]);
    expect(await verifyApiKey(plaintext)).toEqual({
      userId: USER,
      keyId: id,
      keyName: 'Casa',
    });

    const used = await getApiKeyById(id, USER);
    expect(used).toMatchObject({
      id,
      user_id: USER,
      name: 'Casa',
      is_active: true,
      last_used_at: expect.any(Date),
      created_at: expect.any(Date),
      updated_at: expect.any(Date),
    });
    expect(await listApiKeys(USER)).toEqual([used]);

    expect(await revokeApiKey(id, USER)).toBe(true);
    expect(await verifyApiKey(plaintext)).toBeNull();
    expect(await getApiKeyById(id, USER)).toMatchObject({ is_active: false });
  });
});
