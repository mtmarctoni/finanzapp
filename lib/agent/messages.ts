import type { AgentEntry } from '@/lib/agent/schema';
import { describeEntry, reasonWords } from '@/lib/captures/messages';
import type { ReviewReason } from '@/lib/captures/origen';
import type { Pair } from '@/lib/filing/pairs';

/** The sentences an agent can say to the person. */

/** An answer, with Qué: an entry without a shop is called by it. */
export interface NamedEntry {
  entry: AgentEntry;
  que: Pair['que'];
}

/** "3,00 € en Mercadona, ayer (Comida > Supermercado, Revolut)" */
function describe({ entry, que }: NamedEntry, today: string): string {
  const { importe, mi_parte } = entry;
  const what = describeEntry(
    {
      accion: entry.accion,
      que,
      detalle2: entry.comercio,
      cantidad: mi_parte ?? importe ?? 0,
      dia: entry.dia,
      mitadDe: mi_parte === undefined ? undefined : (importe ?? undefined),
      sinImporte: importe === null,
    },
    today,
  );
  return `${what} (${entry.categoria}, ${entry.pago})`;
}

function newTagsText(tags: readonly string[]): string {
  if (tags.length === 0) return '';
  const label = tags.length === 1 ? 'Etiqueta nueva' : 'Etiquetas nuevas';
  return ` ${label}: ${tags.join(', ')}.`;
}

/** Saved. With `reasons` it waits for the owner. */
export function savedMessage(
  named: NamedEntry,
  reasons: readonly ReviewReason[],
  newTags: readonly string[],
  today: string,
): string {
  const what = describe(named, today);
  const words = reasonWords(reasons, {
    sinEuros: named.entry.importe === null,
    // The reason `compartido` only comes with the half, as in `motivos`. An
    // entry without its amount has no `mi_parte` to tell it by.
    mitad: true,
  });
  const text =
    reasons.length === 0
      ? `Guardado: ${what}.`
      : `Guardado para revisar (${words}): ${what}. Revísalo en Registros > Capturas.`;
  return text + newTagsText(newTags);
}

export function repeatedMessage(named: NamedEntry, today: string): string {
  return `Este movimiento ya estaba guardado: ${describe(named, today)}. No se ha añadido nada.`;
}

export function dailyLimitMessage(saves: number): string {
  return `Límite diario alcanzado: un agente puede guardar ${saves} movimientos al día. No se ha guardado nada.`;
}
