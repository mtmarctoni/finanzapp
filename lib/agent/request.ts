import { saveRequestSchema } from '@/lib/agent/schema';
import { MAX_DATO_UNIDAD_LENGTH } from '@/lib/entries/dato';
import { MAX_EUROS } from '@/lib/entries/limits';
import { MAX_TAG_LENGTH, MAX_TAGS } from '@/lib/entries/tags';
import {
  madridClock,
  madridToday,
  parseClockTime,
} from '@/lib/receipts/madrid-date';

/**
 * Checks the form of a request from an agent. Nothing here asks the database.
 * A mistake is answered with one sentence that says how to correct it.
 */

/**
 * One purchase as it was sent. `''`, `null` and `[]` mean "not sent". Without
 * `frase`: with other words it is still the same request.
 */
export interface SaveRequest {
  importe: number | null;
  comercio: string;
  categoria: string;
  pago: string;
  dia: string | null;
  hora: string | null;
  accion: 'Gasto' | 'Ingreso';
  nota: string;
  etiquetas: string[];
  dato: { valor: number; unidad: string } | null;
  quien: string;
  dudoso: boolean;
}

export interface Refusal {
  field?: string;
  message: string;
  allowed?: string[];
}

export type Checked<T> =
  | { ok: true; value: T }
  | { ok: false; refusal: Refusal };

/** A mistake the agent can fix. `hint` says how, after "nothing was saved". */
export function refuse(
  problem: string,
  rest: { field?: string; hint?: string; allowed?: string[] } = {},
): { ok: false; refusal: Refusal } {
  const { field, hint, allowed } = rest;
  const message = `${problem} No se ha guardado nada.${hint ? ` ${hint}` : ''}`;
  return { ok: false, refusal: { field, message, allowed } };
}

const FIELDS = saveRequestSchema.keyof().options;

type Field = (typeof FIELDS)[number];

const textProblem = (field: Field) =>
  `«${field}» debe ser un texto de 255 letras como mucho.`;

const PROBLEMS: Record<Field, string> = {
  importe: `«importe» debe ser un número mayor que 0 y como mucho ${MAX_EUROS}, con dos decimales como máximo.`,
  comercio:
    '«comercio» debe ser un nombre, no solo un número, de 255 letras como mucho.',
  categoria: '«categoria» debe ser «Categoría > Qué».',
  pago: textProblem('pago'),
  dia: '«dia» debe ser una fecha como 2026-12-25.',
  hora: '«hora» debe ser como 18:30.',
  accion: '«accion» debe ser Gasto o Ingreso.',
  nota: textProblem('nota'),
  etiquetas: `«etiquetas» debe ser una lista de ${MAX_TAGS} textos como mucho, de hasta ${MAX_TAG_LENGTH} letras.`,
  dato: `«dato» debe tener «valor», un número, y «unidad», un texto de hasta ${MAX_DATO_UNIDAD_LENGTH} letras.`,
  quien: textProblem('quien'),
  dudoso: '«dudoso» debe ser true o false.',
  frase: '«frase» debe ser un texto.',
};

/** Fields that only an answer has. An agent may send back what it read. */
const ANSWER_ONLY = new Set(['id', 'por_revisar', 'motivos', 'mi_parte']);

/** How far the clock of an agent may run ahead. */
const MINUTES_AHEAD = 10;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Texts trimmed and single-spaced, without what is `null` or blank. */
function clean(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(/\s+/g, ' ').trim() || undefined;
  }
  if (Array.isArray(value)) {
    return value.map(clean).filter((item) => item !== undefined);
  }
  if (isObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .map(([key, item]) => [key, clean(item)])
        .filter(([, item]) => item !== undefined),
    );
  }
  return value ?? undefined;
}

/** The fields that were really sent. */
function sentFields(body: Record<string, unknown>): Record<string, unknown> {
  const fields = clean(
    Object.fromEntries(
      Object.entries(body).filter(([key]) => !ANSWER_ONLY.has(key)),
    ),
  ) as Record<string, unknown>;
  // Its value and its unit were both blank.
  if (isObject(fields.dato) && Object.keys(fields.dato).length === 0) {
    delete fields.dato;
  }
  return fields;
}

export function parseSaveRequest(
  body: unknown,
  now: Date,
): Checked<SaveRequest> {
  if (Array.isArray(body) || (isObject(body) && Array.isArray(body.entries))) {
    return refuse('Envía una petición por cada compra, no una lista.');
  }

  const parsed = saveRequestSchema.safeParse(
    isObject(body) ? sentFields(body) : {},
  );
  if (!parsed.success) {
    const { issues } = parsed.error;
    // Zod puts an unknown field last. It is often the wrong name of a field
    // that then looks as if it was not sent, so it is answered first.
    const unknown = issues.find(
      (issue) => issue.code === 'unrecognized_keys' && issue.path.length === 0,
    );
    if (unknown?.code === 'unrecognized_keys') {
      const [field] = unknown.keys;
      return refuse(`No conozco el campo «${field}».`, {
        field,
        hint: `Usa estos: ${FIELDS.join(', ')}.`,
      });
    }
    const field = issues[0].path[0] as Field;
    return refuse(PROBLEMS[field], {
      field,
      hint: field === 'importe' ? 'Si no lo sabes, no lo envíes.' : undefined,
      allowed:
        field === 'accion'
          ? [...saveRequestSchema.shape.accion.unwrap().options]
          : undefined,
    });
  }

  const sent = parsed.data;
  if (
    sent.importe === undefined &&
    sent.comercio === undefined &&
    sent.categoria === undefined
  ) {
    return refuse(
      'Falta la compra: envía al menos «importe», «comercio» o «categoria».',
      { field: 'importe' },
    );
  }

  const value: SaveRequest = {
    importe: sent.importe ?? null,
    comercio: sent.comercio ?? '',
    categoria: sent.categoria ?? '',
    pago: sent.pago ?? '',
    dia: sent.dia ?? null,
    hora: sent.hora === undefined ? null : parseClockTime(sent.hora),
    accion: sent.accion ?? 'Gasto',
    nota: sent.nota ?? '',
    etiquetas: sent.etiquetas ?? [],
    dato: sent.dato ?? null,
    quien: sent.quien ?? '',
    dudoso: sent.dudoso ?? false,
  };
  return notYetCome(value, now) ?? { ok: true, value };
}

/** Refuses a day or a time later than now. */
function notYetCome(
  request: SaveRequest,
  now: Date,
): ReturnType<typeof refuse> | null {
  const today = madridToday(now);
  const { dia, hora } = momentOf(request, now);
  if (dia > today) {
    return refuse(`El ${dia} aún no ha llegado.`, {
      field: 'dia',
      hint: `En Madrid hoy es ${today}.`,
    });
  }
  // Clock against clock, not instant against instant: in October one hour
  // comes twice, and its instant can be an hour later than now.
  const clock = madridClock(now);
  const latest = clock.hora * 60 + clock.minuto + MINUTES_AHEAD;
  if (dia === today && hora !== null && minutesOf(hora) > latest) {
    return refuse(`Las ${hora} de hoy aún no han llegado.`, {
      field: 'hora',
      hint:
        request.dia === null ? 'Si fue ayer, envía también «dia».' : undefined,
    });
  }
  return null;
}

function minutesOf(hora: string): number {
  const [hours, minutes] = hora.split(':').map(Number);
  return hours * 60 + minutes;
}

/**
 * The day and time to store: today when no day was sent, now when that day is
 * today and no time was sent.
 */
export function momentOf(
  request: SaveRequest,
  now: Date,
): { dia: string; hora: string | null } {
  const today = madridToday(now);
  const dia = request.dia ?? today;
  if (request.hora !== null || dia !== today) {
    return { dia, hora: request.hora };
  }
  const { hora, minuto } = madridClock(now);
  return {
    dia,
    hora: parseClockTime(`${hora}:${String(minuto).padStart(2, '0')}`),
  };
}
