import type { ReviewReason } from '@/lib/captures/origen';
import { LARGE_EUROS, MAX_AGE_DAYS } from '@/lib/entries/limits';
import type { SpokenFiling } from '@/lib/filing/file-spoken';
import { daysBetween } from '@/lib/receipts/madrid-date';

export interface EntryToCheck {
  /** The whole payment; 0 when it is not known. */
  importe: number;
  /** The day in Madrid, `YYYY-MM-DD`. */
  dia: string;
  /** What was in doubt when it was filed. */
  filing: SpokenFiling['review'];
  /** The same purchase of the same day is already there. */
  duplicado: boolean;
  /** The agent was not sure that it understood. */
  dudoso: boolean;
}

/** Why an entry waits for the owner. `[]` when it is finished. */
export function waitingReasons(
  entry: EntryToCheck,
  today: string,
): ReviewReason[] {
  const reasons: ReviewReason[] = [];
  if (entry.importe === 0) reasons.push('falta_importe');
  reasons.push(...entry.filing);
  if (entry.duplicado) reasons.push('duplicado');
  if (daysBetween(entry.dia, today) > MAX_AGE_DAYS) reasons.push('fecha');
  if (entry.importe > LARGE_EUROS) reasons.push('importe_alto');
  if (entry.dudoso) reasons.push('agente_dudoso');
  return reasons;
}
