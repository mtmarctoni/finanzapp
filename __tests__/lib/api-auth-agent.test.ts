/**
 * @jest-environment node
 */

import {
  authenticateAgentRequest,
  authenticateApiRequest,
} from '@/lib/api-auth';
import { verifyApiKey } from '@/lib/api-keys';

jest.mock('@/lib/api-keys');

const AUTH = { userId: 'user-1', keyId: 'key-1', keyName: 'Atlas' };

const request = (headers: Record<string, string>) =>
  new Request('http://localhost/api/v1/entries', { headers });

describe('keys for agents', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(verifyApiKey).mockResolvedValue(AUTH);
  });

  it('never opens an old address with an agent key', async () => {
    expect(
      await authenticateApiRequest(request({ 'x-api-key': 'fa_agent_1' })),
    ).toBeNull();
    expect(verifyApiKey).not.toHaveBeenCalled();
  });

  it('still tries the other key of the same request', async () => {
    const both = request({
      'x-api-key': 'fa_agent_1',
      authorization: 'Bearer fa_2',
    });
    expect(await authenticateApiRequest(both)).toEqual(AUTH);
    expect(verifyApiKey).toHaveBeenCalledTimes(1);
    expect(verifyApiKey).toHaveBeenCalledWith('fa_2');
  });

  it('opens the agent address only with an agent key', async () => {
    expect(
      await authenticateAgentRequest(request({ 'x-api-key': 'fa_1' })),
    ).toBeNull();
    expect(verifyApiKey).not.toHaveBeenCalled();
    expect(
      await authenticateAgentRequest(
        request({ authorization: 'Bearer fa_agent_1' }),
      ),
    ).toEqual(AUTH);
  });

  it('refuses an agent key that is unknown or revoked', async () => {
    jest.mocked(verifyApiKey).mockResolvedValue(null);
    expect(
      await authenticateAgentRequest(request({ 'x-api-key': 'fa_agent_1' })),
    ).toBeNull();
  });
});
