import { decideCapture, type UnreadableReason } from '@/lib/captures/decide';
import {
  dailyLimitMessage,
  duplicateMessage,
  reviewMessage,
  savedMessage,
  UNAVAILABLE_MESSAGE,
  unreadableMessage,
} from '@/lib/captures/messages';
import { halfNote, joinNotes } from '@/lib/captures/notes';
import { captureOrigen, type ReviewReason } from '@/lib/captures/origen';
import { matchPaymentPlatform } from '@/lib/captures/platform';
import { listPaymentPlatforms, withCaptureLock } from '@/lib/captures/repo';
import type { KeyRef } from '@/lib/entries/author';
import { insertEntry, isUniqueViolation } from '@/lib/entries/repo';
import { fileEntry, loadOwnerPairs } from '@/lib/filing/file-entry';
import { pairLine } from '@/lib/filing/pairs';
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
import { ensureCategory } from '@/lib/server-data';
import { halfOf, shouldSplitTransaction } from '@/lib/utils';

/**
 * One screenshot in, at most one entry out. The order matters:
 *
 * 1. Exact image already saved (content hash): answer from the database,
 *    no model call, nothing saved.
 * 2. Read the image with the free vision model, which also picks from the
 *    owner's own list of Categoría and Qué. It failed: nothing saved.
 * 3. Apply the saving rules (`decideCapture`). Unreadable: nothing saved.
 * 4. File it the way the owner files that shop (`fileEntry`), and find the
 *    platform. On the shared account only the owner's half is kept, as the
 *    form does.
 * 5. Link it to the printed name, so that once the owner confirms the entry
 *    the same print finds their Comercio.
 * 6. Under the user's capture lock, ask the database for a similar entry
 *    (same shop, whole amount, day) and insert. A similar entry does not
 *    stop the save; it adds a reason to check.
 *
 * Every capture is stored as pending: the owner confirms each one.
 *
 * The image itself is never stored; only its SHA-256 goes into
 * `content_hash`, which is what makes step 1 work.
 */

/** Used when neither the screen nor the shop's history names a platform. */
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
  /** `captura_revisar`, with codes when there is something to check. */
  origen: string;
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
  detalle2: string | null;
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
    detalle2: entry.detalle2,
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
  /** The key of the phone that sent it. */
  key: KeyRef;
  image: GuardedImage;
  now?: Date;
}): Promise<CaptureOutcome> {
  const { userId, key, image } = input;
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

  const pairs = await loadOwnerPairs(userId, now);
  const read = await readPaymentImage(image, {
    endpoint: '/api/v1/captures',
    clases: pairs.map(pairLine),
    now,
  });
  if (!read.success) {
    return {
      status: 'unavailable',
      message: read.dailyLimit
        ? dailyLimitMessage(read.dailyLimit.retryAt)
        : UNAVAILABLE_MESSAGE,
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

  // The bank the screenshot comes from is the platform. Matched to the
  // owner's own spelling when one clearly corresponds, otherwise its name.
  // A paper receipt has no bank, so the printed method stands in.
  const shown = facts.banco || facts.plataforma_pago;
  const platformHint = shown
    ? (matchPaymentPlatform(shown, await ownPlatforms(userId)) ?? shown)
    : '';

  const filing = await fileEntry({
    userId,
    facts,
    accion: draft.accion,
    pairs,
  });
  review.push(...filing.review);
  // `||`: an empty string means "not known", and the column is NOT NULL.
  const plataforma_pago =
    platformHint || filing.plataformaHabitual || FALLBACK_PLATFORM;

  // The form's shared-account rule, with the form's invariant: the stored
  // platform decides the stored amount. The form doubles the amount of any
  // entry whose platform triggers the split and halves it again on save, so
  // an entry on the shared account must hold the half, and any other entry
  // the full amount. Anything else would show double in the form.
  //
  // So the platform being stored decides: on the shared account (or naming
  // it in the description) only the owner's half is stored, exactly as the
  // form stores it; otherwise the full amount. Shown for review whenever it
  // splits, because the rule is easy to miss, and whenever the shop's history
  // disagrees with the screenshot about the shared account, in either
  // direction: no bank screen prints the owner's own label for it, and the
  // screenshot wins over history. The wording says which way it went.
  const splits = (platform: string) =>
    shouldSplitTransaction(platform, draft.descripcion, draft.accion);
  const usual = filing.plataformaHabitual;
  const split = splits(plataforma_pago);
  const historyDisagrees = usual !== '' && splits(usual) !== split;
  let cantidad = draft.cantidad;
  const notes = [draft.descripcion, ...draft.notas];
  let total: number | undefined;
  if (split || historyDisagrees) review.push('compartido');
  if (split && draft.cantidad > 0) {
    total = draft.cantidad;
    cantidad = halfOf(draft.cantidad);
    notes.push(halfNote(total));
  }

  const values = {
    fecha: draft.fecha,
    tipo: filing.tipo,
    accion: draft.accion,
    que: filing.que,
    plataforma_pago,
    cantidad,
    detalle1: joinNotes(notes),
    detalle2: filing.comercio,
    confianza: draft.confianza,
  };

  let merchantId: string | undefined;
  try {
    merchantId = await recordMerchantSeen(userId, facts.comercio);
  } catch (error) {
    logger.warn('[Capture] Merchant write failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }

  // The similar-entry check and the insert run under this user's capture
  // lock, so two different screenshots of one payment arriving together are
  // checked one after the other: the second sees the first and is flagged.
  // The check compares whole payments: the amount on screen here, and twice
  // the stored half for an entry on the shared account, so the same payment
  // matches whichever platform each copy was stored under.
  const clock = madridClock(now);
  let id: string;
  let origen: string;
  try {
    ({ id, origen } = await withCaptureLock(userId, async (db) => {
      const similar = await findSimilarReceiptEntry(
        {
          fecha: draft.dia,
          hora: clock.hora,
          minuto: clock.minuto,
          comercios: [facts.comercio, filing.comercio],
          que: filing.que,
          byDueDate: true,
          cantidad: draft.cantidad,
          plataforma_pago,
        },
        userId,
        draft.accion,
        db,
      );
      if (similar) review.push('duplicado');

      const stored = captureOrigen(review);
      const entryId = await insertEntry(
        {
          ...values,
          quien: 'Yo',
          merchant_id: merchantId,
          content_hash: image.contentHash,
          origen: stored,
        },
        userId,
        { via: 'capture', key },
        db,
      );
      return { id: entryId, origen: stored };
    }));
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
    await ensureCategory(userId, filing.tipo);
  } catch (error) {
    logger.warn('[Capture] Category provisioning failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }

  const entry: SavedCapture = { id, dia: draft.dia, origen, ...values };

  return review.length > 0
    ? {
        status: 'needs_review',
        message: reviewMessage(
          {
            ...entry,
            mitadDe: total,
            // Never word an unconverted amount as euros.
            importe:
              draft.cantidad > 0 ? undefined : (draft.original ?? undefined),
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
        message: savedMessage({ ...entry, mitadDe: total }, today),
        entry,
        review,
        provider: read.provider,
        model: read.model,
      };
}
