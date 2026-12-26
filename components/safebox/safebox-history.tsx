import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Package,
  Scale,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';

import { Money } from '@/components/dashboard/money';
import { formTimeZone } from '@/components/entry-date';
import { Button } from '@/components/ui/button';
import { useNow } from '@/hooks/use-now';
import { deleteSafeboxMovement, SafeboxRequestError } from '@/lib/safebox-data';
import { countResult } from '@/lib/safebox/replay';
import { cn } from '@/lib/utils';
import type { SafeboxRow } from '@/types/finance';

import { Concealed } from './concealed';
import { billsText, dayText, differenceText } from './words';

const KINDS: Record<
  SafeboxRow['movementType'],
  { label: string; icon: typeof Package; tileClass: string }
> = {
  deposit: {
    label: 'Ingreso',
    icon: ArrowDownToLine,
    tileClass: 'bg-positive/15 text-positive',
  },
  withdrawal: {
    label: 'Retirada',
    icon: ArrowUpFromLine,
    tileClass: 'bg-surface-3 text-subtle',
  },
  count: {
    label: 'Recuento',
    icon: Scale,
    tileClass: 'bg-invest/15 text-invest',
  },
  opening: {
    label: 'Saldo inicial',
    icon: Package,
    tileClass: 'bg-surface-3 text-subtle',
  },
  adjustment: {
    label: 'Ajuste de recuento',
    icon: Scale,
    tileClass: 'bg-invest/15 text-invest',
  },
};

/** Every row, newest first. */
export function SafeboxHistory({
  rows,
  shown,
  onDeleted,
}: {
  rows: SafeboxRow[];
  shown: boolean;
  onDeleted: () => void;
}): React.JSX.Element {
  return (
    <section aria-label="Historial de movimientos" className="space-y-3">
      <h2 className="px-1 text-[17px] font-semibold tracking-[-0.02em]">
        Historial
      </h2>
      <ul className="rounded-[20px] border border-hairline bg-surface px-4">
        {rows.map((row) => (
          <HistoryRow
            key={row.id}
            row={row}
            shown={shown}
            onDeleted={onDeleted}
          />
        ))}
      </ul>
    </section>
  );
}

function HistoryRow({
  row,
  shown,
  onDeleted,
}: {
  row: SafeboxRow;
  shown: boolean;
  onDeleted: () => void;
}) {
  const { label, icon: Icon, tileClass } = KINDS[row.movementType];
  const day = dayText(row.movementDate, useNow(), formTimeZone());
  const bills = shown && row.bills ? billsText(row.bills) : '';
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDelete = async () => {
    if (!confirm('¿Eliminar este movimiento de la caja?')) return;
    setIsDeleting(true);
    try {
      await deleteSafeboxMovement(row.id);
      onDeleted();
    } catch (error) {
      alert(
        error instanceof SafeboxRequestError
          ? error.message
          : 'No se pudo eliminar el movimiento.',
      );
      setIsDeleting(false);
    }
  };

  return (
    <li className="flex min-h-16 items-center gap-3 border-t border-hairline py-3 first:border-t-0">
      <span
        aria-hidden
        className={cn(
          'grid h-10 w-10 shrink-0 place-items-center rounded-xl',
          tileClass,
        )}
      >
        <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
      </span>

      <div className="min-w-0 flex-1 text-[13px] text-subtle">
        <p className="text-[15px] font-semibold text-foreground">{label}</p>
        <p>
          {bills && `${bills} `}
          <span className="whitespace-nowrap">{bills ? `· ${day}` : day}</span>
        </p>
        {shown && row.difference && countResult(row) === 'differs' && (
          <p className="text-negative">{differenceText(row.difference)}</p>
        )}
        {shown && row.note && <p className="break-words">{row.note}</p>}
      </div>

      <div className="shrink-0 text-right">
        <Outcome row={row} shown={shown} />
      </div>

      <Button
        variant="ghost"
        size="icon"
        onClick={handleDelete}
        disabled={isDeleting}
        aria-label={`Eliminar ${label.toLowerCase()} del ${day}`}
        className="-mr-2 h-9 w-9 text-faint hover:text-negative"
      >
        <Trash2 />
      </Button>
    </li>
  );
}

/** The right side of a row: what a movement changed, or if a count matched. */
function Outcome({ row, shown }: { row: SafeboxRow; shown: boolean }) {
  const main = 'num block text-[15px] font-semibold';
  const small = 'num block text-[12px] text-faint';

  if (row.movementType === 'count') {
    const result = countResult(row);
    if (result === 'start') {
      return (
        <span className={main}>
          {shown ? <Money amount={row.amount} /> : <Concealed dots={4} />}
        </span>
      );
    }
    return (
      <>
        <span
          className={cn(
            main,
            result === 'match' ? 'text-positive' : 'text-negative',
          )}
        >
          {result === 'match' ? 'Cuadra' : 'No cuadra'}
        </span>
        {shown && (
          <span className={small}>
            <Money amount={row.amount} />
          </span>
        )}
      </>
    );
  }

  // An old adjustment has its own sign.
  const change = row.movementType === 'withdrawal' ? -row.amount : row.amount;
  if (!shown) {
    return (
      <span className={main}>
        <Concealed dots={4} />
      </span>
    );
  }
  return (
    <>
      <span className={cn(main, change > 0 && 'text-positive')}>
        <Money amount={change} signed />
      </span>
      <span className={small}>
        Quedan <Money amount={row.balanceAfter} />
      </span>
    </>
  );
}
