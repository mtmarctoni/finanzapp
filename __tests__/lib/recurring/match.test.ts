import type { CountedEntry } from '@/lib/entries/payments';
import {
  fitsDueDate,
  matchEntries,
  proposedStored,
  type EntryToMatch,
  type PaymentToMatch,
} from '@/lib/recurring/match';

const TO = '2027-02-28';

/** 25 € into crypto, every month from 12 January. */
function cripto(more: Partial<PaymentToMatch> = {}): PaymentToMatch {
  return {
    id: 'cripto',
    name: 'Cripto',
    accion: 'Inversión',
    plataforma_pago: 'Banco',
    detalle1: 'Plan mensual',
    detalle2: 'Kraken',
    amount: 25,
    plan_total: null,
    refused_entries: [],
    lines: [],
    active: true,
    every_n: 1,
    unit: 'month',
    first_dates: ['2027-01-12'],
    starts_on: null,
    ends_on: null,
    ...more,
  };
}

/** An entry of that payment, with the same amount and no other sign. */
function entry(dia: string, more: Partial<EntryToMatch> = {}): EntryToMatch {
  return {
    id: `e-${dia}`,
    dia,
    que: 'Cripto',
    accion: 'Inversión',
    plataforma_pago: 'Banco',
    detalle1: null,
    detalle2: null,
    cantidad: 25,
    ...more,
  };
}

/** What is found, as "payment, due date, entry", in the order of the days. */
function found(
  payments: PaymentToMatch[],
  entries: EntryToMatch[],
  counted = new Map<string, CountedEntry[]>(),
  to = TO,
): string[] {
  return matchEntries(payments, entries, counted, to)
    .map((one) => `${one.record_id} ${one.due_date} ${one.entry_id}`)
    .toSorted();
}

describe('fitsDueDate', () => {
  it.each([
    ['10 days before', '2027-01-02', true],
    ['11 days before', '2027-01-01', false],
    ['14 days after', '2027-01-26', true],
    ['15 days after', '2027-01-27', false],
  ])('%s', (_name, dia, fits) => {
    expect(fitsDueDate(cripto(), '2027-01-12', dia)).toBe(fits);
  });

  it('compares with the saved due date after the date changed', () => {
    const moved = cripto({
      first_dates: ['2027-02-22'],
      lines: [{ due_date: '2027-01-20', entry_id: 'saved' }],
    });
    // 22 January is no due date: the payment came on the 20th at that time.
    expect(fitsDueDate(moved, '2027-01-20', '2027-01-22')).toBe(true);
  });

  it('leaves a day to the due date that is nearer, also a skipped one', () => {
    const payment = cripto({
      first_dates: ['2027-01-25'],
      lines: [{ due_date: '2027-01-12', entry_id: null }],
    });
    expect(fitsDueDate(payment, '2027-01-25', '2027-01-16')).toBe(false);
    expect(fitsDueDate(payment, '2027-01-12', '2027-01-16')).toBe(true);
  });
});

describe('proposedStored', () => {
  it('is the amount without a total', () => {
    expect(proposedStored(cripto({ amount: 6.255 }), [], 'e')).toBe(6.255);
  });

  it('is never under 0', () => {
    const paid = [{ id: 'a', dia: '2026-12-12', whole: 120 }];
    expect(proposedStored(cripto({ plan_total: 100 }), paid, 'e')).toBe(0);
  });

  it('leaves no rest of a part of a cent', () => {
    const plan = cripto({ amount: 0.1, plan_total: 0.3 });
    const paid = [
      { id: 'a', dia: '2026-11-12', whole: 0.1 },
      { id: 'b', dia: '2026-12-12', whole: 0.15 },
    ];
    expect(proposedStored(plan, paid, 'e')).toBe(0.05);
  });

  it('is the half of what a shared plan leaves', () => {
    const shared = cripto({
      accion: 'Gasto',
      plataforma_pago: 'Joyntlanda',
      amount: 50,
      plan_total: 130,
    });
    const paid = [{ id: 'a', dia: '2026-12-12', whole: 100 }];
    expect(proposedStored(shared, paid, 'e')).toBe(15);
  });
});

describe('matchEntries', () => {
  const ON_12 = ['cripto 2027-01-12 e-2027-01-12'];

  it.each([
    ['Nota', { detalle1: 'plan mensual', cantidad: 30 }],
    ['Comercio', { detalle2: 'Kraken', cantidad: 30 }],
    ['amount', {}],
  ])('takes the same %s alone as a sign', (_name, more) => {
    expect(found([cripto()], [entry('2027-01-12', more)])).toEqual(ON_12);
  });

  it('takes no entry without a sign', () => {
    const payment = cripto({ detalle1: '', detalle2: '' });
    expect(
      found(
        [payment],
        [
          entry('2027-01-12', { cantidad: 30, detalle1: '', detalle2: ' ' }),
          entry('2027-02-12', { cantidad: 30 }),
        ],
      ),
    ).toEqual([]);
  });

  it('never takes an amount of 0 € as a sign', () => {
    expect(
      found(
        [cripto({ plan_total: 100 })],
        [entry('2027-01-12', { cantidad: 0 })],
        new Map([['cripto', [{ id: 'a', dia: '2026-12-12', whole: 100 }]]]),
      ),
    ).toEqual([]);
  });

  it('ignores capital letters, accents and outer spaces', () => {
    const typed = entry('2027-01-12', {
      que: 'CRÍPTO ',
      detalle2: 'kraken',
      cantidad: 30,
    });
    expect(found([cripto()], [typed])).toEqual(ON_12);
  });

  it('takes no entry of another kind, and no refused one', () => {
    expect(
      found([cripto()], [entry('2027-01-12', { accion: 'Gasto' })]),
    ).toEqual([]);
    expect(
      found(
        [cripto({ refused_entries: ['e-2027-01-12'] })],
        [entry('2027-01-12')],
      ),
    ).toEqual([]);
  });

  it('prefers more signs to a nearer day', () => {
    expect(
      found(
        [cripto()],
        [entry('2027-01-12'), entry('2027-01-15', { detalle2: 'Kraken' })],
      ),
    ).toEqual(['cripto 2027-01-12 e-2027-01-15']);
  });

  it('finds each week, over the end of the month', () => {
    const mondays = cripto({ unit: 'week', first_dates: ['2027-01-04'] });
    expect(
      found(
        [mondays],
        ['2027-01-04', '2027-01-12', '2027-01-25', '2027-02-01'].map((dia) =>
          entry(dia),
        ),
      ),
    ).toEqual([
      'cripto 2027-01-04 e-2027-01-04',
      'cripto 2027-01-11 e-2027-01-12',
      'cripto 2027-01-25 e-2027-01-25',
      'cripto 2027-02-01 e-2027-02-01',
    ]);
  });

  it('does not take an entry of the week before the payment starts', () => {
    const fridays = cripto({ unit: 'week', first_dates: ['2027-01-15'] });
    expect(found([fridays], [entry('2027-01-08')])).toEqual([]);
  });

  it('gives an entry to the nearer of two payments with one name', () => {
    const payments = [
      cripto({ id: 'on-25', first_dates: ['2027-01-25'] }),
      cripto({ id: 'on-1', first_dates: ['2027-01-01'] }),
    ];
    expect(found(payments, [entry('2027-02-01')])).toEqual([
      'on-1 2027-02-01 e-2027-02-01',
    ]);
  });

  it('leaves an entry of December to the payment of December', () => {
    const payments = [
      cripto({ id: 'on-28', first_dates: ['2027-01-28'] }),
      cripto({ id: 'on-3', first_dates: ['2027-01-03'] }),
    ];
    expect(found(payments, [entry('2026-12-28')])).toEqual([]);
  });

  it('gives an entry between two due dates to the earlier one that is open', () => {
    const twice = cripto({ first_dates: ['2027-01-02', '2027-01-16'] });
    const between = [entry('2027-01-09')];
    expect(found([twice], between)).toEqual(['cripto 2027-01-02 e-2027-01-09']);
    const saved = {
      ...twice,
      lines: [{ due_date: '2027-01-02', entry_id: 'saved' }],
    };
    expect(found([saved], between)).toEqual(['cripto 2027-01-16 e-2027-01-09']);
  });

  it('finds the last part of a plan by its own amount', () => {
    const plan = cripto({
      amount: 100,
      plan_total: 250,
      first_dates: ['2027-01-07'],
      lines: [
        { due_date: '2027-01-07', entry_id: 'a' },
        { due_date: '2027-02-07', entry_id: 'b' },
      ],
    });
    const paid = [
      { id: 'a', dia: '2027-01-07', whole: 100 },
      { id: 'b', dia: '2027-02-07', whole: 100 },
    ];
    // The third one counts already by its name, and must not count against itself.
    const last = (cantidad: number) => ({
      entries: [entry('2027-03-08', { cantidad })],
      counted: new Map([
        ['cripto', [...paid, { id: 'e-2027-03-08', dia: '', whole: cantidad }]],
      ]),
    });
    const fifty = last(50);
    expect(found([plan], fifty.entries, fifty.counted, '2027-03-31')).toEqual([
      'cripto 2027-03-07 e-2027-03-08',
    ]);
    // 300 are left: the next part is 100, and 80 is another amount.
    const eighty = last(80);
    expect(
      found(
        [{ ...plan, plan_total: 500 }],
        eighty.entries,
        eighty.counted,
        '2027-03-31',
      ),
    ).toEqual([]);
  });

  it('takes a half that was rounded to cents, and no other', () => {
    const shared = cripto({
      accion: 'Gasto',
      plataforma_pago: 'Joyntlanda',
      amount: 6.255,
    });
    const on = (dia: string, cantidad: number) =>
      entry(dia, { accion: 'Gasto', plataforma_pago: 'Joyntlanda', cantidad });
    expect(
      found([shared], [on('2027-01-12', 6.26), on('2027-02-12', 6.27)]),
    ).toEqual(ON_12);
  });

  it('finds nothing for a paused payment', () => {
    expect(found([cripto({ active: false })], [entry('2027-01-12')])).toEqual(
      [],
    );
  });

  it('uses each entry and each due date once, in any order', () => {
    // Two payments that are the same in everything but the id.
    const payments = [cripto({ id: 'a' }), cripto({ id: 'b' })];
    const entries = ['x', 'y', 'z'].map((id) => entry('2027-01-12', { id }));
    const answer = ['a 2027-01-12 x', 'b 2027-01-12 y'];
    expect(found(payments, entries)).toEqual(answer);
    expect(found(payments.toReversed(), entries.toReversed())).toEqual(answer);
  });
});
