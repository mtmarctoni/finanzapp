/**
 * The finance form's date and time fields, and the instant they save.
 *
 * The form shows a calendar day and a clock time in the browser's own
 * timezone. Two conventions are in use in the ledger, and both must survive
 * an edit unchanged:
 *
 * - An entry with a time is a real instant, shown in local time.
 * - A date-only entry (imports, a capture without a time) is stored at UTC
 *   midnight and is read by its UTC calendar day, as `record-format.ts`
 *   does, with no time.
 *
 * The form used to take the day from the UTC date and the hour from local
 * time, then rebuild the instant from the UTC midnight of that day plus the
 * local hour. Any entry whose local day differs from its UTC day (in Madrid,
 * anything in the first hour after midnight) moved back one day on every
 * save, and a new entry made then defaulted to yesterday.
 */

export interface EntryDateFields {
  /** `YYYY-MM-DD`, for the date input. */
  fecha: string;
  hora: number;
  minuto: number;
}

const pad = (value: number) => String(value).padStart(2, '0');

function isDateOnly(date: Date): boolean {
  return (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  );
}

/** The fields for an existing entry's stored instant. */
export function entryDateFields(stored: string | Date): EntryDateFields {
  const date = new Date(stored);
  if (isDateOnly(date)) {
    return {
      fecha: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`,
      hora: 0,
      minuto: 0,
    };
  }
  return localFields(date);
}

/** The fields for "now", for a new entry. */
export function localFields(date: Date): EntryDateFields {
  return {
    fecha: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    hora: date.getHours(),
    minuto: date.getMinutes(),
  };
}

/**
 * The instant to save. 00:00 means "no time": the day is stored date-only at
 * UTC midnight, so a date-only entry stays one and keeps its day in every
 * timezone. Any other time is that local wall-clock time.
 */
export function entryInstant(fields: EntryDateFields): string {
  const [year, month, day] = fields.fecha.split('-').map(Number);
  if (fields.hora === 0 && fields.minuto === 0) {
    return new Date(Date.UTC(year, month - 1, day)).toISOString();
  }
  return new Date(
    year,
    month - 1,
    day,
    fields.hora,
    fields.minuto,
  ).toISOString();
}
