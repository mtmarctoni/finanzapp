/**
 * @jest-environment node
 */

import { isAgentKey, sentKeys } from '@/lib/api-key-kind';

const request = (headers: Record<string, string>) =>
  new Request('http://localhost/api/v1/entries', { headers });

describe('isAgentKey', () => {
  it('tells the kind by the start of the key', () => {
    expect(isAgentKey('fa_agent_0a1b')).toBe(true);
    expect(isAgentKey('fa_0a1b')).toBe(false);
  });
});

describe('sentKeys', () => {
  it('reads both headers, X-API-Key first, and drops an empty key', () => {
    expect(
      sentKeys(request({ 'x-api-key': 'a', authorization: 'Bearer b' })),
    ).toEqual(['a', 'b']);
    expect(sentKeys(request({ authorization: 'Bearer ' }))).toEqual([]);
    expect(sentKeys(request({ 'x-api-key': '' }))).toEqual([]);
  });

  it('takes "bearer" in any case, and no other scheme', () => {
    expect(sentKeys(request({ authorization: 'bearer  b' }))).toEqual(['b']);
    expect(sentKeys(request({ authorization: 'Basic b' }))).toEqual([]);
  });
});
