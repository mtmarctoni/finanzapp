import {
  billsText,
  dayText,
  differenceText,
  sinceText,
  statusText,
} from '@/components/safebox/words';
import { billsTotal, NO_BILLS } from '@/lib/safebox/bills';
import { replay, type StoredRow } from '@/lib/safebox/replay';
import { formatCurrency } from '@/lib/utils';

import { count, deposit, OLD, withdrawal } from '../../safebox/rows';

const ZONE = 'Europe/Madrid';
const NOW = new Date('2026-12-26T18:00:00+01:00');
const START = count('2025-11-02T10:00:00Z', { 50: 5 });

const status = (...stored: StoredRow[]) =>
  statusText(replay(stored).rows, NOW, ZONE);
const since = (...stored: StoredRow[]) =>
  sinceText(replay(stored).rows, NOW, ZONE);

/** With plain spaces. */
const read = (text: string) => text.replace(/\s/g, ' ');

it('lists the bills, highest first', () => {
  expect(read(billsText({ 50: 10, 100: 2, 200: 0, 500: 1 }))).toBe(
    '1 × 500 €, 2 × 100 €, 10 × 50 €',
  );
});

it('breaks a line between two values, never inside one', () => {
  const two = { ...NO_BILLS, 100: 1, 50: 2 };
  expect(billsText(two).split(' ').map(read)).toEqual([
    '1 × 100 €,',
    '2 × 50 €',
  ]);
  expect(differenceText({ amount: 200, bills: two }).split(' ')).toEqual([
    'Sobran',
    '1',
    'billete',
    'de',
    '100\u00a0€',
    'y',
    '2',
    'de',
    '50\u00a0€',
  ]);
});

it.each([
  [{ 50: -1 }, 'Falta 1 billete de 50 €'],
  [{ 50: -2 }, 'Faltan 2 billetes de 50 €'],
  [{ 50: -12 }, 'Faltan 12 billetes de 50 €'],
  [{ 200: 1 }, 'Sobra 1 billete de 200 €'],
  [{ 200: 3 }, 'Sobran 3 billetes de 200 €'],
  [
    { 500: -1, 200: -2, 50: -3 },
    'Faltan 1 billete de 500 €, 2 de 200 € y 3 de 50 €',
  ],
  [{ 100: -1, 50: 2 }, 'Falta 1 billete de 100 € y sobran 2 de 50 €'],
  [{ 100: -2, 200: 1 }, 'Faltan 2 billetes de 100 € y sobra 1 de 200 €'],
])('a difference of %j reads %s', (change, text) => {
  const bills = { ...NO_BILLS, ...change };
  expect(read(differenceText({ amount: billsTotal(bills), bills }))).toBe(text);
});

it('names only the amount while the bills are not known', () => {
  expect(differenceText({ amount: -50, bills: null })).toBe(
    `Faltan ${formatCurrency(50)}`,
  );
  expect(differenceText({ amount: 1250, bills: null })).toBe(
    `Sobran ${formatCurrency(1250)}`,
  );
});

it.each([
  ['no row at all', [], 'Sin contar todavía.'],
  ['only old rows', OLD, 'Sin contar todavía.'],
  ['a start', [count('26', { 50: 5 })], 'Contada hoy.'],
  [
    'a match yesterday at 23:50',
    [START, count('2026-12-25T22:50:00Z', { 50: 5 })],
    'Contada ayer. Cuadraba.',
  ],
  [
    'a match today at 00:30',
    [START, count('2026-12-25T23:30:00Z', { 50: 5 })],
    'Contada hoy. Cuadraba.',
  ],
  [
    'a match, and a movement after it',
    [START, count('24', { 50: 5 }), deposit('25', { 50: 1 })],
    'Contada hace 2 días. Cuadraba.',
  ],
  [
    'a match 29 days ago',
    [START, count('2026-11-27T10:00:00Z', { 50: 5 })],
    'Contada hace 29 días. Cuadraba.',
  ],
  [
    'a difference 30 days ago',
    [START, count('2026-11-26T10:00:00Z', { 50: 4 })],
    'Contada hace 30 días. No cuadraba. Toca contar.',
  ],
  [
    // The clock of the server is a little ahead of the device.
    'a match tomorrow at 00:00',
    [START, count('2026-12-26T23:00:05Z', { 50: 5 })],
    'Contada hoy. Cuadraba.',
  ],
])('the status after %s', (_name, stored, text) => {
  expect(status(...stored)).toBe(text);
});

it.each([
  [
    'a match, one in and one out',
    [
      START,
      count('03', { 50: 5 }),
      deposit('10', { 50: 2 }),
      withdrawal('18', { 50: 1 }),
    ],
    'El 3 dic cuadraba. Desde entonces hay 1 ingreso y 1 retirada. ¿Olvidaste anotar algo?',
  ],
  [
    'a difference of another year, and two in',
    [
      START,
      count('2025-12-03T10:00:00Z', { 50: 4 }),
      deposit('2026-01-10T10:00:00Z', { 50: 2 }),
      deposit('2026-01-11T10:00:00Z', { 50: 2 }),
    ],
    'El 3 dic 2025 tampoco cuadraba. Desde entonces hay 2 ingresos. ¿Olvidaste anotar algo?',
  ],
  [
    'a match and two out, with one in before it',
    [
      START,
      deposit('02', { 50: 1 }),
      count('03', { 50: 6 }),
      withdrawal('10', { 50: 1 }),
      withdrawal('18', { 50: 1 }),
    ],
    'El 3 dic cuadraba. Desde entonces hay 2 retiradas. ¿Olvidaste anotar algo?',
  ],
  [
    'a start and nothing',
    [count('03', { 50: 5 })],
    'El 3 dic fue el primer recuento. Desde entonces no hay nada anotado. ¿Olvidaste anotar algo?',
  ],
  [
    'old rows and no count',
    OLD,
    'Es el primer recuento con billetes. Si acabas de sacar los de menos de 50 €, puede ser eso.',
  ],
])('what happened since %s', (_name, stored, text) => {
  expect(since(...stored)).toBe(text);
});

it('writes a day with its month, and the year only when it is another one', () => {
  expect(dayText('2026-12-03T10:00:00.000Z', NOW, ZONE)).toBe('3 dic');
  expect(dayText('2025-12-03T10:00:00.000Z', NOW, ZONE)).toBe('3 dic 2025');
  // An old row has no time, so its day is the same in every zone.
  expect(dayText('2026-12-18T00:00:00.000Z', NOW, 'America/New_York')).toBe(
    '18 dic',
  );
  // 1 January at 00:30 in Madrid.
  expect(dayText('2025-12-31T23:30:00.000Z', NOW, ZONE)).toBe('1 ene');
});
