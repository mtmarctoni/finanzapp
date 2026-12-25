import {
  addDays,
  daysBetween,
  isCalendarDate,
  madridClock,
  madridToday,
  madridWallTimeToIso,
  parseClockTime,
  storedInstant,
} from '@/lib/receipts/madrid-date';

describe('madridToday', () => {
  // 23:30 UTC on 5 Dec is already 00:30 on 6 Dec in Madrid (UTC+1): the
  // server clock and the owner disagree about what "Hoy" means.
  it('uses the Madrid calendar day, not the UTC one', () => {
    expect(madridToday(new Date('2026-12-05T23:30:00Z'))).toBe('2026-12-06');
  });

  it('follows summer time', () => {
    // 22:30 UTC in July is 00:30 the next day in Madrid (UTC+2).
    expect(madridToday(new Date('2026-07-10T22:30:00Z'))).toBe('2026-07-11');
  });
});

describe('madridClock', () => {
  it('reads the Madrid wall clock', () => {
    expect(madridClock(new Date('2026-12-05T13:32:00Z'))).toEqual({
      hora: 14,
      minuto: 32,
    });
  });
});

describe('madridWallTimeToIso', () => {
  it('converts winter time (UTC+1)', () => {
    expect(madridWallTimeToIso('2026-12-06', '14:32')).toBe(
      '2026-12-06T13:32:00.000Z',
    );
  });

  it('converts summer time (UTC+2)', () => {
    expect(madridWallTimeToIso('2026-07-10', '09:05')).toBe(
      '2026-07-10T07:05:00.000Z',
    );
  });

  it('handles a time just after midnight', () => {
    expect(madridWallTimeToIso('2026-12-06', '00:15')).toBe(
      '2026-12-05T23:15:00.000Z',
    );
  });
});

describe('storedInstant', () => {
  it('stores the first hour of a day on that day', () => {
    expect(storedInstant('2026-12-25', '18:30')).toBe(
      '2026-12-25T17:30:00.000Z',
    );
    expect(storedInstant('2026-12-26', '00:10')).toBe(
      '2026-12-26T00:00:00.000Z',
    );
    expect(storedInstant('2026-12-25', null)).toBe('2026-12-25T00:00:00.000Z');
  });

  it('does so for the first two hours in summer', () => {
    expect(storedInstant('2026-07-10', '01:59')).toBe(
      '2026-07-10T00:00:00.000Z',
    );
    expect(storedInstant('2026-07-10', '02:01')).toBe(
      '2026-07-10T00:01:00.000Z',
    );
  });
});

describe('calendar helpers', () => {
  it('accepts only real dates', () => {
    expect(isCalendarDate('2026-02-28')).toBe(true);
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isCalendarDate('06/12/2026')).toBe(false);
    expect(isCalendarDate('')).toBe(false);
  });

  it('moves across month and year boundaries', () => {
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });

  it('counts days between two dates', () => {
    expect(daysBetween('2026-12-01', '2026-12-06')).toBe(5);
    expect(daysBetween('2026-12-07', '2026-12-06')).toBe(-1);
  });

  it('parses clock times and rejects anything else', () => {
    expect(parseClockTime('9:05')).toBe('09:05');
    expect(parseClockTime(' 14:32 ')).toBe('14:32');
    expect(parseClockTime('25:00')).toBeNull();
    expect(parseClockTime('')).toBeNull();
    expect(parseClockTime('2:30 PM')).toBeNull();
  });
});
