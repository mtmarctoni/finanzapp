import { getServerSession } from 'next-auth';
import { type NextRequest, NextResponse } from 'next/server';

import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { checkRateLimit, getRateLimitHeaders } from '@/lib/ai/rate-limit';
import type { ReceiptReviewReason } from '@/lib/definitions';
import { logger } from '@/lib/logger';
import { recordMerchantSeen } from '@/lib/merchants/repo';
import {
  findEntryByContentHash,
  findSimilarReceiptEntry,
  type ReceiptCandidate,
} from '@/lib/receipts/dedupe';
import { readPaymentImage } from '@/lib/receipts/extract';
import {
  ReceiptImageError,
  rejectDeclaredOversize,
  validateImageUpload,
} from '@/lib/receipts/image';
import { madridClock, madridToday } from '@/lib/receipts/madrid-date';
import { resolveMerchantClassification } from '@/lib/receipts/resolve';

/** A read can wait for Groq's limit; see the same setting on /api/v1/captures. */
export const maxDuration = 60;

/** Images cost more than text, so the budget is tighter than parse-for-form. */
const RATE_LIMIT_CONFIG = { maxRequests: 3, windowMs: 60 * 1000 };

/** Below this the form is pre-filled but flagged for the user to check. */
const LOW_CONFIDENCE = 0.5;

export async function POST(request: NextRequest) {
  const startTime = Date.now();
  const requestId = crypto.randomUUID();

  const session = await getServerSession(authOptions);
  if (!session?.user.id) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }
  const userId = session.user.id;

  const rateLimitResult = await checkRateLimit(
    `parse-receipt:${userId}`,
    RATE_LIMIT_CONFIG,
  );
  if (!rateLimitResult.allowed) {
    return NextResponse.json(
      {
        error: 'Límite de solicitudes excedido',
        message: `Demasiadas imágenes. Inténtalo de nuevo en ${rateLimitResult.retryAfter} segundos.`,
        retryAfter: rateLimitResult.retryAfter,
      },
      {
        status: 429,
        headers: getRateLimitHeaders(rateLimitResult),
      },
    );
  }

  const headers = getRateLimitHeaders(rateLimitResult);
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    return NextResponse.json(
      { error: 'Se requiere un envío multipart/form-data con el campo image.' },
      { status: 415, headers },
    );
  }

  let image: Awaited<ReturnType<typeof validateImageUpload>>;
  try {
    rejectDeclaredOversize(request);
    const formData = await request.formData();
    const field = formData.get('image');
    if (!(field instanceof File)) {
      return NextResponse.json(
        { error: "Se requiere un archivo en el campo 'image'." },
        { status: 400, headers },
      );
    }
    image = await validateImageUpload(field);
  } catch (error) {
    if (error instanceof ReceiptImageError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode, headers },
      );
    }
    logger.error(`[Parse Receipt] Guard error ${requestId}`, {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(
      { error: 'No se pudo leer el archivo.' },
      { status: 400, headers },
    );
  }

  // The cheapest possible answer: this exact image is already stored. This
  // lookup deliberately runs BEFORE the model race — a re-upload costs zero
  // model calls, which is the entire reason the bytes were hashed first.
  const exact = await findEntryByContentHash(image.contentHash, userId);
  if (exact) {
    logger.info(`[Parse Receipt] Exact duplicate ${requestId}`, {
      userId,
      entryId: exact.id,
    });
    return NextResponse.json(
      { success: true, duplicate: true, duplicateKind: 'exact', entry: exact },
      { headers },
    );
  }

  logger.info(`[Parse Receipt Start] ${requestId}`, {
    userId,
    mediaType: image.mediaType,
    bytes: image.byteLength,
  });

  // The same reader the screenshot capture endpoint uses, so a bank-app
  // screen dropped into the quick-add sheet is understood just as well.
  const now = new Date();
  const freeResult = await readPaymentImage(image, {
    endpoint: '/api/ai/parse-receipt',
    now,
  });

  if (!freeResult.success) {
    logger.warn(`[Parse Receipt] The vision model failed ${requestId}`, {
      userId,
      attempts: freeResult.attempts,
    });
    return NextResponse.json(
      {
        success: false,
        error: 'No hemos podido leer la imagen con ningún modelo disponible.',
        message: 'Prueba con una foto más nítida o escribe la entrada a mano.',
        modelErrors: freeResult.attempts,
      },
      { status: 503, headers },
    );
  }

  const facts = freeResult.facts;

  // A list of several movements with none singled out names no purchase:
  // prefilling one of them would be a guess.
  if (facts.documento === 'lista' && !facts.destacado) {
    return NextResponse.json(
      {
        success: false,
        field: 'documento',
        error: 'La imagen muestra varios movimientos.',
        message:
          'Abre el movimiento concreto en tu banco y haz la captura de esa pantalla.',
      },
      { status: 422, headers },
    );
  }

  // In a foreign currency the euro charge is the amount, when the screen
  // shows it. Otherwise the form gets the shown amount and the user corrects
  // it: the form is a prefill, and nothing here converts currencies. A
  // receipt that prints no currency ("TOTAL 12,50") is taken as euros, as it
  // always was here; only the unattended capture endpoint refuses to.
  const cantidad = facts.cantidadEur ?? facts.cantidad;

  // A successful read is not a usable read. An unreadable total must never
  // reach the form, where it would be saved as a 0 expense.
  if (!Number.isFinite(cantidad) || cantidad <= 0) {
    return NextResponse.json(
      {
        success: false,
        field: 'cantidad',
        error: 'No se ha podido leer el importe.',
        message:
          'Haz una foto más cerca del total, o con mejor luz, e inténtalo de nuevo.',
      },
      { status: 422, headers },
    );
  }

  const comercio = facts.comercio;
  if (!comercio) {
    return NextResponse.json(
      {
        success: false,
        field: 'comercio',
        error: 'No se ha podido leer el comercio.',
        message:
          'Haz una foto donde se vea el nombre del comercio, e inténtalo de nuevo.',
      },
      { status: 422, headers },
    );
  }

  // "Today" and the fallback clock are Madrid's, not the server's UTC. A
  // time printed on the receipt is used when its date was read too; a time
  // without a date, or no time, falls back to now.
  const fecha = facts.fecha ?? madridToday(now);
  const printed =
    facts.fecha !== null && facts.hora !== null ? facts.hora : null;
  const clock = printed
    ? {
        hora: Number(printed.slice(0, 2)),
        minuto: Number(printed.slice(3, 5)),
      }
    : madridClock(now);
  // The form is a prefill the owner checks, but its default must still be
  // the cautious one: income only on a recognised, uncontradicted reading.
  const accion =
    facts.direccion === 'ingreso' && !facts.direccionDudosa
      ? 'Ingreso'
      : 'Gasto';

  const candidate: ReceiptCandidate = {
    fecha,
    hora: clock.hora,
    minuto: clock.minuto,
    comercio,
    cantidad,
    plataforma_pago: facts.plataforma_pago,
  };

  const similar = await findSimilarReceiptEntry(candidate, userId, accion);
  if (similar) {
    logger.info(`[Parse Receipt] Similar duplicate ${requestId}`, {
      userId,
      entryId: similar.entry.id,
      score: similar.score,
    });
    return NextResponse.json(
      {
        success: true,
        duplicate: true,
        duplicateKind: 'similar',
        entry: similar.entry,
      },
      { headers },
    );
  }

  const classification = await resolveMerchantClassification({
    userId,
    comercio,
    modelTipo: facts.tipo,
    modelPlataformaPago: facts.plataforma_pago,
  });

  // Best-effort: a failed write must not cost the user their parse. When it
  // does succeed, its id is what the saved entry points at — the classification
  // could not know it, because on a first sighting the row did not exist yet.
  let merchantId = classification.merchantId;
  try {
    const seen = await recordMerchantSeen(
      userId,
      comercio,
      classification.tipo,
      classification.plataforma_pago,
    );
    merchantId = seen.id;
  } catch (error) {
    logger.warn(`[Parse Receipt] Merchant write failed ${requestId}`, {
      userId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }

  const confianza = facts.confianza;
  const reviewReasons: ReceiptReviewReason[] = [];
  if (confianza < LOW_CONFIDENCE) reviewReasons.push('confianza');
  if (facts.divisa === 'foreign') reviewReasons.push('moneda');
  if (facts.otroImporteEur !== null) reviewReasons.push('importes');

  logger.info(`[Parse Receipt Success] ${requestId}`, {
    userId,
    provider: freeResult.provider,
    model: freeResult.model,
    categorySource: classification.source,
    durationMs: Date.now() - startTime,
  });

  return NextResponse.json(
    {
      success: true,
      duplicate: false,
      contentHash: image.contentHash,
      parsedData: {
        fecha,
        hora: clock.hora,
        minuto: clock.minuto,
        tipo: classification.tipo,
        accion,
        que: comercio,
        // Placeholder only. The column is NOT NULL and the form requires a
        // value, so the prefill cannot stay empty — but the truth is reported
        // in `receipt.plataforma_pago` so the UI can say it was not read.
        // `||`, not `??`: `''` here means "not printed on the receipt" and
        // must fall through to the placeholder. The rule does not ask for
        // `??` here because the operand is a plain, non-nullable `string`.
        plataforma_pago: classification.plataforma_pago || 'Efectivo',
        cantidad,
        detalle1: facts.detalle1,
        detalle2: '',
        merchant_id: merchantId ?? undefined,
      },
      receipt: {
        contentHash: image.contentHash,
        confianza,
        // The form's flags, not the capture rules: a person reviews the
        // prefill anyway, so only what would be easy to miss is flagged,
        // and the form names each reason.
        needsReview: reviewReasons.length > 0,
        reviewReasons,
        comercio,
        categorySource: classification.source,
        merchantId,
        /** What was actually known — `''` when neither ticket nor memory had it. */
        plataforma_pago: classification.plataforma_pago,
      },
      providerUsed: freeResult.provider,
      modelUsed: freeResult.model,
    },
    {
      headers: {
        ...headers,
        'X-Provider-Used': freeResult.provider,
        'X-Model-Used': freeResult.model,
      },
    },
  );
}
