import {
  entryDateFields,
  entryInstant,
  localFields,
} from '@/components/entry-date';
import { isMatch } from '@/lib/safebox/replay';
import type { SafeboxRow } from '@/types/finance';

/**
 * The calendar day of an instant, `YYYY-MM-DD`. An old row, at UTC midnight,
 * keeps its day in every zone.
 */
export function dayOf(instant: string | Date, zone: string): string {
  return entryDateFields(instant, zone).fecha;
}

/** The counts of one day, oldest first. */
export function countsOn(
  day: string,
  rows: SafeboxRow[],
  zone: string,
): SafeboxRow[] {
  return rows
    .filter(
      (row) =>
        row.movementType === 'count' && dayOf(row.movementDate, zone) === day,
    )
    .toReversed();
}

/**
 * A gap is a place among the counts of a day: 0 is before the first one,
 * `counts.length` after the last one. Null when the person has to say it:
 * after a count that did not match, both answers are likely. That also holds
 * for a first count that differs from the old total.
 */
export function defaultGap(counts: SafeboxRow[]): number | null {
  const differs = counts.some(
    ({ difference }) => difference && !isMatch(difference),
  );
  return differs ? null : counts.length;
}

/** One label per gap. Empty on a day without a count. */
export function gapLabels(counts: SafeboxRow[], zone: string): string[] {
  if (counts.length === 0) return [];
  const times = counts.map(({ movementDate }) => {
    const { hora, minuto } = localFields(new Date(movementDate), zone);
    return `${hora}:${String(minuto).padStart(2, '0')}`;
  });
  return [
    `Antes del recuento (${times[0]})`,
    ...times
      .slice(1)
      .map((time, i) => `Entre los recuentos (${times[i]} y ${time})`),
    `Después del recuento (${times.at(-1)})`,
  ];
}

const shift = (count: SafeboxRow, milliseconds: number) =>
  new Date(Date.parse(count.movementDate) + milliseconds).toISOString();

/** The instant to send. Undefined is now, by the clock of the server. */
export function movementInstant(
  day: string,
  gap: number,
  counts: SafeboxRow[],
  now: Date,
  zone: string,
): string | undefined {
  if (gap < counts.length) return shift(counts[gap], -1);
  if (day === dayOf(now, zone)) return undefined;
  const last = counts.at(-1);
  if (last) return shift(last, 1);
  return entryInstant({ fecha: day, hora: 12, minuto: 0 }, zone);
}

/** The first count after this instant. */
export function nextCount(
  instant: string | undefined,
  rows: SafeboxRow[],
): SafeboxRow | null {
  if (instant === undefined) return null;
  // The rows are newest first.
  return (
    rows.findLast(
      (row) =>
        row.movementType === 'count' &&
        Date.parse(row.movementDate) > Date.parse(instant),
    ) ?? null
  );
}
