import { answerAgent, type AgentReply } from '@/lib/agent/http';
import { saveForAgent, type SaveOutcome } from '@/lib/agent/save';
import type { AgentAuthor } from '@/lib/entries/author';
import { noteRefusedTry } from '@/lib/entries/repo';
import { logger } from '@/lib/logger';

const HTTP_STATUS: Record<SaveOutcome['status'], number> = {
  saved: 201,
  needs_review: 201,
  duplicate: 200,
  invalid: 422,
  rate_limited: 429,
};

const BROKEN_JSON: AgentReply = {
  status: 400,
  body: {
    status: 'invalid',
    message: 'El texto recibido no es JSON. No se ha guardado nada.',
  },
};

function toReply(outcome: SaveOutcome): AgentReply {
  const status = HTTP_STATUS[outcome.status];
  if ('reasons' in outcome) {
    // Codes for the log. An answer says them in words, as `entry.motivos`.
    const { reasons: _reasons, ...body } = outcome;
    return { status, body };
  }
  if (outcome.status === 'rate_limited') {
    return {
      status,
      body: outcome,
      headers: { 'Retry-After': String(outcome.retryAfter) },
    };
  }
  return { status, body: outcome };
}

/** Keep a refused try. The agent gets its answer also when that fails. */
async function keepRefusal(
  userId: string,
  author: AgentAuthor,
  reason: string,
): Promise<void> {
  try {
    await noteRefusedTry({ userId, author, reason });
  } catch (error) {
    logger.warn('[Agent] Refused try not noted', {
      keyId: author.key.id,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}

/** POST /api/v1/agent/entries: saves one purchase or income. */
export async function POST(request: Request): Promise<Response> {
  return await answerAgent(request, async ({ userId, keyId, keyName }) => {
    const author: AgentAuthor = {
      via: 'agent',
      key: { id: keyId, name: keyName },
      sent: '',
    };
    // The text itself is kept beside the entry, so it is read only once.
    let body: unknown;
    try {
      author.sent = await request.text();
      body = JSON.parse(author.sent);
    } catch {
      await keepRefusal(userId, author, BROKEN_JSON.body.message);
      return BROKEN_JSON;
    }

    const outcome = await saveForAgent({
      userId,
      author,
      body,
      idempotencyKey: request.headers.get('idempotency-key') ?? '',
    });
    // Never a shop or an amount.
    logger.info(`[Agent] ${outcome.status}`, {
      keyId,
      ...('entry' in outcome ? { entryId: outcome.entry.id } : {}),
      ...('reasons' in outcome ? { review: outcome.reasons } : {}),
    });
    if (outcome.status === 'invalid' || outcome.status === 'rate_limited') {
      await keepRefusal(userId, author, outcome.message);
    }
    return toReply(outcome);
  });
}

export {
  unknownAddress as GET,
  unknownAddress as PUT,
  unknownAddress as PATCH,
  unknownAddress as DELETE,
} from '@/lib/agent/http';
