import {
  dateProblem,
  dueDates,
  firstDates,
  LAST_DAY,
  MAX_EVERY,
  rhythmDays,
  type Schedule,
} from '@/lib/recurring/rhythm';

const monthly = (...dates: string[]): Schedule => ({
  every_n: 1,
  unit: 'month',
  first_dates: dates,
  active: true,
  starts_on: null,
  ends_on: null,
});

type Case = [string, Schedule, string, string, string[]];

describe('dueDates', () => {
  it.each<Case>([
    [
      'the last day of each month',
      monthly('2027-01-31'),
      '2027-01-01',
      '2027-04-30',
      ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'],
    ],
    [
      '29 February every year',
      { ...monthly('2028-02-29'), every_n: 12 },
      '2028-01-01',
      '2032-12-31',
      ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29'],
    ],
    [
      'every 2 weeks over the end of a year',
      { ...monthly('2027-12-17'), every_n: 2, unit: 'week' },
      '2027-12-17',
      '2028-01-31',
      ['2027-12-17', '2027-12-31', '2028-01-14', '2028-01-28'],
    ],
    [
      'every week over the change to summer time',
      { ...monthly('2027-03-21'), unit: 'week' },
      '2027-03-21',
      '2027-04-04',
      ['2027-03-21', '2027-03-28', '2027-04-04'],
    ],
    [
      'two first dates',
      monthly('2027-01-02', '2027-01-16'),
      '2027-01-01',
      '2027-02-28',
      ['2027-01-02', '2027-01-16', '2027-02-02', '2027-02-16'],
    ],
    [
      'two first dates, each from its own start',
      monthly('2027-02-17', '2027-01-31'),
      '2027-01-01',
      '2027-03-31',
      ['2027-01-31', '2027-02-17', '2027-02-28', '2027-03-17', '2027-03-31'],
    ],
    [
      'two first dates that meet in February',
      monthly('2027-01-30', '2027-01-31'),
      '2027-02-01',
      '2027-02-28',
      ['2027-02-28'],
    ],
    [
      'the first and the last day count',
      monthly('2027-01-01'),
      '2027-02-01',
      '2027-03-01',
      ['2027-02-01', '2027-03-01'],
    ],
    [
      'a paused payment',
      { ...monthly('2027-01-14'), active: false },
      '2027-01-01',
      '2027-12-31',
      [],
    ],
    [
      'one that goes on after a pause',
      { ...monthly('2027-01-14'), starts_on: '2027-04-20' },
      '2027-01-01',
      '2027-06-30',
      ['2027-05-14', '2027-06-14'],
    ],
    [
      'one that ends',
      { ...monthly('2027-01-07'), ends_on: '2027-03-07' },
      '2027-01-01',
      '2027-12-31',
      ['2027-01-07', '2027-02-07', '2027-03-07'],
    ],
    ['one without a date', monthly(), '2027-01-01', '2027-12-31', []],
    [
      'a first date after the days asked for',
      monthly('2099-01-14'),
      '2027-01-01',
      '2027-12-31',
      [],
    ],
  ])('%s', (_name, payment, from, to, days) => {
    expect(dueDates(payment, from, to)).toEqual(days);
  });
});

describe('rhythmDays', () => {
  it('goes on before the first date when asked for the rhythm', () => {
    const quarterly = {
      every_n: 3,
      unit: 'month',
      first_dates: ['2027-01-20'],
    } as const;
    expect(rhythmDays(quarterly, '2026-06-01', '2027-04-30')).toEqual([
      '2026-07-20',
      '2026-10-20',
      '2027-01-20',
      '2027-04-20',
    ]);
  });

  it('goes on before the first date in weeks too', () => {
    const fortnightly = {
      every_n: 2,
      unit: 'week',
      first_dates: ['2027-01-15'],
    } as const;
    expect(rhythmDays(fortnightly, '2026-12-10', '2027-01-15')).toEqual([
      '2026-12-18',
      '2027-01-01',
      '2027-01-15',
    ]);
  });

  it.each(['1027-01-04', '9027-01-04'])(
    'finds the days of 2027 from the far first date %s',
    (first) => {
      const asked = ['2027-01-01', '2027-02-28'] as const;
      expect(
        rhythmDays(
          { every_n: 1, unit: 'month', first_dates: [first] },
          ...asked,
        ),
      ).toEqual(['2027-01-04', '2027-02-04']);
      expect(
        rhythmDays(
          { every_n: 1, unit: 'week', first_dates: [first] },
          ...asked,
        ),
      ).toHaveLength(8);
    },
  );
});

describe('firstDates', () => {
  it('keeps the 31st when only the other date is moved', () => {
    const fields = [
      { value: '2027-02-17', shown: '2027-02-15', first: '2027-01-15' },
      { value: '2027-02-28', shown: '2027-02-28', first: '2027-01-31' },
    ];
    expect(firstDates(fields, true)).toEqual(['2027-02-17', '2027-01-31']);
    expect(firstDates(fields, false)).toEqual(['2027-02-17', '2027-02-28']);
  });

  it('takes a new field as it is', () => {
    const fields = [
      { value: '2027-01-14', shown: '', first: null },
      { value: '', shown: '', first: null },
    ];
    expect(firstDates(fields, true)).toEqual(['2027-01-14', '']);
  });
});

describe('dateProblem', () => {
  it.each<[string | null, string[], string[], string | null]>([
    ['missing', [], [], null],
    ['missing', ['2027-01-02', ''], [], null],
    ['out-of-range', ['2026-12-31'], [], null],
    ['out-of-range', ['2100-01-01'], [], null],
    ['out-of-range', ['0202-03-14'], [], null], // a year that is being typed
    ['out-of-range', ['20270-03-14'], [], null],
    ['saved', ['2027-01-20'], [], '2027-01-20'],
    ['same-day', ['2027-01-28', '2027-02-28'], [], null],
    ['same-day', ['2027-01-29', '2027-01-31'], [], null],
    ['same-day', ['2027-01-14', '2027-02-14'], ['2027-01-14'], null],
    ['ends-before', ['2027-07-01'], [], null], // ends_on is 30 June 2027
    [null, ['2026-03-14'], ['2026-03-14'], '2026-03-14'], // kept, from "Se repite"
    [null, ['2027-01-21'], [], '2027-01-20'],
    [null, ['2027-06-30'], [], null],
  ])('says %s for %j', (problem, dates, kept, savedUntil) => {
    const rhythm = {
      every_n: 1,
      unit: 'month',
      first_dates: dates,
      ends_on: '2027-06-30',
    } as const;
    expect(dateProblem(rhythm, kept, savedUntil)).toBe(problem);
  });

  it('takes the last day that can be typed', () => {
    const rhythm = {
      every_n: MAX_EVERY,
      unit: 'month',
      first_dates: [LAST_DAY],
      ends_on: null,
    } as const;
    expect(dateProblem(rhythm, [], null)).toBeNull();
  });
});
