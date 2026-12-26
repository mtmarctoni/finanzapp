'use client';

import { Minus, Plus } from 'lucide-react';

import { Money } from '@/components/dashboard/money';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  BILL_VALUES,
  type BillValue,
  billsTotal,
  MAX_BILLS,
} from '@/lib/safebox/bills';
import type { Bills } from '@/types/finance';

/** One line per value: minus, a number, plus. Below them, the total. */
export function BillsInput({
  value,
  onChange,
  firstRef,
}: {
  value: Bills;
  onChange: (bills: Bills) => void;
  /** The field for 500 €, for the cursor after a mistake. */
  firstRef?: React.Ref<HTMLInputElement>;
}): React.JSX.Element {
  const set = (bill: BillValue, count: number) => {
    if (count < 0 || count > MAX_BILLS) return;
    onChange({ ...value, [bill]: count });
  };
  const step = (bill: BillValue, by: 1 | -1) => set(bill, value[bill] + by);

  return (
    <div role="group" aria-label="Billetes" className="space-y-2">
      {BILL_VALUES.map((bill, index) => (
        <div key={bill} className="flex items-center gap-2">
          <span className="num flex-1 text-[17px] font-semibold">{bill} €</span>
          <Button
            type="button"
            variant="secondary"
            size="icon"
            tabIndex={-1}
            aria-label={`Un billete de ${bill} € menos`}
            onClick={() => step(bill, -1)}
          >
            <Minus />
          </Button>
          <Input
            ref={index === 0 ? firstRef : undefined}
            data-first-field={index === 0 ? '' : undefined}
            aria-label={`Billetes de ${bill} €`}
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            value={value[bill] === 0 ? '' : value[bill]}
            onChange={(event) => {
              // All or nothing: a part of "1250" would be another number.
              const text = event.target.value;
              if (/^\d{0,3}$/.test(text)) set(bill, Number(text));
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
              event.preventDefault();
              step(bill, event.key === 'ArrowUp' ? 1 : -1);
            }}
            className="num w-14 px-0 text-center text-[17px] font-semibold md:text-[17px]"
          />
          <Button
            type="button"
            variant="secondary"
            size="icon"
            tabIndex={-1}
            aria-label={`Un billete de ${bill} € más`}
            onClick={() => step(bill, 1)}
          >
            <Plus />
          </Button>
        </div>
      ))}
      <p className="flex items-baseline justify-between border-t border-hairline pt-3">
        <span className="text-[14px] font-medium text-subtle">Total</span>
        <Money
          amount={billsTotal(value)}
          className="text-[24px] font-semibold"
          tailClassName="text-[0.7em]"
        />
      </p>
    </div>
  );
}
