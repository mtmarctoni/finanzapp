import {
  decideCapture,
  ORIGEN_CAPTURA,
  ORIGEN_CAPTURA_REVISAR,
  type ReviewReason,
  type UnreadableReason,
} from '@/lib/captures/decide';
import {
  duplicateMessage,
  reviewMessage,
  savedMessage,
  UNAVAILABLE_MESSAGE,
  unreadableMessage,
} from '@/lib/captures/messages';
import { matchPaymentPlatform } from '@/lib/captures/platform';
import { listPaymentPlatforms } from '@/lib/captures/repo';
import { insertEntry, isUniqueViolation } from '@/lib/entries/repo';
import { logger } from '@/lib/logger';
import { recordMerchantSeen } from '@/lib/merchants/repo';
import {
  findEntryByContentHash,
  findSimilarReceiptEntry,
  type ExistingEntrySummary,
} from '@/lib/receipts/dedupe';
import { readPaymentImage } from '@/lib/receipts/extract';
import type { GuardedImage } from '@/lib/receipts/image';
import { madridClock, madridToday } from '@/lib/receipts/madrid-date';
import { resolveMerchantClassification } from '@/lib/receipts/resolve';
import { ensureCategory } from '@/lib/server-data';

/**
 * One screenshot in, at most one entry out. The order matters:
 *
 * 1. Exact image already saved (content hash): answer from the database,
 *    no model call, nothing saved.
 * 2. Read the image with the free vision models. All failed: nothing saved.
 * 3. Apply the saving rules (`decideCapture`). Unreadable: nothing saved.
 * 4. Ask the database for a similar entry (same shop, amount, day): if one
 *    exists the new entry is still saved, but marked for review.
 * 5. Resolve category and platform, remember the merchant, insert.
 *
 * The image itself is never stored; only its SHA-256 goes into
 * `content_hash`, which is what makes step 1 work.
 */

/** Used when neither the screen nor the merchant memory names a platform. */
const FALLBACK_PLATFORM = 'Tarjeta';

interface SavedCapture {
  id: string;
  fecha: string;
  dia: string;
  tipo: string;
  accion: 'Gasto' | 'Ingreso';
  que: string;
  plataforma_pago: string;
  cantidad: number;
  detalle1: string;
  detalle2: string;
  origen: typeof ORIGEN_CAPTURA | typeof ORIGEN_CAPTURA_REVISAR;
  confianza: number;
}

interface DuplicateCapture {
  id: string;
  dia: string;
  tipo: string;
  accion: string;
  que: string;
  plataforma_pago: string;
  cantidad: number;
}

export type CaptureOutcome =
  | {
      status: 'saved' | 'needs_review';
      message: string;
      entry: SavedCapture;
      review: ReviewReason[];
      provider: string;
      model: string;
    }
  | { status: 'duplicate'; message: string; entry: DuplicateCapture }
  | { status: 'unreadable'; message: string; reason: UnreadableReason }
  | { status: 'unavailable'; message: string; attempts: string[] };

function toDuplicate(entry: ExistingEntrySummary): DuplicateCapture {
  return {
    id: entry.id,
    dia: entry.fecha,
    tipo: entry.tipo,
    accion: entry.accion,
    que: entry.que,
    plataforma_pago: entry.plataforma_pago,
    // `numeric` comes back from the driver as a string.
    cantidad: Number(entry.cantidad),
  };
}

async function ownPlatforms(userId: string): Promise<string[]> {
  try {
    return await listPaymentPlatforms(userId);
  } catch (error) {
    logger.warn('[Capture] Platform list failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return [];
  }
}

export async function processCapture(input: {
  userId: string;
  image: GuardedImage;
  now?: Date;
}): Promise<CaptureOutcome> {
  const { userId, image } = input;
  const now = input.now ?? new Date();
  const today = madridToday(now);

  const exact = await findEntryByContentHash(image.contentHash, userId);
  if (exact) {
    const entry = toDuplicate(exact);
    return {
      status: 'duplicate',
      message: duplicateMessage(entry, today),
      entry,
    };
  }

  const read = await readPaymentImage(image, {
    endpoint: '/api/v1/captures',
    now,
  });
  if (!read.success) {
    return {
      status: 'unavailable',
      message: UNAVAILABLE_MESSAGE,
      attempts: read.attempts,
    };
  }

  const { facts } = read;
  const decision = decideCapture(facts, today);
  if (decision.kind === 'unreadable') {
    return {
      status: 'unreadable',
      message: unreadableMessage(decision.reason),
      reason: decision.reason,
    };
  }

  const { draft } = decision;
  const review = [...decision.review];

  const clock = madridClock(now);
  const similar = await findSimilarReceiptEntry(
    {
      fecha: draft.dia,
      hora: clock.hora,
      minuto: clock.minuto,
      comercio: draft.que,
      cantidad: draft.cantidad,
      plataforma_pago: facts.plataforma_pago,
    },
    userId,
    draft.accion,
  );
  if (similar) review.push('duplicado');

  // The bank the screenshot comes from is the platform. Matched to the
  // owner's own spelling when one clearly corresponds, otherwise its name.
  // A paper receipt has no bank, so the printed method stands in.
  const shown = facts.banco || facts.plataforma_pago;
  const platformHint = shown
    ? (matchPaymentPlatform(shown, await ownPlatforms(userId)) ?? shown)
    : '';

  const classification = await resolveMerchantClassification({
    userId,
    comercio: draft.que,
    modelTipo: facts.tipo,
    modelPlataformaPago: platformHint,
  });
  // `||`: an empty string means "not known", and the column is NOT NULL.
  const plataforma_pago =
    classification.plataforma_pago.trim() || FALLBACK_PLATFORM;

  let merchantId = classification.merchantId;
  try {
    const seen = await recordMerchantSeen(
      userId,
      draft.que,
      classification.tipo,
      plataforma_pago,
    );
    merchantId = seen.id;
  } catch (error) {
    logger.warn('[Capture] Merchant write failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }

  const origen = review.length > 0 ? ORIGEN_CAPTURA_REVISAR : ORIGEN_CAPTURA;

  let id: string;
  try {
    id = await insertEntry(
      {
        fecha: draft.fecha,
        tipo: classification.tipo,
        accion: draft.accion,
        que: draft.que,
        plataforma_pago,
        cantidad: draft.cantidad,
        detalle1: draft.detalle1,
        detalle2: draft.detalle2,
        quien: 'Yo',
        merchant_id: merchantId ?? undefined,
        content_hash: image.contentHash,
        origen,
        confianza: draft.confianza,
      },
      userId,
    );
  } catch (error) {
    // The same image sent twice at once: the unique index on
    // (user_id, content_hash) let exactly one of them in.
    if (isUniqueViolation(error)) {
      const winner = await findEntryByContentHash(image.contentHash, userId);
      if (winner) {
        const entry = toDuplicate(winner);
        return {
          status: 'duplicate',
          message: duplicateMessage(entry, today),
          entry,
        };
      }
    }
    throw error;
  }

  // Same as a manual save: a new category becomes selectable in the forms.
  // Best-effort, the entry is already in the ledger.
  try {
    await ensureCategory(userId, classification.tipo);
  } catch (error) {
    logger.warn('[Capture] Category provisioning failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }

  const entry: SavedCapture = {
    id,
    fecha: draft.fecha,
    dia: draft.dia,
    tipo: classification.tipo,
    accion: draft.accion,
    que: draft.que,
    plataforma_pago,
    cantidad: draft.cantidad,
    detalle1: draft.detalle1,
    detalle2: draft.detalle2,
    origen,
    confianza: draft.confianza,
  };

  return review.length > 0
    ? {
        status: 'needs_review',
        message: reviewMessage(
          {
            ...entry,
            // Never word an unconverted amount as euros.
            importe:
              review.includes('moneda') || review.includes('sin_moneda')
                ? `${draft.cantidad.toFixed(2).replace('.', ',')} ${facts.moneda || '(moneda no indicada)'}`
                : undefined,
          },
          review,
          today,
        ),
        entry,
        review,
        provider: read.provider,
        model: read.model,
      }
    : {
        status: 'saved',
        message: savedMessage(entry, today),
        entry,
        review,
        provider: read.provider,
        model: read.model,
      };
}
