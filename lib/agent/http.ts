import { checkRateLimit, getRateLimitHeaders } from '@/lib/ai/rate-limit';
import { authenticateAgentRequest, type ApiAuthContext } from '@/lib/api-auth';
import { isAgentKey, sentKeys } from '@/lib/api-key-kind';
import { logger } from '@/lib/logger';

/** Key, limit per minute and JSON for every request from an agent. */

const RATE_LIMIT = { maxRequests: 60, windowMs: 60 * 1000 };

export interface AgentReply {
  status: number;
  body: { status: string; message: string } & Record<string, unknown>;
  headers?: Record<string, string>;
}

const UNAUTHORIZED: AgentReply = {
  status: 401,
  body: {
    status: 'unauthorized',
    message:
      'Falta la clave o ya no es válida. Crea una con «Para un agente» en FinanzApp > Perfil > Claves API. No se ha guardado nada.',
  },
};

const WRONG_KEY: AgentReply = {
  status: 403,
  body: {
    status: 'wrong_key',
    message:
      'Esta clave no es para un agente. Crea una con «Para un agente» en FinanzApp > Perfil > Claves API. No se ha guardado nada.',
  },
};

const NOT_FOUND: AgentReply = {
  status: 404,
  body: {
    status: 'not_found',
    message:
      'Esta dirección no existe. Las que hay están en /api/v1/agent/openapi.json. No se ha guardado nada.',
  },
};

const FAILED: AgentReply = {
  status: 500,
  body: {
    status: 'error',
    message:
      'Error inesperado en FinanzApp. No se ha guardado nada; inténtalo de nuevo.',
  },
};

const tooManyRequests = (retryAfter: number): AgentReply => ({
  status: 429,
  body: {
    status: 'rate_limited',
    message: `Demasiadas peticiones seguidas. Espera ${retryAfter} s. No se ha guardado nada.`,
    retryAfter,
  },
  headers: { 'Retry-After': String(retryAfter) },
});

const toResponse = (
  { status, body, headers }: AgentReply,
  limitHeaders: Record<string, string> = {},
): Response =>
  Response.json(body, {
    status,
    headers: { ...limitHeaders, ...headers, 'Cache-Control': 'no-store' },
  });

/** Key, 60 requests a minute (`agent:<keyId>`), then `run`. Every outcome is JSON, with `Cache-Control: no-store`. */
export async function answerAgent(
  request: Request,
  run: (auth: ApiAuthContext) => Promise<AgentReply>,
): Promise<Response> {
  let keyId: string | undefined;
  try {
    const auth = await authenticateAgentRequest(request);
    if (!auth) {
      const keys = sentKeys(request);
      const wrong = keys.length > 0 && !keys.some(isAgentKey);
      return toResponse(wrong ? WRONG_KEY : UNAUTHORIZED);
    }
    keyId = auth.keyId;

    const limit = await checkRateLimit(`agent:${keyId}`, RATE_LIMIT);
    return toResponse(
      limit.allowed ? await run(auth) : tooManyRequests(limit.retryAfter),
      getRateLimitHeaders(limit),
    );
  } catch (error) {
    logger.error('[Agent] error', {
      keyId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return toResponse(FAILED);
  }
}

/** `not_found`: an unknown address, or a method that an address does not have. Needs no key. */
export async function unknownAddress(): Promise<Response> {
  return toResponse(NOT_FOUND);
}
