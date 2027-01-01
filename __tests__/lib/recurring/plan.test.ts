import { planPayments } from '@/lib/recurring/plan';

it('ends a plan with the rest', () => {
  expect(
    planPayments(
      ['2027-01-07', '2027-02-07', '2027-03-07', '2027-04-07'],
      100,
      250,
    ),
  ).toEqual([
    { due_date: '2027-01-07', importe: 100 },
    { due_date: '2027-02-07', importe: 100 },
    { due_date: '2027-03-07', importe: 50 },
  ]);
});

it('has nothing to pay when the plan is paid', () => {
  expect(planPayments(['2027-01-07'], 100, 0)).toEqual([]);
  expect(planPayments(['2027-01-07'], 100, -20)).toEqual([]);
});

it('leaves no rest of a part of a cent', () => {
  // 0.3 - 0.1 - 0.1 is not 0.1 for a computer.
  const days = ['2027-01-07', '2027-02-07', '2027-03-07', '2027-04-07'];
  expect(planPayments(days, 0.1, 0.3).map((part) => part.importe)).toEqual([
    0.1, 0.1, 0.1,
  ]);
});
