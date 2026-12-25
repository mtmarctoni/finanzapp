import {
  daySchema,
  entryDateFields,
  entryInstant,
  formTimeZone,
  localFields,
  savedInstant,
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

describe('savedInstant: an untouched date and time are never rebuilt', () => {
  const untouched = (stored: string, zone = MADRID) =>
    savedInstant(stored, entryDateFields(stored, zone), zone);

  it.each([
    // A typed 00:00 stored by the previous form as Madrid midnight.
    ['winter Madrid midnight', '2026-02-28T23:00:00.000Z'],
    ['summer Madrid midnight', '2026-06-30T22:00:00.000Z'],
    // Both instants that show 02:30 on the autumn clock-change day.
    ['first 02:30 of the autumn change', '2026-10-25T00:30:00.000Z'],
    ['second 02:30 of the autumn change', '2026-10-25T01:30:00.000Z'],
  ])('%s is written back exactly', (_name, stored) => {
    expect(untouched(stored)).toBe(stored);
    expect(untouched(stored, 'UTC')).toBe(stored);
  });

  it('would have moved them without the check', () => {
    // The reason for savedInstant: rebuilding from the fields moves these.
    expect(resave('2026-02-28T23:00:00.000Z')).toBe('2026-03-01T00:00:00.000Z');
    expect(resave('2026-10-25T00:30:00.000Z')).toBe('2026-10-25T01:30:00.000Z');
  });

  it('computes a new instant once the date or time changed', () => {
    const stored = '2026-02-28T23:00:00.000Z';
    expect(
      savedInstant(
        stored,
        { fecha: '2026-03-01', hora: 10, minuto: 15 },
        MADRID,
      ),
    ).toBe('2026-03-01T09:15:00.000Z');
    expect(
      savedInstant(stored, { fecha: '2026-03-02', hora: 0, minuto: 0 }, MADRID),
    ).toBe('2026-03-02T00:00:00.000Z');
  });

  it('computes the instant for a new entry', () => {
    expect(
      savedInstant(
        undefined,
        { fecha: '2026-12-01', hora: 14, minuto: 32 },
        MADRID,
      ),
    ).toBe('2026-12-01T13:32:00.000Z');
  });
});

describe('the day of a date field', () => {
  const message = (day: string) =>
    daySchema.safeParse(day).error?.issues[0].message;

  // What the browsers make of 2026 and then 0930, or one digit too many.
  it.each(['0930-12-24', '0030-12-24', '20266-12-24', '260930-12-24'])(
    'is not %s',
    (day) => {
      expect(message(day)).toBe('El año no es válido');
    },
  );

  it('is missing, or is a day', () => {
    expect(message('')).toBe('La fecha es requerida');
    expect(message('2026-12-24')).toBeUndefined();
  });
});
