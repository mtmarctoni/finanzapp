import { createClient } from '@vercel/postgres';
import { type NextRequest, NextResponse } from 'next/server';
import { ZodError } from 'zod';

import { authenticateAndRateLimitApiRequest } from '@/lib/api-auth';
import { isAgentKey, sentKeys } from '@/lib/api-key-kind';
import {
  CreateEntrySchema,
  BatchCreateEntrySchema,
  ENTRY_FIELD_KEYS,
} from '@/lib/api-validation';
import type { CreateEntryInput } from '@/lib/api-validation';
import { parseDato } from '@/lib/entries/dato';
import { listUserTags } from '@/lib/entries/repo';
import { normalizeTags } from '@/lib/entries/tags';
import { logger } from '@/lib/logger';

function devLog(...args: Parameters<typeof console.log>) {
  if (process.env.NODE_ENV !== 'production') {
    logger.info(...args);
  }
}

function jsonWithHeaders(body: unknown, init: ResponseInit = {}) {
  const response = NextResponse.json(body, init);

  if (init.headers) {
    const headers = new Headers(init.headers);
    headers.forEach((value, key) => {
      response.headers.set(key, value);
    });
  }

  return response;
}

/** True when a validation issue is about tags or the dato. */
function isEntryFieldIssue(path: readonly PropertyKey[]): boolean {
  return path.some((key) =>
    (ENTRY_FIELD_KEYS as readonly PropertyKey[]).includes(key),
  );
}

/**
 * POST /api/v1/entries
 * Creates one or more finance entries using API key authentication.
 *
 * Auth: X-API-Key header or Authorization: Bearer <key>
 *
 * Body (single):
 *   {
 *     "fecha": "2024-01-15T10:30:00Z",
 *     "tipo": "Salario",
 *     "accion": "Ingreso",
 *     "que": "Trabajo",
 *     "plataforma_pago": "Transferencia",
 *     "cantidad": 2500.50,
 *     "detalle1": null,
 *     "detalle2": null,
 *     "quien": "Yo",
 *     "tags": ["viaje"],          (optional)
 *     "dato_valor": 172,          (optional, with dato_unidad)
 *     "dato_unidad": "km"         (optional, with dato_valor)
 *   }
 *
 * Body (batch):
 *   {
 *     "entries": [ ... ]
 *   }
 */
export async function POST(request: NextRequest) {
  const requestId = Math.random().toString(36).substring(7);
  const timestamp = new Date().toISOString();

  // Log incoming request details (development only)
  devLog(`\n[${timestamp}] 🔵 API Request #${requestId}`);
  devLog(`  Method: ${request.method}`);
  devLog(`  Path: ${request.nextUrl.pathname}`);
  const headerKeys = Array.from(request.headers.keys());
  devLog(`  Headers metadata:`, {
    count: headerKeys.length,
    hasAuthorization: headerKeys.some((key) =>
      key.toLowerCase().includes('authorization'),
    ),
    hasApiKey: headerKeys.some((key) =>
      key.toLowerCase().includes('x-api-key'),
    ),
  });

  const { auth, rateLimitHeaders, rateLimitResponse } =
    await authenticateAndRateLimitApiRequest(request);

  devLog(`[${timestamp}] 🔑 Auth Result #${requestId}:`, {
    authenticated: !!auth,
    userId: auth?.userId ?? 'none',
    rateLimitHeaders: rateLimitHeaders ?? {},
  });

  if (!auth) {
    if (sentKeys(request).some(isAgentKey)) {
      return NextResponse.json(
        {
          error: 'Forbidden',
          message:
            'This key is for agents and opens only /api/v1/agent. Use a key made without "Para un agente".',
        },
        { status: 403 },
      );
    }
    return NextResponse.json(
      {
        error: 'Unauthorized',
        message:
          'Invalid or missing API key. Provide it via X-API-Key header or Authorization: Bearer <key>.',
      },
      { status: 401 },
    );
  }

  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  // 2. Parse body
  let body: unknown;
  try {
    body = await request.json();
    const isObjectBody = typeof body === 'object' && body !== null;
    const entriesCount =
      isObjectBody && Array.isArray((body as { entries?: unknown }).entries)
        ? (body as { entries: unknown[] }).entries.length
        : undefined;
    devLog(`[${timestamp}] 📦 Body metadata #${requestId}:`, {
      type: Array.isArray(body) ? 'array' : typeof body,
      isBatch: typeof body === 'object' && body !== null && 'entries' in body,
      entriesCount,
    });
  } catch {
    return jsonWithHeaders(
      { error: 'Bad Request', message: 'Invalid JSON body.' },
      { status: 400, headers: rateLimitHeaders },
    );
  }

  // 3. Detect batch vs single and handle malformed input
  const isBatch =
    typeof body === 'object' && body !== null && 'entries' in body;

  let entriesToCreate: CreateEntryInput[];

  try {
    if (isBatch) {
      // Handle case where entries might be a string (e.g., from iPhone shortcuts with markdown)
      const rawEntries = (body as Record<string, unknown>).entries;
      let entriesData: unknown = rawEntries;

      if (typeof rawEntries === 'string') {
        devLog(
          `[${timestamp}] 🔧 Detected string entries, attempting to parse #${requestId}`,
        );
        // Try to extract JSON from markdown code blocks
        const markdownMatch = rawEntries.match(
          /```(?:json)?\s*\n?([\s\S]*?)```$/,
        );
        if (markdownMatch) {
          entriesData = markdownMatch[1].trim();
          devLog(
            `[${timestamp}] 📝 Extracted from markdown #${requestId}:`,
            (entriesData as string).substring(0, 100),
          );
        }
        try {
          entriesData = JSON.parse(entriesData as string);
        } catch (parseError) {
          console.error(
            `[${timestamp}] ❌ Failed to parse entries string #${requestId}:`,
            parseError,
          );
          return jsonWithHeaders(
            {
              error: 'Bad Request',
              message:
                'entries field contains invalid JSON string. Send proper JSON array.',
            },
            { status: 400, headers: rateLimitHeaders },
          );
        }
      }

      if (!Array.isArray(entriesData)) {
        return jsonWithHeaders(
          {
            error: 'Validation Error',
            message: 'entries must be an array of entry objects.',
          },
          { status: 422, headers: rateLimitHeaders },
        );
      }

      const parsed = BatchCreateEntrySchema.parse({ entries: entriesData });
      entriesToCreate = parsed.entries;
      devLog(`[${timestamp}] ✅ Batch validated #${requestId}:`, {
        count: entriesToCreate.length,
        entries: entriesToCreate.map((e) => ({
          tipo: e.tipo,
          accion: e.accion,
          que: e.que,
          cantidad: e.cantidad,
        })),
      });
    } else {
      const parsed = CreateEntrySchema.parse(body);
      entriesToCreate = [parsed];
      devLog(`[${timestamp}] ✅ Single validated #${requestId}:`, {
        tipo: parsed.tipo,
        accion: parsed.accion,
        que: parsed.que,
        cantidad: parsed.cantidad,
      });
    }
  } catch (err) {
    if (err instanceof ZodError) {
      // A bad tag or dato is a 400 with the first such message, so a client
      // sending the new fields learns what to fix. Other fields keep 422.
      const entryFieldIssue = err.issues.find((issue) =>
        isEntryFieldIssue(issue.path),
      );
      if (entryFieldIssue) {
        return jsonWithHeaders(
          {
            error: 'Bad Request',
            message: entryFieldIssue.message,
            issues: err.issues.map((issue) => ({
              path: issue.path.join('.'),
              message: issue.message,
            })),
          },
          { status: 400, headers: rateLimitHeaders },
        );
      }
      const issues = err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return jsonWithHeaders(
        {
          error: 'Validation Error',
          message: 'Request body failed validation.',
          issues,
        },
        { status: 422, headers: rateLimitHeaders },
      );
    }
    return jsonWithHeaders(
      { error: 'Validation Error', message: 'Invalid request body.' },
      { status: 422, headers: rateLimitHeaders },
    );
  }

  // 4. Insert into database
  const client = createClient();
  await client.connect();

  devLog(`[${timestamp}] 💾 DB Connection #${requestId}: connected`);

  try {
    await client.query('BEGIN');
    devLog(`[${timestamp}] 🔃 Transaction #${requestId}: BEGIN`);

    const createdEntries: {
      id: string;
      fecha: string;
      tipo: string;
      accion: string;
      que: string;
      plataforma_pago: string;
      cantidad: number;
      detalle1: string | null;
      detalle2: string | null;
      quien: string;
      tags: string[];
      dato_valor: string | null;
      dato_unidad: string | null;
    }[] = [];

    // One lookup per request, and only when some entry has a tag, so the
    // stored spelling matches the tags the user already has.
    const existingTags = entriesToCreate.some((entry) => entry.tags.length > 0)
      ? await listUserTags(auth.userId, client)
      : [];

    for (const [index, entry] of entriesToCreate.entries()) {
      const id = crypto.randomUUID();
      devLog(`[${timestamp}] 📝 Insert #${requestId} [${index}]:`, {
        id,
        tipo: entry.tipo,
        accion: entry.accion,
        que: entry.que,
        cantidad: entry.cantidad,
        user_id: auth.userId,
      });

      // The pg driver sends a JS array as a Postgres array; the template's
      // types only list scalars.
      const tags = normalizeTags(entry.tags, existingTags) as unknown as string;
      const dato = parseDato(entry.dato_valor, entry.dato_unidad);

      const result = await client.sql`
        INSERT INTO finance_entries (
          id, fecha, tipo, accion, que, plataforma_pago, cantidad, detalle1, detalle2, quien, user_id,
          tags, dato_valor, dato_unidad
        ) VALUES (
          ${id},
          ${entry.fecha}::timestamptz,
          ${entry.tipo},
          ${entry.accion},
          ${entry.que},
          ${entry.plataforma_pago},
          ${entry.cantidad},
          ${entry.detalle1 ?? null},
          ${entry.detalle2 ?? null},
          ${entry.quien},
          ${auth.userId},
          ${tags}::text[],
          ${dato?.dato_valor ?? null},
          ${dato?.dato_unidad ?? null}
        )
        RETURNING id, fecha, tipo, accion, que, plataforma_pago, cantidad, detalle1, detalle2, quien,
          tags, dato_valor, dato_unidad
      `;
      createdEntries.push(result.rows[0] as (typeof createdEntries)[0]);
    }

    await client.query('COMMIT');
    devLog(
      `[${timestamp}] ✅ Transaction #${requestId}: COMMIT - ${createdEntries.length} entries created`,
    );

    devLog(`[${timestamp}] 🎉 Response #${requestId}: 201 Created`, {
      success: true,
      count: createdEntries.length,
    });

    return jsonWithHeaders(
      {
        success: true,
        data: isBatch ? createdEntries : createdEntries[0],
      },
      { status: 201, headers: rateLimitHeaders },
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error(`[${timestamp}] ❌ Error #${requestId}:`, {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    console.error('Public API create entry error:', error);
    return jsonWithHeaders(
      { error: 'Internal Server Error', message: 'Failed to create entry.' },
      { status: 500, headers: rateLimitHeaders },
    );
  } finally {
    await client.end();
    devLog(`[${timestamp}] 🔚 Request #${requestId}: completed\n`);
  }
}
