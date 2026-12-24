import {
  formatOriginal,
  originalNote,
  otherEuroNote,
} from '@/lib/captures/notes';
import type { ReviewReason } from '@/lib/captures/origen';
import { keptDescription } from '@/lib/filing/nota';
import type { NormalizedFacts } from '@/lib/receipts/extract';
import { daysBetween, madridWallTimeToIso } from '@/lib/receipts/madrid-date';

/**
 * The saving rules for a screenshot capture, as a pure function of what the
 * model read and what day it is. Everything that needs the database (exact
 * and similar duplicates, how the owner files the shop, platform labels)
 * happens in `processCapture`; this file only decides what the read itself
 * allows.
 *
 * The rules, in the order they apply:
 *
 * 1. Not a payment, or a list of movements with none singled out, or no
 *    merchant, or no amount: save nothing (`unreadable`).
 * 2. Otherwise save. Every capture waits for the owner; it also gets a reason
 *    to check (see `lib/captures/origen.ts`) when the read is shaky in a way
 *    that could put a wrong number in the ledger:
 *    - the model's confidence is below `CONFIDENT`;
 *    - it is a list where one movement was highlighted (the model chose);
 *    - the amount is in another currency, whether or not a euro charge was
 *      read (`moneda`); no currency was read at all, never assumed to be
 *      euros (`sin_moneda`); or a euro read came with a second, different
 *      euro amount (`moneda`);
 *    - the date is missing, in the future, or older than `MAX_AGE_DAYS`;
 *    - the document label or the direction was not recognised, or the
 *      printed sign contradicts the direction;
 *    - the euro amount is above `LARGE_EUROS`.
 *    An amount above `MAX_EUROS` (or `MAX_FOREIGN` in another currency) is
 *    refused as unreadable instead.
 *    The caller adds the remaining reasons after it has asked the database:
 *    a new shop, a doubtful category, the shared account and a possible
 *    duplicate.
 */

/** Below this the entry gets a reason to check. */
const CONFIDENT = 0.7;

/**
 * A screenshot is taken right after paying. A date further back than this is
 * more likely a misread than a real old movement, so it is kept but flagged.
 */
const MAX_AGE_DAYS = 60;

/** Above this a screenshot payment is unusual enough to need a look. */
const LARGE_EUROS = 1000;

/**
 * Hard caps: an amount above these is a misread (a reference number, an
 * account balance), not a payment, and nothing is saved. The foreign cap is
 * in units of whatever currency was shown, so it allows yen and forints.
 */
const MAX_EUROS = 50_000;
const MAX_FOREIGN = 10_000_000;

/**
 * Room for the description in Nota (255 characters), so that every note the
 * app adds after it fits and is never cut.
 */
const MAX_DESCRIPTION = 150;

export type UnreadableReason =
  | 'no_es_pago'
  | 'varios_movimientos'
  | 'sin_importe'
  | 'importe_imposible'
  | 'sin_comercio';

interface CaptureDraft {
  /**
   * Instant to store: the Madrid wall time shown on screen, unless there is
   * none or it falls on the previous UTC day; then the date at UTC midnight.
   */
  fecha: string;
  /** The calendar day, `YYYY-MM-DD`, for duplicate checks and messages. */
  dia: string;
  accion: 'Gasto' | 'Ingreso';
  /** Euros; 0 when the image showed no euro amount (see `original`). */
  cantidad: number;
  /**
   * What Nota starts with; `''` for a bank screen. Already cut: whether only
   * the half is stored is decided from exactly this text, because the edit
   * form decides it again from the stored Nota.
   */
  descripcion: string;
  /** The app's own notes, to go after the description. */
  notas: string[];
  confianza: number;
  /** The amount in the shown currency when it was not euros, e.g. "4,20 GBP". */
  original: string | null;
}

export type CaptureDecision =
  | { kind: 'unreadable'; reason: UnreadableReason }
  | { kind: 'save'; draft: CaptureDraft; review: ReviewReason[] };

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
  if (
    !Number.isFinite(facts.cantidad) ||
    (facts.cantidadEur !== null && !Number.isFinite(facts.cantidadEur)) ||
    (facts.cantidadEur ?? 0) > MAX_EUROS ||
    (facts.divisa === 'eur'
      ? facts.cantidad > MAX_EUROS
      : facts.cantidad > MAX_FOREIGN)
  ) {
    return { kind: 'unreadable', reason: 'importe_imposible' };
  }
  if (!facts.comercio) {
    return { kind: 'unreadable', reason: 'sin_comercio' };
  }

  const review: ReviewReason[] = [];
  if (facts.confianza < CONFIDENT) review.push('confianza');
  if (facts.documento === 'lista') review.push('lista');
  if (facts.documentoDudoso) review.push('documento');
  if (facts.direccionDudosa) review.push('direccion');

  // Euros are the ledger's unit and nothing here converts currencies.
  // - In euros, the shown amount is stored. A second, different euro amount
  //   on the same read is the clearest sign a foreign amount was labelled
  //   EUR, so it is flagged and the other figure kept in the note.
  // - In another currency, the euro amount read off the screen is stored
  //   and the original kept in the note. It is always flagged: nothing
  //   proves the euro figure was on screen rather than worked out by the
  //   model, and confirming it is one tap.
  // - With no euro amount, or no recognisable currency, the entry is saved
  //   with 0 € and the shown amount only in the note: a placeholder in
  //   `cantidad` would be summed as euros until reviewed.
  let cantidad: number;
  const notas: string[] = [];
  let original: string | null = null;
  if (facts.divisa === 'eur') {
    cantidad = facts.cantidadEur ?? facts.cantidad;
    if (facts.otroImporteEur !== null) {
      review.push('moneda');
      notas.push(otherEuroNote(facts.otroImporteEur));
    }
  } else {
    const currency = facts.moneda || facts.monedaLeida;
    if (facts.cantidad > 0) {
      notas.push(originalNote(facts.cantidad, currency));
      original = formatOriginal(facts.cantidad, currency);
    }
    if (facts.divisa === 'foreign' && facts.cantidadEur !== null) {
      cantidad = facts.cantidadEur;
      review.push('moneda');
    } else {
      cantidad = 0;
      review.push(facts.divisa === 'foreign' ? 'moneda' : 'sin_moneda');
    }
  }

  if (cantidad > LARGE_EUROS) review.push('importe_alto');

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
  // It is also dropped when keeping it would put the stored instant on the
  // previous UTC day (Madrid's first hour, or two in summer): the app buckets
  // days by UTC date in analytics and the duplicate check, so such a capture
  // is stored date-only, at UTC midnight of its Madrid day, which every view
  // and the edit form read as that day.
  const timed =
    facts.hora !== null && dia === facts.fecha
      ? madridWallTimeToIso(dia, facts.hora)
      : null;
  const fecha =
    timed?.startsWith(dia) === true ? timed : `${dia}T00:00:00.000Z`;

  return {
    kind: 'save',
    review,
    draft: {
      fecha,
      dia,
      accion: facts.direccion === 'ingreso' ? 'Ingreso' : 'Gasto',
      cantidad,
      descripcion: keptDescription(
        facts.documento,
        facts.detalle1.slice(0, MAX_DESCRIPTION).trim(),
      ),
      notas,
      confianza: Math.round(facts.confianza * 100) / 100,
      original,
    },
  };
}
