import { NO_BILLS } from '@/lib/safebox/bills';
import { CreateSafeboxMovementSchema } from '@/lib/safebox/validation';

const ID = '0b7f7a52-6a53-4c55-9d3e-2f7f0c1f8a11';
const BILLS = { 500: 0, 200: 1, 100: 0, 50: 2 };
const later = (ms: number) => new Date(Date.now() + ms).toISOString();

const parse = (input: unknown) =>
  CreateSafeboxMovementSchema.safeParse(JSON.parse(JSON.stringify(input)));

it.each([
  ['a withdrawal', { movementType: 'withdrawal', bills: BILLS }],
  [
    'a past day',
    {
      movementType: 'deposit',
      bills: BILLS,
      movementDate: '2026-12-01T11:00:00.000Z',
    },
  ],
  ['a count of an empty box', { movementType: 'count', bills: NO_BILLS }],
  [
    '999 bills of each value',
    { movementType: 'count', bills: { 500: 999, 200: 999, 100: 999, 50: 999 } },
  ],
  [
    'a movement without a note',
    { movementType: 'deposit', bills: BILLS, note: null },
  ],
])('takes %s, also after a trip through JSON', (_name, content) => {
  const input = { id: ID, ...content };
  expect(parse(input).data).toEqual(input);
});

it.each([
  ['a movement without an id', 'id', { id: undefined }],
  ['an id that the table cannot hold', 'id', { id: 'm-1' }],
  ['a deposit of nothing', 'bills', { bills: NO_BILLS }],
  ['three of four values', 'bills', { bills: { 500: 0, 200: 1, 100: 0 } }],
  ['a bill of 20 €', 'bills', { bills: { ...BILLS, 20: 1 } }],
  ['half a bill', 'bills', { bills: { ...BILLS, 50: 0.5 } }],
  ['1000 bills', 'bills', { bills: { ...BILLS, 50: 1000 } }],
  ['-1 bill', 'bills', { bills: { ...BILLS, 50: -1 } }],
  ['tomorrow', 'movementDate', { movementDate: later(86_400_000) }],
  ['a minute from now', 'movementDate', { movementDate: later(60_000) }],
  ['a day without a time', 'movementDate', { movementDate: '2026-12-01' }],
  [
    'a count with a date',
    'movementDate',
    { movementType: 'count', movementDate: '2026-12-01T11:00:00.000Z' },
  ],
  ['a note of 256 characters', 'note', { note: 'x'.repeat(256) }],
  ['the old kind', 'movementType', { movementType: 'adjustment' }],
  [
    'the old form',
    'bills',
    { bills: undefined, amount: 50, movementDate: '2026-12-01T00:00:00.000Z' },
  ],
])('refuses %s', (_name, field, change) => {
  const result = parse({
    id: ID,
    movementType: 'deposit',
    bills: BILLS,
    ...change,
  });
  const fields = result.error?.issues.map((issue) => issue.path[0]);
  expect(new Set(fields)).toEqual(new Set([field]));
});

it('drops the spaces around a note', () => {
  const input = {
    id: ID,
    movementType: 'deposit',
    bills: BILLS,
    note: '  cajero ',
  };
  expect(parse(input).data?.note).toBe('cajero');
});
