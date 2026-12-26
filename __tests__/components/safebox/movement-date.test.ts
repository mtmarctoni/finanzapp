import {
  countsOn,
  dayOf,
  defaultGap,
  gapLabels,
  movementInstant,
  nextCount,
} from '@/components/safebox/movement-date';
import { replay } from '@/lib/safebox/replay';

import { count, deposit, OLD } from '../../safebox/rows';

const ZONE = 'Europe/Madrid';
const NOW = new Date('2026-12-26T18:00:00+01:00');
const TODAY = '2026-12-26';
const START_DAY = '2026-11-02';

const START = count('2026-11-02T10:00:00Z', { 50: 5 });
/** A count today at 10:00 that matched. */
const ONE = replay([START, count('2026-12-26T09:00:00Z', { 50: 5 })]).rows;
/** Counts today at 9:00 and at 18:00. Neither matched. */
const TWO = replay([
  START,
  count('2026-12-26T08:00:00Z', { 50: 4 }),
  count('2026-12-26T17:00:00Z', { 50: 3 }),
]).rows;

const today = (rows: typeof ONE) => countsOn(TODAY, rows, ZONE);
const startDay = countsOn(START_DAY, ONE, ZONE);

it('finds the counts of a day, oldest first', () => {
  const rows = replay([
    START,
    count('2026-12-26T08:00:00Z', { 50: 5 }),
    deposit('2026-12-26T09:00:00Z', { 50: 1 }),
    count('2026-12-26T17:00:00Z', { 50: 6 }),
  ]).rows;
  expect(today(rows)).toEqual([rows[2], rows[0]]);
  expect(countsOn('2026-12-25', rows, ZONE)).toEqual([]);
});

it('keeps the day of the device around midnight', () => {
  // 00:30 in Madrid. In UTC it is still the day before.
  const late = replay([START, count('2026-12-25T23:30:00Z', { 50: 5 })]).rows;
  expect(today(late)).toEqual([late[0]]);
  expect(dayOf('2026-12-25T23:30:00.000Z', ZONE)).toBe(TODAY);
  expect(dayOf('2026-12-25T23:30:00.000Z', 'America/New_York')).toBe(
    '2026-12-25',
  );
});

it.each([ZONE, 'America/New_York'])(
  'keeps the day of an old row, stored without a time, in %s',
  (zone) => {
    expect(dayOf('2026-12-18T00:00:00.000Z', zone)).toBe('2026-12-18');
  },
);

it('names the places among the counts of a day', () => {
  expect(gapLabels([], ZONE)).toEqual([]);
  expect(gapLabels(today(ONE), ZONE)).toEqual([
    'Antes del recuento (10:00)',
    'Después del recuento (10:00)',
  ]);
  expect(gapLabels(today(TWO), ZONE)).toEqual([
    'Antes del recuento (9:00)',
    'Entre los recuentos (9:00 y 18:00)',
    'Después del recuento (18:00)',
  ]);
});

it('picks no place after a first count that differs from the old total', () => {
  // 800 should be there. "No cuadra" is never said about a first count.
  const first = (bills: Parameters<typeof count>[1]) =>
    today(replay([...OLD, count('26', bills)]).rows);
  expect(defaultGap(first({ 200: 4 }))).toBe(1);
  expect(defaultGap(first({ 200: 3 }))).toBeNull();
});

it('picks after, unless a count of that day did not match', () => {
  expect(defaultGap([])).toBe(0);
  expect(defaultGap(today(ONE))).toBe(1);
  expect(defaultGap(startDay)).toBe(1);
  expect(defaultGap(today(TWO))).toBeNull();
});

it.each([
  ['today, no count', TODAY, 0, [], undefined],
  ['today, after it', TODAY, 1, today(ONE), undefined],
  ['today, before it', TODAY, 0, today(ONE), '2026-12-26T08:59:59.999Z'],
  ['today, between two', TODAY, 1, today(TWO), '2026-12-26T16:59:59.999Z'],
  ['20 December', '2026-12-20', 0, [], '2026-12-20T11:00:00.000Z'],
  ['20 July', '2026-07-20', 0, [], '2026-07-20T10:00:00.000Z'],
  ['before a past count', START_DAY, 0, startDay, '2026-11-02T09:59:59.999Z'],
  ['after a past count', START_DAY, 1, startDay, '2026-11-02T10:00:00.001Z'],
])('stores the instant of %s', (_name, day, gap, counts, instant) => {
  expect(movementInstant(day, gap, counts, NOW, ZONE)).toBe(instant);
});

it('finds the count that comes after an instant', () => {
  expect(nextCount('2026-12-20T11:00:00.000Z', ONE)).toBe(ONE[0]);
  expect(nextCount('2026-10-20T10:00:00.000Z', ONE)).toBe(ONE[1]);
  expect(nextCount('2026-12-26T09:00:00.001Z', ONE)).toBeNull();
  expect(nextCount(undefined, ONE)).toBeNull();
});
