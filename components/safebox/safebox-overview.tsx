import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Scale,
} from 'lucide-react';

import { Money } from '@/components/dashboard/money';
import { formTimeZone } from '@/components/entry-date';
import { Button } from '@/components/ui/button';
import { useNow } from '@/hooks/use-now';
import { BILL_VALUES } from '@/lib/safebox/bills';
import { countResult } from '@/lib/safebox/replay';
import type { Bills, SafeboxState } from '@/types/finance';

import { Concealed } from './concealed';
import { openSafeboxForm } from './safebox-form-sheet';
import { statusText } from './words';

const ACTION = 'h-16 flex-col gap-1 px-2 text-[13px]';

/** What should be there, and the first count until there is one. */
export function SafeboxOverview({
  state: { amount, bills, rows },
  shown,
  onCount,
}: {
  state: SafeboxState;
  shown: boolean;
  onCount: () => void;
}): React.JSX.Element {
  const now = useNow();
  const lastCount = rows.find((row) => row.movementType === 'count');
  const result = lastCount && countResult(lastCount);

  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <section
          aria-label="Efectivo de la caja"
          className="rounded-[20px] border border-hairline bg-surface p-5"
        >
          <p className="text-[13px] font-medium text-subtle">Debería haber</p>
          <p className="display-num mt-3 text-[44px] font-semibold md:text-[56px]">
            {shown ? (
              <Money
                amount={amount}
                className="tracking-[inherit]"
                tailClassName="text-[26px] font-medium text-faint md:text-[32px]"
              />
            ) : (
              <Concealed dots={5} />
            )}
          </p>
          <p className="mt-2.5 flex items-center gap-1.5 text-[13px] text-subtle">
            {result === 'match' && (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-positive" />
            )}
            {result === 'differs' && (
              <AlertTriangle className="h-4 w-4 shrink-0 text-negative" />
            )}
            {statusText(rows, now, formTimeZone())}
          </p>

          <div className="mt-5 grid grid-cols-3 gap-2">
            <Button
              className={ACTION}
              onClick={() => openSafeboxForm('deposit')}
            >
              <ArrowDownToLine />
              Ingresar
            </Button>
            <Button
              variant="secondary"
              className={ACTION}
              onClick={() => openSafeboxForm('withdrawal')}
            >
              <ArrowUpFromLine />
              Retirar
            </Button>
            <Button variant="secondary" className={ACTION} onClick={onCount}>
              <Scale />
              Contar
            </Button>
          </div>
        </section>
      )}

      {bills ? (
        <BillTiles bills={bills} shown={shown} />
      ) : (
        <FirstCount onCount={onCount} />
      )}
    </div>
  );
}

function BillTiles({ bills, shown }: { bills: Bills; shown: boolean }) {
  return (
    <dl aria-label="Billetes" className="grid grid-cols-4 gap-2 md:gap-3">
      {BILL_VALUES.map((value) => (
        <div
          key={value}
          className="rounded-[16px] border border-hairline bg-surface px-3 py-2.5 md:rounded-[20px] md:p-4"
        >
          <dt className="text-[13px] font-medium text-subtle">{value} €</dt>
          <dd className="num mt-1 whitespace-nowrap text-[17px] font-semibold">
            {shown ? `× ${bills[value]}` : <Concealed dots={2} />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The bills are known from the first count on. */
function FirstCount({ onCount }: { onCount: () => void }) {
  return (
    <section className="flex flex-col items-center rounded-[20px] border border-hairline bg-surface px-6 py-10 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-[14px] bg-surface-3 text-subtle">
        <Scale className="h-5 w-5" />
      </span>
      <h2 className="mt-4 text-[17px] font-semibold tracking-[-0.02em]">
        Cuenta los billetes una vez
      </h2>
      <p className="mt-1.5 max-w-xs text-[14px] leading-snug text-subtle">
        Saca antes los billetes de menos de 50 €. Después de este recuento, la
        app sabe cuántos hay de cada valor.
      </p>
      <Button className="mt-5" onClick={onCount}>
        <Scale />
        Contar ahora
      </Button>
    </section>
  );
}
