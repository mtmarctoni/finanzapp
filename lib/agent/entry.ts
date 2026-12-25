import type { StoredEntry } from '@/lib/agent/repo';
import type { AgentEntry } from '@/lib/agent/schema';
import { parseOrigen, reviewLabel } from '@/lib/captures/origen';
import { usableComercio } from '@/lib/filing/comercio';
import { pairLine } from '@/lib/filing/pairs';
import { madridClock, madridToday } from '@/lib/receipts/madrid-date';
import { shouldSplitTransaction } from '@/lib/utils';

const DAY_MS = 86_400_000;

const twoDigits = (value: number) => String(value).padStart(2, '0');

/** UTC midnight is the app's sign for a day without a time. */
function timeOf(instant: Date): string | null {
  if (instant.getTime() % DAY_MS === 0) return null;
  const { hora, minuto } = madridClock(instant);
  return `${twoDigits(hora)}:${twoDigits(minuto)}`;
}

/**
 * A stored entry as an agent sees it. An entry on the shared account holds
 * the half of the owner, so `importe` is twice that.
 */
export function toAgentEntry(stored: StoredEntry): AgentEntry {
  const { accion, detalle1, plataforma_pago, dato_valor, dato_unidad } = stored;
  const instant = new Date(stored.fecha);
  const cantidad = Number(stored.cantidad);
  const known = cantidad !== 0;
  const split = shouldSplitTransaction(plataforma_pago, detalle1, accion);
  const whole = split ? Math.round(cantidad * 200) / 100 : cantidad;
  const state = parseOrigen(stored.origen);
  const pending = state.kind === 'pending';

  return {
    id: stored.id,
    importe: known ? whole : null,
    ...(split && known ? { mi_parte: cantidad } : {}),
    comercio: usableComercio(stored.detalle2) || null,
    categoria: pairLine(stored),
    pago: plataforma_pago,
    dia: madridToday(instant),
    hora: timeOf(instant),
    accion,
    nota: detalle1?.trim() ? detalle1 : null,
    etiquetas: stored.tags ?? [],
    dato:
      dato_valor !== null && dato_unidad
        ? { valor: Number(dato_valor), unidad: dato_unidad }
        : null,
    quien: stored.quien?.trim() ? stored.quien : 'Yo',
    por_revisar: pending,
    motivos: pending
      ? state.reasons.map((reason) =>
          reviewLabel(reason, { sinEuros: !known, mitad: split }),
        )
      : [],
  };
}
