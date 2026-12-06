import {
  entryDateFields,
  entryInstant,
  formTimeZone,
  localFields,
} from '@/components/entry-date';

/**
 * Every zone is passed explicitly, so these results are the same whatever
 * zone the test process runs in (CI runs in UTC).
 */
const MADRID = 'Europe/Madrid';

/** One save of the form without touching the fields. */
const resave = (stored: string, zone = MADRID) =>
  entryInstant(entryDateFields(stored, zone), zone);

describe('entry date fields in Madrid', () => {
  it('shows 00:30 on the 1st of December as that day and time', () => {
    // Stored instant of a payment at 00:30 Madrid time.
    expect(entryDateFields('2026-11-30T23:30:00.000Z', MADRID)).toEqual({
      fecha: '2026-12-01',
      hora: 0,
      minuto: 30,
    });
  });

  it('saves the same instant back, edit after edit', () => {
    let stored = '2026-11-30T23:30:00.000Z';
    for (let i = 0; i < 3; i += 1) stored = resave(stored);
    expect(stored).toBe('2026-11-30T23:30:00.000Z');
  });

  it('keeps a summer entry at 01:30 on its day', () => {
    expect(resave('2026-06-30T23:30:00.000Z')).toBe('2026-06-30T23:30:00.000Z');
  });

  it('keeps a date-only entry date-only on its UTC day', () => {
    expect(entryDateFields('2026-12-01T00:00:00.000Z', MADRID)).toEqual({
      fecha: '2026-12-01',
      hora: 0,
      minuto: 0,
    });
    expect(resave('2026-12-01T00:00:00.000Z')).toBe('2026-12-01T00:00:00.000Z');
  });

  it('defaults a new entry just after midnight to today, not yesterday', () => {
    expect(localFields(new Date('2026-11-30T23:30:00.000Z'), MADRID)).toEqual({
      fecha: '2026-12-01',
      hora: 0,
      minuto: 30,
    });
  });

  it('saves an edited time as Madrid wall-clock time, in winter and summer', () => {
    expect(
      entryInstant({ fecha: '2026-12-01', hora: 14, minuto: 32 }, MADRID),
    ).toBe('2026-12-01T13:32:00.000Z');
    expect(
      entryInstant({ fecha: '2026-07-01', hora: 14, minuto: 32 }, MADRID),
    ).toBe('2026-07-01T12:32:00.000Z');
  });

  it('lands right on the day the clocks go forward', () => {
    // 29 March 2026: 02:00 CET becomes 03:00 CEST.
    expect(
      entryInstant({ fecha: '2026-03-29', hora: 3, minuto: 30 }, MADRID),
    ).toBe('2026-03-29T01:30:00.000Z');
  });
});

describe('entry date fields in other zones', () => {
  it.each(['UTC', 'America/New_York', 'Asia/Tokyo'])(
    'never moves an entry when saved unchanged in %s',
    (zone) => {
      for (const stored of [
        '2026-11-30T23:30:00.000Z',
        '2026-12-01T00:00:00.000Z',
        '2026-12-01T13:32:00.000Z',
      ]) {
        expect(resave(stored, zone)).toBe(stored);
      }
    },
  );

  it('shows the wall clock of the zone it is given', () => {
    const instant = new Date('2026-12-01T13:32:00.000Z');
    expect(localFields(instant, 'UTC')).toEqual({
      fecha: '2026-12-01',
      hora: 13,
      minuto: 32,
    });
    expect(localFields(instant, 'Asia/Tokyo')).toEqual({
      fecha: '2026-12-01',
      hora: 22,
      minuto: 32,
    });
  });
});

describe('formTimeZone in the browser', () => {
  it('uses the device zone', () => {
    expect(formTimeZone()).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
  });
});
