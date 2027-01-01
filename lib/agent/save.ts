import { createHmac } from 'node:crypto';

import { waitingReasons } from '@/lib/agent/checks';
import { toAgentEntry } from '@/lib/agent/entry';
import {
  loadOwnerLists,
  pickCategory,
  pickPayment,
  pickPerson,
} from '@/lib/agent/lists';
import {
  dailyLimitMessage,
  repeatedMessage,
  savedMessage,
} from '@/lib/agent/messages';
import { readStoredEntry, type StoredEntry } from '@/lib/agent/repo';
import {
  momentOf,
  parseSaveRequest,
  type Refusal,
  type SaveRequest,
} from '@/lib/agent/request';
import type { AgentEntry } from '@/lib/agent/schema';
import { checkRateLimit } from '@/lib/ai/rate-limit';
import { agentOrigen, type ReviewReason } from '@/lib/captures/origen';
import { withCaptureLock } from '@/lib/captures/repo';
import type { AgentAuthor } from '@/lib/entries/author';
import {
  insertEntry,
  isUniqueViolation,
  listUserTags,
} from '@/lib/entries/repo';
import { normalizeTags, tagKey } from '@/lib/entries/tags';
import { fileSpoken } from '@/lib/filing/file-spoken';
import { logger } from '@/lib/logger';
import { normalizeMerchantName } from '@/lib/merchants/normalize';
import { findSimilarReceiptEntry } from '@/lib/receipts/dedupe';
import {
  madridClock,
  madridToday,
  storedInstant,
} from '@/lib/receipts/madrid-date';
import { ensureCategory } from '@/lib/server-data';
import { halfOf, shouldSplitTransaction } from '@/lib/utils';

/**
 * One request from an agent in, at most one entry out. What was sent is kept,
 * and the owner's own entries fill in the rest. A mistake the agent can fix is
 * refused; something only the owner can answer is saved, and waits.
 */

const SAVES_PER_DAY = 100;
const DAY_MS = 86_400_000;

export type SaveOutcome =
  | {
      status: 'saved' | 'needs_review';
      message: string;
      entry: AgentEntry;
      /** An entry that may be the same purchase. */
      similar?: AgentEntry;
      /** For the log. An answer has them as `entry.motivos`. */
      reasons: ReviewReason[];
    }
  | { status: 'duplicate'; message: string; entry: AgentEntry }
  | { status: 'invalid'; message: string; field?: string; allowed?: string[] }
  | { status: 'rate_limited'; message: string; retryAfter: number };

const invalid = (refusal: Refusal): SaveOutcome => ({
  status: 'invalid',
  ...refusal,
});

function duplicate(stored: StoredEntry, today: string): SaveOutcome {
  const entry = toAgentEntry(stored);
  return {
    status: 'duplicate',
    message: repeatedMessage({ entry, que: stored.que }, today),
    entry,
  };
}

/**
 * Names one request. The day and the content count too: an agent that always
 * sends the same key must not lose the coffee of tomorrow.
 */
function requestHash(
  keyId: string,
  idempotencyKey: string,
  today: string,
  request: SaveRequest,
): string {
  // `keyId` is the id of the row, not the key itself. It keeps two agents apart.
  return createHmac('sha256', keyId)
    .update(JSON.stringify([idempotencyKey, today, request]))
    .digest('hex');
}

/** The tags to store, in the owner's spelling, and the ones that are new. */
async function resolveTags(
  sent: readonly string[],
  userId: string,
): Promise<{ tags: string[]; newTags: string[] }> {
  if (sent.length === 0) return { tags: [], newTags: [] };
  const owned = await listUserTags(userId);
  const known = new Set(owned.map(tagKey));
  const tags = normalizeTags(sent, owned);
  return { tags, newTags: tags.filter((tag) => !known.has(tagKey(tag))) };
}

export async function saveForAgent(input: {
  userId: string;
  author: AgentAuthor;
  body: unknown;
  /** `''` when the agent sent none. */
  idempotencyKey: string;
  now?: Date;
}): Promise<SaveOutcome> {
  const { userId, author, idempotencyKey } = input;
  const keyId = author.key.id;
  const now = input.now ?? new Date();
  const today = madridToday(now);

  const parsed = parseSaveRequest(input.body, now);
  if (!parsed.ok) return invalid(parsed.refusal);
  const request = parsed.value;

  const contentHash = idempotencyKey
    ? requestHash(keyId, idempotencyKey, today, request)
    : undefined;
  if (contentHash) {
    const first = await readStoredEntry({ contentHash }, userId);
    if (first) return duplicate(first, today);
  }

  const lists = await loadOwnerLists(userId, now);
  const categoria = request.categoria
    ? pickCategory(request.categoria, lists)
    : null;
  if (categoria?.ok === false) return invalid(categoria.refusal);
  const pago = request.pago ? pickPayment(request.pago, lists) : null;
  if (pago?.ok === false) return invalid(pago.refusal);
  const quien = request.quien ? pickPerson(request.quien, lists) : null;
  if (quien?.ok === false) return invalid(quien.refusal);

  const { accion, nota, dato } = request;
  const filing = await fileSpoken({
    userId,
    comercio: request.comercio,
    accion,
    categoria: categoria?.value ?? null,
    pago: pago?.value ?? '',
    pagoHabitual: lists.payments[0],
  });
  const { tags, newTags } = await resolveTags(request.etiquetas, userId);

  const limit = await checkRateLimit(`agent-save:${keyId}`, {
    maxRequests: SAVES_PER_DAY,
    windowMs: DAY_MS,
  });
  if (!limit.allowed) {
    return {
      status: 'rate_limited',
      message: dailyLimitMessage(SAVES_PER_DAY),
      retryAfter: limit.retryAfter,
    };
  }

  const importe = request.importe ?? 0;
  const { plataforma_pago } = filing;
  const { dia, hora } = momentOf(request, now);
  const clock = madridClock(now);
  // The form's rule: an entry on the shared account holds the owner's half.
  const cantidad = shouldSplitTransaction(plataforma_pago, nota, accion)
    ? halfOf(importe)
    : importe;
  const values = {
    fecha: storedInstant(dia, hora),
    tipo: filing.tipo,
    accion,
    que: filing.que,
    plataforma_pago,
    cantidad,
    detalle1: nota,
    detalle2: filing.comercio,
    quien: quien?.value ?? 'Yo',
    tags,
    dato_valor: dato?.valor ?? null,
    dato_unidad: dato?.unidad ?? null,
  };

  // The same lock as for a screenshot: a spoken entry and the screenshot of
  // that payment can arrive together, and the second must see the first.
  let saved: {
    id: string;
    origen: string;
    reasons: ReviewReason[];
    similar: StoredEntry | null;
  };
  try {
    saved = await withCaptureLock(userId, async (db) => {
      const found = await findSimilarReceiptEntry(
        {
          fecha: dia,
          hora: clock.hora,
          minuto: clock.minuto,
          // The check compares normalised names. "24/7" has none and would
          // not match itself; without any name the same Qué counts.
          comercios: [request.comercio, filing.comercio].filter(
            (name) => normalizeMerchantName(name) !== '',
          ),
          que: filing.que,
          maxDayDifference: 0,
          byDueDate: true,
          cantidad: importe,
          plataforma_pago,
        },
        userId,
        accion,
        db,
      );
      const similar = found
        ? await readStoredEntry({ id: found.entry.id }, userId, db)
        : null;
      const reasons = waitingReasons(
        {
          importe,
          dia,
          filing: filing.review,
          duplicado: found !== null,
          dudoso: request.dudoso,
        },
        today,
      );
      const origen = agentOrigen(reasons);
      const id = await insertEntry(
        { ...values, content_hash: contentHash, origen },
        userId,
        author,
        db,
      );
      return { id, origen, reasons, similar };
    });
  } catch (error) {
    // The same request twice at once: the unique index on
    // (user_id, content_hash) let exactly one of them in.
    if (contentHash && isUniqueViolation(error)) {
      const winner = await readStoredEntry({ contentHash }, userId);
      if (winner) return duplicate(winner, today);
    }
    throw error;
  }

  // The entry is in the ledger. From here on nothing may fail the request.
  try {
    await ensureCategory(userId, filing.tipo);
  } catch (error) {
    logger.warn('[Agent] Category provisioning failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }

  const { id, origen, reasons, similar } = saved;
  const entry = toAgentEntry({ ...values, id, origen });
  return {
    status: reasons.length > 0 ? 'needs_review' : 'saved',
    message: savedMessage({ entry, que: filing.que }, reasons, newTags, today),
    entry,
    ...(similar ? { similar: toAgentEntry(similar) } : {}),
    reasons,
  };
}
