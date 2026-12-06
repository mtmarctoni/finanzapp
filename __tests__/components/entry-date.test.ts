import {
  entryDateFields,
  entryInstant,
  localFields,
} from '@/components/entry-date';

/** Run `fn` with the process timezone set to `zone`. */
function inZone(zone: string, fn: () => void) {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  try {
    fn();
  } finally {
    process.env.TZ = previous;
  }
}

/** One save of the form without touching the fields. */
const resave = (stored: string) => entryInstant(entryDateFields(stored));

describe('entry date fields in Madrid', () => {
  it('shows 00:30 on the 1st of December as that day and time', () => {
    inZone('Europe/Madrid', () => {
      // Stored instant of a payment at 00:30 Madrid time.
      expect(entryDateFields('2026-11-30T23:30:00.000Z')).toEqual({
        fecha: '2026-12-01',
        hora: 0,
        minuto: 30,
      });
    });
  });

  it('saves the same instant back, edit after edit', () => {
    inZone('Europe/Madrid', () => {
      let stored = '2026-11-30T23:30:00.000Z';
      for (let i = 0; i < 3; i += 1) stored = resave(stored);
      expect(stored).toBe('2026-11-30T23:30:00.000Z');
    });
  });

  it('keeps a summer entry at 01:30 on its day', () => {
    inZone('Europe/Madrid', () => {
      expect(resave('2026-06-30T23:30:00.000Z')).toBe(
        '2026-06-30T23:30:00.000Z',
      );
    });
  });

  it('keeps a date-only entry date-only on its UTC day', () => {
    inZone('Europe/Madrid', () => {
      expect(entryDateFields('2026-12-01T00:00:00.000Z')).toEqual({
        fecha: '2026-12-01',
        hora: 0,
        minuto: 0,
      });
      expect(resave('2026-12-01T00:00:00.000Z')).toBe(
        '2026-12-01T00:00:00.000Z',
      );
    });
  });

  it('defaults a new entry just after midnight to today, not yesterday', () => {
    inZone('Europe/Madrid', () => {
      expect(localFields(new Date('2026-11-30T23:30:00.000Z')).fecha).toBe(
        '2026-12-01',
      );
    });
  });

  it('saves an edited time as local wall-clock time', () => {
    inZone('Europe/Madrid', () => {
      expect(entryInstant({ fecha: '2026-12-01', hora: 14, minuto: 32 })).toBe(
        '2026-12-01T13:32:00.000Z',
      );
    });
  });
});

describe('entry date fields elsewhere', () => {
  it.each(['UTC', 'America/New_York', 'Asia/Tokyo'])(
    'never moves an entry when saved unchanged in %s',
    (zone) => {
      inZone(zone, () => {
        for (const stored of [
          '2026-11-30T23:30:00.000Z',
          '2026-12-01T00:00:00.000Z',
          '2026-12-01T13:32:00.000Z',
        ]) {
          expect(resave(stored)).toBe(stored);
        }
      });
    },
  );
});
