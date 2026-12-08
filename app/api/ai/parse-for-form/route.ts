import { generateObject } from 'ai';
import { getServerSession } from 'next-auth';
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { hasUserConfirmedPaidFallback } from '@/app/api/ai/confirm-paid/route';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import {
  raceFreeProviders,
  executePaidFallback,
  PAID_FALLBACK,
} from '@/lib/ai/fallback';
import { PARSE_ENTRY_SYSTEM_PROMPT } from '@/lib/ai/prompts';
import { checkRateLimit, getRateLimitHeaders } from '@/lib/ai/rate-limit';
import { logger } from '@/lib/logger';

const parsedEntrySchema = z.object({
  fecha: z
    .string()
    .describe('Transaction date in ISO 8601 format (YYYY-MM-DD)'),
  tipo: z.string().describe('Category of the transaction'),
  accion: z
    .enum(['Ingreso', 'Gasto', 'Inversión'])
    .describe('Transaction type'),
  que: z.string().describe('Short description of the transaction'),
  plataforma_pago: z.string().describe('Payment method'),
  cantidad: z.number().positive().describe('Amount (always positive)'),
  detalle1: z.string().optional().describe('Optional extra detail 1'),
  detalle2: z.string().optional().describe('Optional extra detail 2'),
});

// Rate limit config: 5 parse-for-form requests per minute per user
const RATE_LIMIT_CONFIG = { maxRequests: 5, windowMs: 60 * 1000 };

export async function POST(request: NextRequest) {
  const startTime = Date.now();
  const requestId = crypto.randomUUID();

  // Authentication check
  const session = await getServerSession(authOptions);

  if (!session?.user.id) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const userId = session.user.id;

  // Rate limiting check
  const rateLimitResult = await checkRateLimit(
    `parse-form:${userId}`,
    RATE_LIMIT_CONFIG,
  );
  if (!rateLimitResult.allowed) {
    console.warn(`[Rate Limit] User ${userId} exceeded parse-form rate limit`, {
      requestId,
      retryAfter: rateLimitResult.retryAfter,
    });
    return NextResponse.json(
      {
        error: 'Límite de solicitudes excedido',
        message: `Demasiadas solicitudes. Inténtalo de nuevo en ${rateLimitResult.retryAfter} segundos.`,
        retryAfter: rateLimitResult.retryAfter,
      },
      {
        status: 429,
        headers: getRateLimitHeaders(rateLimitResult),
      },
    );
  }

  try {
    const body = await request.json();
    const { text } = body as {
      text: string;
    };

    // Check both header and body for paid fallback confirmation
    const confirmPaidFallbackHeader = request.headers.get('X-Confirm-Paid');
    const confirmPaidFallbackBody = body.confirmPaidFallback;
    const confirmPaidFallback =
      confirmPaidFallbackHeader === 'true' || confirmPaidFallbackBody === true;

    if (!text || typeof text !== 'string') {
      return NextResponse.json(
        { error: "Se requiere un campo 'text' con el mensaje." },
        {
          status: 400,
          headers: getRateLimitHeaders(rateLimitResult),
        },
      );
    }

    // Hard cap on user-supplied prompt size — see parse-entry route for
    // rationale (DoS / token-cost prevention).
    const MAX_TEXT_LENGTH = 4_000;
    if (text.length > MAX_TEXT_LENGTH) {
      return NextResponse.json(
        {
          error: 'El texto es demasiado largo.',
          message: `Máximo ${MAX_TEXT_LENGTH} caracteres.`,
        },
        {
          status: 413,
          headers: getRateLimitHeaders(rateLimitResult),
        },
      );
    }

    // Log AI request start
    logger.info(`[Parse Form Start] Request ${requestId}`, {
      userId,
      textLength: text.length,
      timestamp: new Date().toISOString(),
    });

    // Try free providers first (race them)
    const freeResult = await raceFreeProviders(
      async (model) => {
        // oxlint-disable-next-line typescript/no-deprecated -- generateText with Output.object needs testing against the free providers first
        const result = await generateObject({
          model,
          schema: parsedEntrySchema,
          system: PARSE_ENTRY_SYSTEM_PROMPT,
          prompt: text,
          maxRetries: 1,
        });

        return {
          result: {
            entry: result.object,
          },
          // Map AI SDK usage format to our format
          usage: {
            inputTokens: result.usage.inputTokens ?? 0,
            outputTokens: result.usage.outputTokens ?? 0,
          },
        };
      },
      { endpoint: '/api/ai/parse-for-form' },
    );

    let entry: z.infer<typeof parsedEntrySchema>;
    let costUsd = 0;
    let providerUsed = '';
    let modelUsed = '';

    if (freeResult.success) {
      // Free provider succeeded
      entry = freeResult.result.entry;
      costUsd = 0;
      providerUsed = freeResult.provider;
      modelUsed = freeResult.model;

      logger.info(
        `[Parse Form] Free provider succeeded: ${providerUsed}/${modelUsed}`,
      );
    } else {
      // All free providers failed
      console.warn(
        `[Parse Form] All free providers failed for user ${userId}`,
        {
          requestId,
          attempts: freeResult.attempts,
        },
      );

      // Check if user has already confirmed paid fallback
      const userConfirmed = hasUserConfirmedPaidFallback(userId);

      // If user hasn't confirmed and isn't confirming now, ask for confirmation
      if (!userConfirmed && !confirmPaidFallback) {
        return NextResponse.json(
          {
            error:
              'Todos los proveedores de IA gratuitos están actualmente no disponibles',
            message:
              'Podemos usar Kimi K2.5 (de pago) como respaldo. Esto costará aproximadamente $0.001-0.005 por solicitud.',
            requiresConfirmation: true,
            fallbackModel: PAID_FALLBACK.name,
            estimatedCost: '$0.001 - $0.005 por solicitud',
            freeProviderErrors: freeResult.attempts,
          },
          {
            status: 503,
            headers: getRateLimitHeaders(rateLimitResult),
          },
        );
      }

      // User confirmed, use paid fallback
      if (confirmPaidFallback || userConfirmed) {
        const paidResult = await executePaidFallback(
          async (model) => {
            // oxlint-disable-next-line typescript/no-deprecated -- generateText with Output.object needs testing against the free providers first
            const result = await generateObject({
              model,
              schema: parsedEntrySchema,
              system: PARSE_ENTRY_SYSTEM_PROMPT,
              prompt: text,
              maxRetries: 2,
            });

            return {
              result: {
                entry: result.object,
              },
              // Map AI SDK usage format to our format
              usage: {
                inputTokens: result.usage.inputTokens ?? 0,
                outputTokens: result.usage.outputTokens ?? 0,
              },
            };
          },
          { endpoint: '/api/ai/parse-for-form' },
        );

        if (paidResult.success) {
          entry = paidResult.result.entry;
          costUsd = paidResult.costUsd;
          providerUsed = PAID_FALLBACK.provider;
          modelUsed = PAID_FALLBACK.modelId;

          logger.info(
            `[Parse Form] Paid fallback succeeded: ${providerUsed}/${modelUsed}, cost: $${costUsd.toFixed(6)}`,
          );
        } else {
          // Paid fallback also failed
          return NextResponse.json(
            {
              error: 'Servicio de IA temporalmente no disponible',
              message:
                'Tanto los proveedores gratuitos como los de pago están actualmente no disponibles. Por favor, inténtalo de nuevo más tarde.',
              freeProviderErrors: freeResult.attempts,
              paidProviderError: paidResult.error,
            },
            {
              status: 503,
              headers: getRateLimitHeaders(rateLimitResult),
            },
          );
        }
      } else {
        // Should not reach here
        return NextResponse.json(
          {
            error: 'Error inesperado',
            message: 'Ocurrió un error inesperado al procesar tu solicitud.',
          },
          {
            status: 500,
            headers: getRateLimitHeaders(rateLimitResult),
          },
        );
      }
    }

    // Calculate current time for the form
    const now = new Date();

    // Parse the date string to create a proper date object
    const fechaDate = new Date(entry.fecha);
    if (isNaN(fechaDate.getTime())) {
      // If date is invalid, use today
      fechaDate.setTime(now.getTime());
    }

    // Log successful request
    const duration = Date.now() - startTime;
    logger.info(`[Parse Form Success] Request ${requestId} completed`, {
      userId,
      provider: providerUsed,
      model: modelUsed,
      costUsd,
      durationMs: duration,
      timestamp: new Date().toISOString(),
    });

    // Return parsed data for form pre-filling
    // Note: We don't create the entry - we just return the data for the user to confirm
    return NextResponse.json(
      {
        success: true,
        parsedData: {
          fecha: fechaDate.toISOString().split('T')[0], // YYYY-MM-DD
          hora: now.getHours(),
          minuto: now.getMinutes(),
          tipo: entry.tipo,
          accion: entry.accion,
          que: entry.que,
          plataforma_pago: entry.plataforma_pago,
          cantidad: entry.cantidad,
          detalle1: entry.detalle1 ?? '',
          detalle2: entry.detalle2 ?? '',
        },
        originalText: text,
        providerUsed,
        modelUsed,
        costUsd: costUsd > 0 ? costUsd : undefined,
        isPaidFallback: costUsd > 0,
        redirectTo: '/new',
      },
      {
        headers: {
          ...getRateLimitHeaders(rateLimitResult),
          'X-Provider-Used': providerUsed,
          'X-Model-Used': modelUsed,
          'X-Cost-USD': costUsd.toFixed(6),
        },
      },
    );
  } catch (error) {
    const duration = Date.now() - startTime;
    console.error(`[Parse Form Error] Request ${requestId}:`, {
      error: error instanceof Error ? error.message : 'Unknown error',
      stack: error instanceof Error ? error.stack : undefined,
      userId,
      durationMs: duration,
      timestamp: new Date().toISOString(),
    });

    return NextResponse.json(
      {
        success: false,
        error: 'Error al procesar el mensaje.',
      },
      {
        status: 500,
        headers: getRateLimitHeaders(rateLimitResult),
      },
    );
  }
}
