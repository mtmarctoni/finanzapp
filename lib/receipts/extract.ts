import { generateObject } from 'ai';
import { z } from 'zod';

import { raceFreeProviders } from '@/lib/ai/fallback';
import type { DailyLimit } from '@/lib/ai/groq-daily-limit';
import { buildReceiptParseSystemPrompt } from '@/lib/ai/prompts';
import { toDataUrl, type GuardedImage } from '@/lib/receipts/image';
import {
  addDays,
  isCalendarDate,
  latestYearFor,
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
 * Only a free vision model is used. There is no paid fallback here, on
 * purpose: a failed read costs the owner a manual entry, never money.
 */

/**
 * The model's answer.
 *
 * Only `comercio` and `cantidad` are essential: without them there is nothing
 * to prefill or save, so a model that skips them fails the race. Every other
 * field falls back (`catch`) to its "not seen" value when missing or
 * malformed, and "not seen" is always the cautious reading: no currency, no
 * direction, an unknown document and zero confidence each send a capture to
 * review instead of saving it as the common case. `catch` rather than
 * `default` keeps the fields required in the JSON schema the model is shown.
 *
 * `documento`, `direccion` and `signo` are free strings rather than enums so
 * that one paraphrase does not discard the whole read; `normalizeFacts` maps
 * only the values it recognises and flags the rest.
 *
 * `cantidad` accepts any number: a model that copies "-12,50" as -12.5 has
 * still read the amount, and the minus sign is evidence of the direction.
 */
const paymentFactsSchema = z.object({
  comercio: z
    .string()
    .describe(
      'Comercio o contraparte tal como aparece; nunca el banco ni un texto de la app',
    ),
  cantidad: z
    .number()
    .describe('Importe en la moneda mostrada, siempre positivo (12.5)'),
  comercio_corto: z
    .string()
    .describe('Nombre corto del comercio, como lo escribiría una persona')
    .catch(''),
  documento: z
    .string()
    .describe("'recibo', 'movimiento', 'lista' u 'otro'")
    .catch(''),
  movimiento_destacado: z
    .boolean()
    .describe('Solo para una lista: true si un movimiento está resaltado')
    .catch(false),
  signo: z
    .string()
    .describe("Signo escrito junto al importe: '-', '+' o ''")
    .catch(''),
  moneda: z
    .string()
    .describe('Código ISO de la moneda mostrada, o "" si no se ve')
    .catch(''),
  cantidad_eur: z
    .number()
    .describe('Importe en euros si aparece en la imagen; 0 si no')
    .catch(0),
  fecha: z.string().describe('Fecha del movimiento YYYY-MM-DD, o ""').catch(''),
  anio_visible: z
    .boolean()
    .describe('true solo si el año de la fecha está escrito en la imagen')
    .catch(true),
  hora: z.string().describe('Hora HH:MM si aparece, o ""').catch(''),
  direccion: z.string().describe("'gasto', 'ingreso' o ''").catch(''),
  banco: z
    .string()
    .describe('Banco, app o tarjeta de la captura, o ""')
    .catch(''),
  plataforma_pago: z
    .string()
    .describe('Método de pago mostrado; cadena vacía si no aparece')
    .catch(''),
  clase: z
    .string()
    .describe('Una opción de la lista del prompt, copiada tal cual')
    .catch(''),
  detalle1: z
    .string()
    .describe('Descripción corta de lo comprado; cadena vacía si no se lee')
    .catch(''),
  confianza: z
    .number()
    .min(0)
    .max(1)
    .describe('Confianza entre 0 y 1 en comercio, importe y fecha')
    .catch(0),
});

export type PaymentFacts = z.infer<typeof paymentFactsSchema>;

/** Parse a model answer the way the race validates it. */
export function parsePaymentFacts(value: unknown) {
  return paymentFactsSchema.safeParse(value);
}

type DocumentKind = 'recibo' | 'movimiento' | 'lista' | 'otro';

/**
 * - `eur`: the image shows euros (€, EUR, "euro").
 * - `foreign`: it shows another currency the server recognises.
 * - `unknown`: no currency was read, or one the server does not recognise.
 *   Never treated as euros.
 */
export type CurrencyKind = 'eur' | 'foreign' | 'unknown';

/** The facts after the server has cleaned them up. */
export interface NormalizedFacts {
  /** `movimiento` when the model's label was not recognised (see `documentoDudoso`). */
  documento: DocumentKind;
  /** The model's `documento` was not one of the known labels. */
  documentoDudoso: boolean;
  destacado: boolean;
  /** The shop as printed. */
  comercio: string;
  /** The shop as a person would write it; `''` when the model gave none. */
  comercioCorto: string;
  /** Amount in the shown currency, positive; 0 when unreadable. */
  cantidad: number;
  divisa: CurrencyKind;
  /** ISO code: `EUR`, a recognised foreign code, or `''` when unknown. */
  moneda: string;
  /** What the model wrote for the currency, for the note when it is unknown. */
  monedaLeida: string;
  /** Euros actually charged, read off the image; `null` when not shown. */
  cantidadEur: number | null;
  /**
   * In a euro read, a second euro amount that disagrees with `cantidad` by
   * more than a cent; `null` otherwise. Two different euro figures usually
   * mean a foreign amount was labelled EUR.
   */
  otroImporteEur: number | null;
  /** `YYYY-MM-DD`, or `null` when missing or not a real date. */
  fecha: string | null;
  /** `HH:MM`, or `null`. */
  hora: string | null;
  /** Best evidence: the recognised label, else the printed sign, else `gasto`. */
  direccion: 'gasto' | 'ingreso';
  /** Label not recognised, or the printed sign contradicts it. */
  direccionDudosa: boolean;
  banco: string;
  plataforma_pago: string;
  /** The model's pick from the list it was given; see `lib/filing/pairs.ts`. */
  clase: string;
  detalle1: string;
  confianza: number;
}

const strip = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** Exact labels only. Anything else is a doubt, never a silent default. */
const DOCUMENT_LABELS: Record<string, DocumentKind> = {
  recibo: 'recibo',
  ticket: 'recibo',
  receipt: 'recibo',
  factura: 'recibo',
  movimiento: 'movimiento',
  transaccion: 'movimiento',
  transaction: 'movimiento',
  notificacion: 'movimiento',
  lista: 'lista',
  'lista de movimientos': 'lista',
  list: 'lista',
  otro: 'otro',
  other: 'otro',
  ninguno: 'otro',
  none: 'otro',
};

const DIRECTION_LABELS: Record<string, 'gasto' | 'ingreso'> = {
  gasto: 'gasto',
  expense: 'gasto',
  cargo: 'gasto',
  pago: 'gasto',
  compra: 'gasto',
  ingreso: 'ingreso',
  income: 'ingreso',
  reembolso: 'ingreso',
  devolucion: 'ingreso',
  refund: 'ingreso',
  abono: 'ingreso',
};

const SIGNS: Record<string, '-' | '+' | ''> = {
  '': '',
  '-': '-',
  '\u2212': '-', // minus sign
  '\u2013': '-', // en dash
  '+': '+',
};

function documentKind(raw: string): {
  documento: DocumentKind;
  dudoso: boolean;
} {
  const known = DOCUMENT_LABELS[strip(raw)] as DocumentKind | undefined;
  // An unknown label is read as a single movement *and flagged*: the merchant
  // and amount may be fine, but the owner decides.
  return known
    ? { documento: known, dudoso: false }
    : { documento: 'movimiento', dudoso: true };
}

/**
 * The model reports two things: the sign printed next to the amount, and its
 * own judgement from the wording. They are compared, never merged silently: an
 * unknown judgement, an unknown sign, or a sign that contradicts the judgement
 * all make the direction doubtful.
 */
function direction(
  rawDirection: string,
  rawSign: string,
  amount: number,
): { direccion: 'gasto' | 'ingreso'; dudosa: boolean } {
  const label = DIRECTION_LABELS[strip(rawDirection)] as
    | 'gasto'
    | 'ingreso'
    | undefined;
  const printed = SIGNS[rawSign.trim()] as '-' | '+' | '' | undefined;
  // A negative amount is a minus sign the model copied into the number.
  const fromAmount = amount < 0 ? '-' : '';

  const signs = new Set([printed ?? '?', fromAmount].filter(Boolean));
  if (signs.has('?') || signs.size > 1) {
    return { direccion: label ?? 'gasto', dudosa: true };
  }
  const sign = [...signs][0] as '-' | '+' | undefined;
  const fromSign =
    sign === '-' ? 'gasto' : sign === '+' ? 'ingreso' : undefined;

  if (label === undefined) {
    return { direccion: fromSign ?? 'gasto', dudosa: true };
  }
  return {
    direccion: label,
    dudosa: fromSign !== undefined && fromSign !== label,
  };
}

const EURO_MARKERS = new Set(['EUR', '€', 'EURO', 'EUROS']);

/** Unambiguous symbols only; `$` alone could be several dollars. */
const SYMBOLS: Record<string, string> = { '£': 'GBP', US$: 'USD' };

let isoCodes: Set<string> | null = null;
function isIsoCurrency(code: string): boolean {
  isoCodes ??= new Set(Intl.supportedValuesOf('currency'));
  return isoCodes.has(code);
}

function currency(raw: string): { divisa: CurrencyKind; moneda: string } {
  const value = raw.trim().toUpperCase();
  if (EURO_MARKERS.has(value)) return { divisa: 'eur', moneda: 'EUR' };
  const code = SYMBOLS[value] ?? value;
  if (/^[A-Z]{3}$/.test(code) && isIsoCurrency(code)) {
    return { divisa: 'foreign', moneda: code };
  }
  return { divisa: 'unknown', moneda: '' };
}

/** Absolute value in cents; 0 for anything that is not a finite number. */
const amountOf = (value: number) =>
  Number.isFinite(value) ? Math.round(Math.abs(value) * 100) / 100 : 0;

export function normalizeFacts(
  facts: PaymentFacts,
  today: string = madridToday(),
): NormalizedFacts {
  const { divisa, moneda } = currency(facts.moneda);
  const cantidad = amountOf(facts.cantidad);
  const eur = amountOf(facts.cantidad_eur);
  // Models told how to complete "29 nov" were still seen a year off, so the
  // year of a date printed without one comes from the calendar.
  const read = facts.fecha.trim();
  const fecha = facts.anio_visible ? read : latestYearFor(read, today);
  const kind = documentKind(facts.documento);
  const dir = direction(facts.direccion, facts.signo, facts.cantidad);

  // Euros only on explicit evidence. In euros the shown amount *is* the
  // charge. In a recognised foreign currency only a euro amount read off the
  // screen counts. With no currency at all, nothing is euros: a bare "12,50"
  // could be anything, and the model's own `cantidad_eur` for it is a guess.
  let cantidadEur: number | null = null;
  if (divisa === 'eur') cantidadEur = cantidad || null;
  else if (divisa === 'foreign') cantidadEur = eur || null;
  const otroImporteEur =
    divisa === 'eur' &&
    eur > 0 &&
    Math.abs(Math.round(eur * 100) - Math.round(cantidad * 100)) > 1
      ? eur
      : null;

  return {
    documento: kind.documento,
    documentoDudoso: kind.dudoso,
    destacado: facts.movimiento_destacado,
    comercio: facts.comercio.trim(),
    comercioCorto: facts.comercio_corto.trim(),
    cantidad,
    divisa,
    moneda,
    monedaLeida: facts.moneda.trim().slice(0, 12),
    cantidadEur,
    otroImporteEur,
    fecha: isCalendarDate(fecha) ? fecha : null,
    hora: parseClockTime(facts.hora),
    direccion: dir.direccion,
    direccionDudosa: dir.dudosa,
    banco: facts.banco.trim(),
    plataforma_pago: facts.plataforma_pago.trim(),
    clase: facts.clase.trim(),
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
  | { success: false; attempts: string[]; dailyLimit?: DailyLimit };

/**
 * Groq counts the longest answer a request may give against its free limit of
 * 1000 output tokens a minute, and refuses a request that names no maximum.
 * A read takes 120 to 190 tokens. At 330 three reads fit in a minute, more
 * than the two its input limit allows.
 */
const MAX_ANSWER_TOKENS = 330;

/**
 * Over its limit per minute, Groq says how long to wait, and the SDK waits that
 * long before each retry. Measured with several pictures at once, the first
 * waits are short (3 s, then 7 s) and still not enough; the third can be 31 s.
 * Three retries cover that inside the model's timeout.
 */
const MAX_RETRIES = 3;

/**
 * Read one image with the free vision model. `clases` is the owner's own list
 * for the model to pick from (`lib/filing/pairs.ts`); an empty one shows the
 * standard categories. `now` is injectable so tests can pin "today".
 */
export async function readPaymentImage(
  image: GuardedImage,
  options: { endpoint: string; clases: readonly string[]; now?: Date },
): Promise<ReadPaymentResult> {
  const today = madridToday(options.now);
  const system = buildReceiptParseSystemPrompt(
    today,
    addDays(today, -1),
    options.clases,
  );

  const race = await raceFreeProviders(
    async (model) => {
      // oxlint-disable-next-line typescript/no-deprecated -- generateText with Output.object needs testing against the free providers first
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
        // Copying facts wants the likeliest answer. Left unset, Groq varies
        // it: one screenshot gave another shop, or another day, when read
        // again.
        temperature: 0,
        maxOutputTokens: MAX_ANSWER_TOKENS,
        maxRetries: MAX_RETRIES,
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
    return {
      success: false,
      attempts: race.attempts,
      dailyLimit: race.dailyLimit,
    };
  }
  return {
    success: true,
    facts: normalizeFacts(race.result, today),
    raw: race.result,
    provider: race.provider,
    model: race.model,
  };
}
