import { z } from 'zod';

import { OWNER_TIME_ZONE } from '@/lib/utils';

/**
 * The finance form's date and time fields, and the instant they save.
 *
 * The form shows a calendar day and a clock time in one named time zone.
 * Two conventions are in use in the ledger, and both must survive an edit
 * unchanged:
 *
 * - An entry with a time is a real instant, shown in that zone.
 * - A date-only entry (imports, a capture without a time) is stored at UTC
 *   midnight and is read by its UTC calendar day, as `record-format.ts`
 *   does, with no time.
 *
 * The form used to take the day from the UTC date and the hour from the
 * process zone, then rebuild the instant from that UTC midnight plus the
 * hour. Any entry whose local day differs from its UTC day (in Madrid,
 * anything in the first hour after midnight) moved back one day on every
 * save, and a new entry made then defaulted to yesterday.
 *
 * Every function takes the zone explicitly; nothing reads the process zone,
 * because the form is also rendered on the server, which runs in UTC.
 *
 * Opening an entry and saving it without touching the date or the time never
 * changes its stored instant (`savedInstant`). Older entries were not all
 * stored by these rules (the previous form stored a typed 00:00 as Madrid
 * midnight, and a wall time inside the autumn clock change has two
 * instants), so rebuilding them from the fields could move them.
 */

/** The day of a date field. A time typed after the year replaces it: 0930. */
export const daySchema = z
  .string()
  .min(1, 'La fecha es requerida')
  .regex(/^[1-9]\d{3}-/, 'El año no es válido');

export interface EntryDateFields {
  /** `YYYY-MM-DD`, for the date input. */
  fecha: string;
  hora: number;
  minuto: number;
}

/**
 * The zone the form works in: the device's own in the browser, where the
 * owner is; the owner's zone when the form is rendered on the server (the
 * browser recomputes its defaults when it mounts). The form resolves it once
 * per session and uses that value for both display and save.
 */
export function formTimeZone(): string {
  if (typeof window === 'undefined') return OWNER_TIME_ZONE;
  return Intl.DateTimeFormat().resolvedOptions().timeZone || OWNER_TIME_ZONE;
}

const pad = (value: number) => String(value).padStart(2, '0');

const formats = new Map<string, Intl.DateTimeFormat>();

/** The calendar day and wall-clock time `date` shows in `timeZone`. */
function wallClock(date: Date, timeZone: string) {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    formats.set(timeZone, format);
  }
  const parts = Object.fromEntries(
    format.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

function isDateOnly(date: Date): boolean {
  return (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  );
}

/** The fields for "now" (or any instant), for a new entry. */
export function localFields(date: Date, timeZone: string): EntryDateFields {
  const clock = wallClock(date, timeZone);
  return {
    fecha: `${clock.year}-${pad(clock.month)}-${pad(clock.day)}`,
    hora: clock.hour,
    minuto: clock.minute,
  };
}

/** The fields for an existing entry's stored instant. */
export function entryDateFields(
  stored: string | Date,
  timeZone: string,
): EntryDateFields {
  const date = new Date(stored);
  if (isDateOnly(date)) {
    return {
      fecha: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`,
      hora: 0,
      minuto: 0,
    };
  }
  return localFields(date, timeZone);
}

/**
 * The instant to save. 00:00 means "no time": the day is stored date-only at
 * UTC midnight, so a date-only entry stays one and keeps its day in every
 * zone. Any other time is that wall-clock time in `timeZone`.
 */
export function entryInstant(
  fields: EntryDateFields,
  timeZone: string,
): string {
  const [year, month, day] = fields.fecha.split('-').map(Number);
  if (fields.hora === 0 && fields.minuto === 0) {
    return new Date(Date.UTC(year, month - 1, day)).toISOString();
  }
  // Ask what the zone's clock reads at the naive UTC instant and correct by
  // the difference, twice, so the days the offset changes land right too.
  const target = Date.UTC(year, month - 1, day, fields.hora, fields.minuto);
  let guess = target;
  for (let i = 0; i < 2; i += 1) {
    const shown = wallClock(new Date(guess), timeZone);
    guess +=
      target -
      Date.UTC(
        shown.year,
        shown.month - 1,
        shown.day,
        shown.hour,
        shown.minute,
      );
  }
  return new Date(guess).toISOString();
}

/**
 * The instant to save from the form. When editing, and the date and time
 * shown are still the ones the entry opened with, the stored instant is
 * written back exactly as it was; only a real change to the date or time
 * computes a new one with `entryInstant`.
 */
export function savedInstant(
  original: string | Date | undefined,
  fields: EntryDateFields,
  timeZone: string,
): string {
  if (original !== undefined) {
    const opened = entryDateFields(original, timeZone);
    if (
      opened.fecha === fields.fecha &&
      opened.hora === fields.hora &&
      opened.minuto === fields.minuto
    ) {
      return new Date(original).toISOString();
    }
  }
  return entryInstant(fields, timeZone);
}
