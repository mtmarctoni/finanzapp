import {
  checkRateLimit,
  createRateLimitResponse,
  getRateLimitHeaders,
} from './ai/rate-limit';
import { isAgentKey, sentKeys } from './api-key-kind';
import { verifyApiKey } from './api-keys';

export interface ApiAuthContext {
  userId: string;
  keyId: string;
  keyName: string;
}

export interface ApiAuthenticationResult {
  auth: ApiAuthContext | null;
  rateLimitResponse?: Response;
  rateLimitHeaders?: Record<string, string>;
}

/** The first of these keys that is valid. */
async function verifyFirst(keys: string[]): Promise<ApiAuthContext | null> {
  for (const key of keys) {
    const result = await verifyApiKey(key);
    if (result) {
      return result;
    }
  }
  return null;
}

/**
 * Extract and verify an API key from a request.
 * Looks for `X-API-Key` header or `Authorization: Bearer <key>`.
 * Returns null if missing or invalid. An agent key never counts here: it
 * opens only `/api/v1/agent`.
 */
export async function authenticateApiRequest(
  request: Request,
): Promise<ApiAuthContext | null> {
  return await verifyFirst(sentKeys(request).filter((key) => !isAgentKey(key)));
}

/** As `authenticateApiRequest`, but only with an agent key. */
export async function authenticateAgentRequest(
  request: Request,
): Promise<ApiAuthContext | null> {
  return await verifyFirst(sentKeys(request).filter(isAgentKey));
}

export async function authenticateAndRateLimitApiRequest(
  request: Request,
): Promise<ApiAuthenticationResult> {
  const auth = await authenticateApiRequest(request);

  if (!auth) {
    return { auth: null };
  }

  const rateLimitResult = await checkRateLimit(`api-key:${auth.keyId}`, {
    maxRequests: 60,
    windowMs: 60 * 1000,
  });

  if (!rateLimitResult.allowed) {
    return {
      auth,
      rateLimitResponse: createRateLimitResponse(rateLimitResult),
    };
  }

  return {
    auth,
    rateLimitHeaders: getRateLimitHeaders(rateLimitResult),
  };
}
