import { type NextRequest, NextResponse } from 'next/server';

import { checkRateLimit, getRateLimitHeaders } from '@/lib/ai/rate-limit';
import { authenticateApiRequest } from '@/lib/api-auth';
import { isAgentKey, sentKeys } from '@/lib/api-key-kind';
import {
  ERROR_MESSAGE,
  invalidImageMessage,
  rateLimitedMessage,
  UNAUTHORIZED_MESSAGE,
} from '@/lib/captures/messages';
import { processCapture } from '@/lib/captures/process';
import { logger } from '@/lib/logger';
import {
  ReceiptImageError,
  rejectDeclaredOversize,
  validateImageUpload,
  type GuardedImage,
} from '@/lib/receipts/image';

/**
 * POST /api/v1/captures
 *
 * One bank-app screenshot (or receipt photo) in, at most one saved entry out.
 * Called by the owner's Apple Shortcut from the iOS share sheet.
 *
 * Auth: `X-API-Key: <key>` or `Authorization: Bearer <key>`, the same keys as
 * `/api/v1/entries`. Body: `multipart/form-data` with the image in `image`.
 *
 * Every response, success or error, is JSON with a `status` and a Spanish
 * `message` ready to show as a notification, so the Shortcut needs no logic
 * beyond "show `message`". See docs/screenshot-capture.md.
 */

/**
 * A read takes 1 to 3 seconds, but over Groq's limit per minute it first
 * waits the seconds Groq asks for (50 s at most, see `lib/ai/fallback.ts`),
 * so the platform default of 10 s on a plan without fluid compute would cut
 * those captures off.
 */
export const maxDuration = 60;

/**
 * Images cost a model call each. A person sharing screenshots by hand never
 * sends more than a few a minute; anything faster is a loop gone wrong.
 */
const RATE_LIMIT_CONFIG = { maxRequests: 6, windowMs: 60 * 1000 };

function reply(
  body: { status: string; message: string } & Record<string, unknown>,
  status: number,
  headers?: Record<string, string>,
) {
  return NextResponse.json(body, { status, headers });
}

export async function POST(request: NextRequest) {
  const requestId = crypto.randomUUID();

  // A failed key lookup (the database is down) is still answered in JSON
  // with a message, like every other outcome; only a missing or wrong key
  // is a 401, and an agent's key a 403. The rate limiter catches its own failures.
  let auth: Awaited<ReturnType<typeof authenticateApiRequest>>;
  try {
    auth = await authenticateApiRequest(request);
  } catch (error) {
    logger.error(`[Capture] Key lookup failed ${requestId}`, {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return reply({ status: 'error', message: ERROR_MESSAGE }, 500);
  }
  if (!auth) {
    if (sentKeys(request).some(isAgentKey)) {
      return reply(
        {
          status: 'wrong_key',
          message:
            'Esta clave es para un agente. Para las capturas crea otra sin «Para un agente» en FinanzApp > Perfil > Claves API. No se ha guardado nada.',
        },
        403,
      );
    }
    return reply(
      { status: 'unauthorized', message: UNAUTHORIZED_MESSAGE },
      401,
    );
  }

  const limit = await checkRateLimit(
    `capture:${auth.userId}`,
    RATE_LIMIT_CONFIG,
  );
  const headers = getRateLimitHeaders(limit);
  if (!limit.allowed) {
    return reply(
      {
        status: 'rate_limited',
        message: rateLimitedMessage(limit.retryAfter),
        retryAfter: limit.retryAfter,
      },
      429,
      headers,
    );
  }

  let image: GuardedImage;
  try {
    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      throw new ReceiptImageError('multipart/form-data required', 400);
    }
    rejectDeclaredOversize(request);
    const field = (await request.formData()).get('image');
    if (!(field instanceof File)) {
      throw new ReceiptImageError("missing 'image' field", 400);
    }
    image = await validateImageUpload(field);
  } catch (error) {
    const statusCode =
      error instanceof ReceiptImageError ? error.statusCode : 400;
    logger.info(`[Capture] Rejected upload ${requestId}`, {
      userId: auth.userId,
      statusCode,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return reply(
      { status: 'invalid_image', message: invalidImageMessage(statusCode) },
      statusCode,
      headers,
    );
  }

  try {
    const outcome = await processCapture({
      userId: auth.userId,
      key: { id: auth.keyId, name: auth.keyName },
      image,
    });
    logger.info(`[Capture] ${outcome.status} ${requestId}`, {
      userId: auth.userId,
      bytes: image.byteLength,
      ...(outcome.status === 'saved' || outcome.status === 'needs_review'
        ? { review: outcome.review, model: outcome.model }
        : {}),
      ...(outcome.status === 'unavailable'
        ? { attempts: outcome.attempts }
        : {}),
    });

    switch (outcome.status) {
      case 'saved':
      case 'needs_review':
        return reply(
          {
            status: outcome.status,
            message: outcome.message,
            entry: outcome.entry,
            review: outcome.review,
            model: outcome.model,
          },
          201,
          headers,
        );
      case 'duplicate':
        return reply(
          {
            status: 'duplicate',
            message: outcome.message,
            entry: outcome.entry,
          },
          200,
          headers,
        );
      case 'unreadable':
        return reply(
          {
            status: 'unreadable',
            message: outcome.message,
            reason: outcome.reason,
          },
          422,
          headers,
        );
      case 'unavailable':
        return reply(
          { status: 'unavailable', message: outcome.message },
          503,
          headers,
        );
    }
  } catch (error) {
    logger.error(`[Capture] Failed ${requestId}`, {
      userId: auth.userId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return reply({ status: 'error', message: ERROR_MESSAGE }, 500, headers);
  }
}
