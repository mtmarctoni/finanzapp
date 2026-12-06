import { generateObject } from 'ai';
import { z } from 'zod';

import { raceFreeProviders } from '@/lib/ai/fallback';
import { buildReceiptParseSystemPrompt } from '@/lib/ai/prompts';
import { toDataUrl, type GuardedImage } from '@/lib/receipts/image';
import {
  addDays,
  isCalendarDate,
  madridToday,
  parseClockTime,
} from '@/lib/receipts/madrid-date';

/**
 * Reading a payment image, shared by the in-app receipt route and the
 * screenshot capture endpoint.
 *
 * One function, one prompt, one schema for both, so a paper receipt and a
 * bank-app screen are understood the same way whichever door they came in
 * through. The model returns facts; what to do with them (prefill a form, or
 * save an entry) is each caller's decision.
 *
 * Only free vision models are raced. There is no paid fallback here, on
 * purpose: a failed read costs the owner a manual entry, never money.
 */

/**
 * The model's answer. Every field is required so a model that skips one fails
 * the race instead of producing a half-read entry, and every field has an
 * explicit "empty" value so a missing fact is still a successful read.
 *
 * `documento` and `direccion` are free strings rather than enums: free models
 * paraphrase ("Movimiento", "expense"), and a strict enum would discard an
 * otherwise good read. `normalizeFacts` maps them.
 *
 * `cantidad` is `nonnegative` rather than `positive` so that an unreadable
 * amount comes back as a successful read of a zero, which callers turn into a
 * precise answer instead of a blanket model failure.
 */
const paymentFactsSchema = z.object({
  documento: z.string().describe("'recibo', 'movimiento', 'lista' u 'otro'"),
  movimiento_destacado: z
    .boolean()
    .describe('Solo para una lista: true si un movimiento está resaltado'),
  comercio: z
    .string()
    .describe('Comercio o contraparte tal como aparece; nunca el banco'),
  cantidad: z
    .number()
    .nonnegative()
    .describe('Importe en la moneda mostrada, siempre positivo (12.5)'),
  moneda: z.string().describe('Código ISO de la moneda de cantidad, o ""'),
  cantidad_eur: z
    .number()
    .nonnegative()
    .describe('Importe en euros si aparece en la imagen; 0 si no'),
  fecha: z.string().describe('Fecha del movimiento YYYY-MM-DD, o ""'),
  hora: z.string().describe('Hora HH:MM si aparece, o ""'),
  direccion: z.string().describe("'gasto' o 'ingreso'"),
  banco: z.string().describe('Banco, app o tarjeta de la captura, o ""'),
  plataforma_pago: z
    .string()
    .describe('Método de pago mostrado; cadena vacía si no aparece'),
  tipo: z
    .string()
    .describe(
      'Categoría propuesta, de la lista del prompt. El servidor la normaliza y la memoria del usuario tiene prioridad.',
    ),
  detalle1: z
    .string()
    .describe('Descripción corta de lo comprado; cadena vacía si no se lee'),
  confianza: z
    .number()
    .min(0)
    .max(1)
    .describe('Confianza entre 0 y 1 en comercio, importe y fecha'),
});

export type PaymentFacts = z.infer<typeof paymentFactsSchema>;

type DocumentKind = 'recibo' | 'movimiento' | 'lista' | 'otro';

/** The facts after the server has cleaned them up. */
export interface NormalizedFacts {
  documento: DocumentKind;
  destacado: boolean;
  comercio: string;
  /** Amount in `moneda`; 0 when unreadable. */
  cantidad: number;
  /** ISO code, upper case; `EUR` when the model saw no currency at all. */
  moneda: string;
  /** Euros actually charged; `null` when the screen does not show them. */
  cantidadEur: number | null;
  /** `YYYY-MM-DD`, or `null` when missing or not a real date. */
  fecha: string | null;
  /** `HH:MM`, or `null`. */
  hora: string | null;
  direccion: 'gasto' | 'ingreso';
  banco: string;
  plataforma_pago: string;
  tipo: string;
  detalle1: string;
  confianza: number;
}

const strip = (value: string) =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

function documentKind(raw: string): DocumentKind {
  const value = strip(raw);
  if (value.includes('lista') || value.includes('list')) return 'lista';
  if (/recibo|ticket|receipt|factura/.test(value)) return 'recibo';
  if (/^(otro|other|none|ninguno)$/.test(value)) return 'otro';
  // Anything else ("movimiento", "transacción", "pago", a paraphrase) is
  // read as a single movement: an unknown label must not throw away a read
  // that has a merchant and an amount.
  return 'movimiento';
}

function direction(raw: string): 'gasto' | 'ingreso' {
  const value = strip(raw);
  return /ingreso|income|reembolso|devoluc|refund|recib|entrada|abono|credit/.test(
    value,
  )
    ? 'ingreso'
    : 'gasto';
}

function currency(raw: string): string {
  const value = raw.trim().toUpperCase();
  if (value === '' || value === '€' || value === 'EURO' || value === 'EUROS') {
    return 'EUR';
  }
  if (value === '$') return 'USD';
  if (value === '£') return 'GBP';
  return /^[A-Z]{3}$/.test(value) ? value : 'EUR';
}

const finiteAmount = (value: number) =>
  Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : 0;

export function normalizeFacts(facts: PaymentFacts): NormalizedFacts {
  const moneda = currency(facts.moneda);
  const cantidad = finiteAmount(facts.cantidad);
  const eur = finiteAmount(facts.cantidad_eur);
  const fecha = facts.fecha.trim();
  return {
    documento: documentKind(facts.documento),
    destacado: facts.movimiento_destacado,
    comercio: facts.comercio.trim(),
    cantidad,
    moneda,
    // In euros the shown amount *is* the charge, whatever the model put in
    // `cantidad_eur`. In another currency only an amount read off the screen
    // counts.
    cantidadEur: moneda === 'EUR' ? cantidad || null : eur || null,
    fecha: isCalendarDate(fecha) ? fecha : null,
    hora: parseClockTime(facts.hora),
    direccion: direction(facts.direccion),
    banco: facts.banco.trim(),
    plataforma_pago: facts.plataforma_pago.trim(),
    tipo: facts.tipo.trim(),
    detalle1: facts.detalle1.trim(),
    confianza: Number.isFinite(facts.confianza)
      ? Math.min(1, Math.max(0, facts.confianza))
      : 0,
  };
}

export type ReadPaymentResult =
  | {
      success: true;
      facts: NormalizedFacts;
      raw: PaymentFacts;
      provider: string;
      model: string;
    }
  | { success: false; attempts: string[] };

/**
 * Race the free vision models over one image and return the first good read
 * in preference order. `now` is injectable so tests can pin "today".
 */
export async function readPaymentImage(
  image: GuardedImage,
  options: { endpoint: string; now?: Date },
): Promise<ReadPaymentResult> {
  const today = madridToday(options.now);
  const system = buildReceiptParseSystemPrompt(today, addDays(today, -1));

  const race = await raceFreeProviders(
    async (model) => {
      const result = await generateObject({
        model,
        schema: paymentFactsSchema,
        system,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Extrae los datos de este pago.',
              },
              {
                type: 'image',
                image: toDataUrl(image),
                mediaType: image.mediaType,
              },
            ],
          },
        ],
        maxRetries: 1,
      });
      return {
        result: result.object,
        usage: {
          inputTokens: result.usage.inputTokens ?? 0,
          outputTokens: result.usage.outputTokens ?? 0,
        },
      };
    },
    { endpoint: options.endpoint, visionOnly: true },
  );

  if (!race.success) {
    return { success: false, attempts: race.attempts };
  }
  return {
    success: true,
    facts: normalizeFacts(race.result),
    raw: race.result,
    provider: race.provider,
    model: race.model,
  };
}
