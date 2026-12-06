import type { NormalizedFacts } from '@/lib/receipts/extract';
import { daysBetween, madridWallTimeToIso } from '@/lib/receipts/madrid-date';

/**
 * The saving rules for a screenshot capture, as a pure function of what the
 * model read and what day it is. Everything that needs the database (exact
 * and similar duplicates, merchant memory, platform labels) happens in
 * `processCapture`; this file only decides what the read itself allows.
 *
 * The rules, in the order they apply:
 *
 * 1. Not a payment, or a list of movements with none singled out, or no
 *    merchant, or no amount: save nothing (`unreadable`).
 * 2. Otherwise save. Mark it for review (`captura_revisar`) when the read
 *    is shaky in a way that could put a wrong number in the ledger:
 *    - the model's confidence is below `CONFIDENT`;
 *    - it is a list where one movement was highlighted (the model chose);
 *    - the amount is in another currency and no euro charge is on screen,
 *      or no currency was read at all (never assumed to be euros);
 *    - the date is missing, in the future, or older than `MAX_AGE_DAYS`;
 *    - the document label or the direction was not recognised, or the
 *      printed sign contradicts the direction.
 *    A possible duplicate is the remaining review reason, added by the
 *    caller after it has asked the database.
 */

export const ORIGEN_CAPTURA = 'captura';
export const ORIGEN_CAPTURA_REVISAR = 'captura_revisar';

/** Below this the entry is saved but marked for review. */
const CONFIDENT = 0.7;

/**
 * A screenshot is taken right after paying. A date further back than this is
 * more likely a misread than a real old movement, so it is kept but flagged.
 */
const MAX_AGE_DAYS = 60;

export type ReviewReason =
  | 'confianza'
  | 'duplicado'
  | 'moneda'
  | 'sin_moneda'
  | 'fecha'
  | 'lista'
  | 'documento'
  | 'direccion';

export type UnreadableReason =
  'no_es_pago' | 'varios_movimientos' | 'sin_importe' | 'sin_comercio';

interface CaptureDraft {
  /** Instant to store: Madrid wall time when the screen shows a time, else the date at UTC midnight. */
  fecha: string;
  /** The calendar day, `YYYY-MM-DD`, for duplicate checks and messages. */
  dia: string;
  accion: 'Gasto' | 'Ingreso';
  que: string;
  /** Euros, or the foreign amount as a placeholder when `moneda` is a review reason. */
  cantidad: number;
  detalle1: string;
  detalle2: string;
  confianza: number;
}

export type CaptureDecision =
  | { kind: 'unreadable'; reason: UnreadableReason }
  | { kind: 'save'; draft: CaptureDraft; review: ReviewReason[] };

function formatForeign(amount: number, currency: string): string {
  return `${amount.toFixed(2).replace('.', ',')} ${currency || '(moneda no indicada)'}`;
}

export function decideCapture(
  facts: NormalizedFacts,
  today: string,
): CaptureDecision {
  if (facts.documento === 'otro') {
    return { kind: 'unreadable', reason: 'no_es_pago' };
  }
  if (facts.documento === 'lista' && !facts.destacado) {
    return { kind: 'unreadable', reason: 'varios_movimientos' };
  }
  if (facts.cantidad <= 0 && facts.cantidadEur === null) {
    return { kind: 'unreadable', reason: 'sin_importe' };
  }
  if (!facts.comercio) {
    return { kind: 'unreadable', reason: 'sin_comercio' };
  }

  const review: ReviewReason[] = [];
  if (facts.confianza < CONFIDENT) review.push('confianza');
  if (facts.documento === 'lista') review.push('lista');
  if (facts.documentoDudoso) review.push('documento');
  if (facts.direccionDudosa) review.push('direccion');

  // Euros are the ledger's unit. A foreign charge with its euro amount on
  // screen is fine; without it, the shown amount is kept only as a visible
  // placeholder, never converted, and the owner fixes it in review.
  let cantidad: number;
  let detalle2 = '';
  if (facts.divisa === 'eur') {
    cantidad = facts.cantidadEur ?? facts.cantidad;
  } else if (facts.cantidadEur !== null) {
    cantidad = facts.cantidadEur;
    if (facts.cantidad > 0) {
      detalle2 = `Importe original: ${formatForeign(facts.cantidad, facts.moneda)}`;
    }
  } else {
    cantidad = facts.cantidad;
    detalle2 = `Sin convertir: ${formatForeign(facts.cantidad, facts.moneda || facts.monedaLeida)}`;
    review.push(facts.divisa === 'foreign' ? 'moneda' : 'sin_moneda');
  }

  let dia = facts.fecha;
  if (dia === null) {
    dia = today;
    review.push('fecha');
  } else {
    const age = daysBetween(dia, today);
    if (age < 0) {
      // A future date is always a misread; today is the best guess.
      dia = today;
      review.push('fecha');
    } else if (age > MAX_AGE_DAYS) {
      review.push('fecha');
    }
  }

  // A time only means something together with the date it was read with.
  const keepTime = facts.hora !== null && dia === facts.fecha;
  const fecha = keepTime
    ? madridWallTimeToIso(dia, facts.hora as string)
    : `${dia}T00:00:00.000Z`;

  return {
    kind: 'save',
    review,
    draft: {
      fecha,
      dia,
      accion: facts.direccion === 'ingreso' ? 'Ingreso' : 'Gasto',
      que: facts.comercio.slice(0, 255),
      cantidad,
      detalle1: facts.detalle1.slice(0, 255),
      detalle2,
      confianza: Math.round(facts.confianza * 100) / 100,
    },
  };
}
