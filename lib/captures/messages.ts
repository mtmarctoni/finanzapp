import type { UnreadableReason } from '@/lib/captures/decide';
import type { ReasonContext, ReviewReason } from '@/lib/captures/origen';
import { addDays } from '@/lib/receipts/madrid-date';
import { OWNER_TIME_ZONE } from '@/lib/utils';

/**
 * The one line the Apple Shortcut shows as a notification. The Shortcut has
 * no logic beyond "show `message`", so every outcome, including every error,
 * gets a sentence the owner can act on without opening the app.
 *
 * Kept short: an iOS notification shows about two lines before truncating.
 */

const EUROS = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
});

const MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

/** Plain spaces: some notification renderers show NBSP oddly. */
function euros(amount: number): string {
  return EUROS.format(amount).replace(/\s/g, ' ');
}

function dayLabel(dia: string, today: string): string {
  if (dia === today) return 'hoy';
  if (dia === addDays(today, -1)) return 'ayer';
  const [, m, d] = dia.split('-').map(Number);
  return `el ${d} ${MONTHS[m - 1]}`;
}

interface Summary {
  accion: string;
  que: string;
  cantidad: number;
  tipo?: string;
  dia: string;
  /** Shown instead of the euro amount, e.g. "4,20 GBP" when not converted. */
  importe?: string;
  /** The full amount when only the owner's half of a shared payment was kept. */
  mitadDe?: number;
}

/** The note on a shared-account entry: "mitad de 40,00 €". */
export function halfNote(total: number): string {
  return `mitad de ${euros(total)}`;
}

/** Whether a `detalle2` carries the note `halfNote` writes. */
export function hasHalfNote(note: string | null | undefined): boolean {
  return (note ?? '').split(' · ').some((part) => part.startsWith('mitad de '));
}

function describe(entry: Summary, today: string): string {
  const amount =
    entry.importe ??
    (entry.mitadDe === undefined
      ? euros(entry.cantidad)
      : `${euros(entry.cantidad)} (${halfNote(entry.mitadDe)})`);
  const what =
    entry.accion === 'Ingreso'
      ? `ingreso de ${amount} de ${entry.que}`
      : `${amount} en ${entry.que}`;
  const when = dayLabel(entry.dia, today);
  return when === 'hoy' ? what : `${what}, ${when}`;
}

const REVIEW_TEXT: Record<
  ReviewReason,
  string | ((ctx: ReasonContext) => string)
> = {
  confianza: 'la lectura no es segura',
  duplicado: 'puede estar repetido',
  moneda: ({ sinEuros }) =>
    sinEuros ? 'falta el importe en euros' : 'comprueba el importe en euros',
  sin_moneda: 'no se ve la moneda',
  fecha: 'revisa la fecha',
  lista: 'venía de una lista',
  documento: 'no sé qué tipo de captura es',
  direccion: 'no sé si es gasto o ingreso',
  importe_alto: 'importe alto',
  compartido: ({ mitad }) =>
    mitad
      ? 'cuenta compartida, guardada la mitad'
      : 'puede ser de la cuenta compartida, guardado entero',
};

export function savedMessage(entry: Summary & { tipo: string }, today: string) {
  return `Guardado: ${describe(entry, today)} (${entry.tipo}).`;
}

export function reviewMessage(
  entry: Summary,
  reasons: readonly ReviewReason[],
  today: string,
) {
  const ctx: ReasonContext = {
    sinEuros: entry.cantidad === 0,
    mitad: entry.mitadDe !== undefined,
  };
  const why = reasons
    .map((r) => {
      const text = REVIEW_TEXT[r];
      return typeof text === 'string' ? text : text(ctx);
    })
    .join(', ');
  return `Guardado para revisar (${why}): ${describe(entry, today)}. Revísalo en Registros > Capturas.`;
}

export function duplicateMessage(entry: Summary, today: string) {
  return `Esta captura ya estaba guardada: ${describe(entry, today)}. No se ha añadido nada.`;
}

const UNREADABLE_TEXT: Record<UnreadableReason, string> = {
  no_es_pago:
    'No he encontrado ningún pago en la imagen. No se ha guardado nada; añádelo a mano en FinanzApp.',
  varios_movimientos:
    'La captura muestra varios movimientos y no sé cuál es. Abre el movimiento en tu banco y compártelo de nuevo, o añádelo a mano.',
  sin_importe:
    'No he podido leer el importe. No se ha guardado nada; añádelo a mano en FinanzApp.',
  importe_imposible:
    'El importe leído no parece el de un pago. No se ha guardado nada; añádelo a mano en FinanzApp.',
  sin_comercio:
    'No he podido leer el comercio. No se ha guardado nada; añádelo a mano en FinanzApp.',
};

export function unreadableMessage(reason: UnreadableReason) {
  return UNREADABLE_TEXT[reason];
}

export const UNAVAILABLE_MESSAGE =
  'No he podido leer la captura: ningún modelo ha respondido. No se ha guardado nada; inténtalo en unos minutos o añádelo a mano.';

const MADRID_TIME = new Intl.DateTimeFormat('es-ES', {
  timeZone: OWNER_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * `retryAt` is when Groq has room for one more image, `null` when it did not
 * say. That is about half an hour away at most, so the time needs no day,
 * not even just before midnight.
 */
export function dailyLimitMessage(retryAt: Date | null) {
  // Rounded up: with room from 17:20:18 on, 17:20 is still too early.
  const when = retryAt
    ? `a partir de las ${MADRID_TIME.format(Math.ceil(retryAt.getTime() / 60_000) * 60_000)}`
    : 'más tarde';
  return `Límite diario de capturas alcanzado. Inténtalo ${when} o añádelo a mano. No se ha guardado nada.`;
}

export const UNAUTHORIZED_MESSAGE =
  'Clave API no válida o ausente. Revisa la cabecera X-API-Key del atajo (FinanzApp > Perfil > Claves API).';

export const ERROR_MESSAGE =
  'Error inesperado al guardar la captura. No se ha guardado nada; inténtalo de nuevo.';

export function rateLimitedMessage(retryAfter: number) {
  return `Demasiadas capturas seguidas. Espera ${retryAfter} s y vuelve a compartirla. No se ha guardado nada.`;
}

export function invalidImageMessage(statusCode: number) {
  if (statusCode === 413) {
    return 'La imagen pesa más de 4 MB. En el atajo, convierte la imagen a JPEG antes de enviarla. No se ha guardado nada.';
  }
  if (statusCode === 415) {
    return 'Lo recibido no es una imagen válida (JPEG, PNG, WebP o HEIC). No se ha guardado nada.';
  }
  return 'No ha llegado ninguna imagen. Revisa que el atajo envíe el archivo en el campo image. No se ha guardado nada.';
}
