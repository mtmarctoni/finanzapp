import type { Unit } from '@/lib/recurring/rhythm';
import {
  comesOn,
  longDay,
  monthName,
  monthTitle,
  nextDay,
  rhythmWords,
  shortDay,
} from '@/lib/recurring/words';

describe('rhythmWords', () => {
  it.each<[number, Unit, string[], string]>([
    [1, 'month', ['2027-01-14'], 'Cada mes, día 14'],
    [1, 'month', ['2027-01-02', '2027-01-16'], '2 veces al mes, días 2 y 16'],
    [1, 'month', ['2027-02-17', '2027-01-02'], '2 veces al mes, días 2 y 17'],
    [3, 'month', ['2027-01-20'], 'Cada 3 meses, día 20'],
    [12, 'month', ['2027-03-14'], 'Cada año, 14 mar'],
    [24, 'month', ['2028-05-05'], 'Cada 2 años, 5 may'],
    [1, 'week', ['2027-01-04'], 'Cada semana, los lunes'],
    [2, 'week', ['2027-01-15'], 'Cada 2 semanas, los viernes'],
    [1, 'week', ['2027-01-10'], 'Cada semana, los domingos'],
    [12, 'month', [], 'Cada año'],
  ])('every %s %s from %j', (every_n, unit, first_dates, words) => {
    expect(rhythmWords({ every_n, unit, first_dates })).toBe(words);
  });
});

describe('days and months', () => {
  it('names a day', () => {
    expect(shortDay('2027-01-04')).toBe('4 ene');
    expect(shortDay('2027-09-02')).toBe('2 sep');
    expect(longDay('2027-03-14')).toBe('14 mar 2027');
  });

  it('names the next day', () => {
    expect(nextDay('2027-01-05', '2027-01-05')).toBe('Hoy');
    expect(nextDay('2028-01-01', '2027-12-31')).toBe('Mañana');
    expect(nextDay('2027-10-05', '2027-01-05')).toBe('5 oct');
    expect(nextDay('2028-05-05', '2027-01-05')).toBe('5 may 2028');
  });

  it('names a month', () => {
    expect(monthName('2027-01')).toBe('enero');
    expect(monthTitle('2027-01')).toBe('Enero 2027');
  });
});

describe('comesOn', () => {
  it('says that more will come', () => {
    expect(comesOn(['2027-03-14', '2028-03-14', '2029-03-14'], true)).toBe(
      'Vendrá el 14 mar 2027, el 14 mar 2028, el 14 mar 2029…',
    );
  });

  it('says where it ends', () => {
    expect(comesOn(['2027-01-07'], false)).toBe('Vendrá el 7 ene 2027.');
    expect(comesOn(['2027-01-07', '2027-02-07'], false)).toBe(
      'Vendrá el 7 ene 2027 y el 7 feb 2027.',
    );
    expect(comesOn([], false)).toBe('Ya no vendrá más.');
  });
});
