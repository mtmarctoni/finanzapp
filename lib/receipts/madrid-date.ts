/**
 * Calendar helpers pinned to Europe/Madrid, the owner's timezone.
 *
 * The server runs in UTC, so "today" for a payment made at 00:30 in Madrid is
 * still yesterday on the server clock. Everything that tells a model what
 * "Hoy" or "Ayer" means, or that falls back to today's date, goes through
 * here, and is computed per request rather than once at module load.
 */

import { OWNER_TIME_ZONE } from '@/lib/utils';

const TIME_ZONE = OWNER_TIME_ZONE;

const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const PARTS_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const HM = /^(\d{1,2}):(\d{2})$/;

/** Today's calendar date in Madrid, `YYYY-MM-DD`. */
export function madridToday(now: Date = new Date()): string {
  return DAY_FORMAT.format(now);
}

/** The current hour and minute on a Madrid wall clock. */
export function madridClock(now: Date = new Date()): {
  hora: number;
  minuto: number;
} {
  const parts = Object.fromEntries(
    PARTS_FORMAT.formatToParts(now).map((p) => [p.type, p.value]),
  );
  return { hora: Number(parts.hour), minuto: Number(parts.minute) };
}

/** True for a real calendar date written as `YYYY-MM-DD`. */
export function isCalendarDate(value: string): boolean {
  const match = YMD.exec(value);
  if (!match) return false;
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return (
    date.getUTCFullYear() === Number(y) &&
    date.getUTCMonth() === Number(m) - 1 &&
    date.getUTCDate() === Number(d)
  );
}

/** `ymd` moved by `days` calendar days. `ymd` must be a valid date. */
export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

/**
 * `ymd` moved to the most recent year in which its month and day have
 * already come, as a date printed without its year is meant. One day ahead
 * of `today` still counts: a payment abroad can be tomorrow in Madrid.
 */
export function latestYearFor(ymd: string, today: string): string {
  const year = Number(today.slice(0, 4));
  const thisYear = `${year}${ymd.slice(4)}`;
  return thisYear <= addDays(today, 1)
    ? thisYear
    : `${year - 1}${ymd.slice(4)}`;
}

/** Whole days from `from` to `to`, both `YYYY-MM-DD`. */
export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000,
  );
}

/** `HH:MM` normalised to two-digit hours, or `null` when not a clock time. */
export function parseClockTime(value: string): string | null {
  const match = HM.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${match[2]}`;
}

/**
 * The instant a Madrid wall-clock time names, as an ISO string.
 *
 * Computed by asking what Madrid's clock reads at the naive UTC instant and
 * correcting by the difference, twice, so it also lands right on the days the
 * offset changes.
 */
export function madridWallTimeToIso(ymd: string, hhmm: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const [hour, minute] = hhmm.split(':').map(Number);
  const target = Date.UTC(y, m - 1, d, hour, minute);

  let guess = target;
  for (let i = 0; i < 2; i += 1) {
    const parts = Object.fromEntries(
      PARTS_FORMAT.formatToParts(new Date(guess)).map((p) => [p.type, p.value]),
    );
    const shown = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
    );
    guess += target - shown;
  }
  return new Date(guess).toISOString();
}

/**
 * The instant to store for a Madrid day and time: that time, or UTC midnight
 * of the day when there is none or when it falls on the UTC day before
 * (Madrid's first hour, or two in summer).
 *
 * The app buckets days by UTC date in analytics and the duplicate check. Every
 * view and the edit form read UTC midnight as that day, without a time.
 */
export function storedInstant(dia: string, hora: string | null): string {
  const timed = hora === null ? null : madridWallTimeToIso(dia, hora);
  return timed?.startsWith(dia) === true ? timed : `${dia}T00:00:00.000Z`;
}
