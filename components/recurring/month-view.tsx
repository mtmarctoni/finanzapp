'use client';

import { AlertTriangle, ChevronLeft, ChevronRight, Repeat } from 'lucide-react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { bringIntoView } from '@/components/bring-into-view';
import { MonthRows, TICK } from '@/components/recurring/month-rows';
import { PaymentFormDialog } from '@/components/recurring/payment-form-dialog';
import { RecurringHeader } from '@/components/recurring/recurring-header';
import {
  type MonthState,
  payments,
  useMonth,
} from '@/components/recurring/use-month';
import { GoLink, useGoTo } from '@/components/shortcuts/page-change';
import { SaveHint } from '@/components/shortcuts/save-hint';
import { RecordListSkeleton } from '@/components/table-skeleton';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { notifyEntriesChanged } from '@/hooks/use-entries-changed';
import { INVALID_AMOUNT } from '@/lib/entries/amount';
import { FIRST_DAY } from '@/lib/recurring/rhythm';
import { monthSums, rowKey, shiftMonth } from '@/lib/recurring/sums';
import { monthName, monthTitle } from '@/lib/recurring/words';
import { cn, formatCurrency } from '@/lib/utils';
import type { Month, MonthRow, PaymentRecord } from '@/types/recurring';

const WHOLE_EUROS = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
  useGrouping: 'always',
});

const monthHref = (mes: string) => `/recurring?mes=${mes}`;

/** Mes: what comes in a month, what is left of it, and one press to save it. */
export function MonthView({
  mes,
  last,
}: {
  mes: string;
  /** The last month that opens: 60 months after the one of today. */
  last: string;
}): React.JSX.Element {
  const state = useMonth(mes);
  const { month } = state;
  /** The payment in the form. Null: a new one. */
  const [editing, setEditing] = useState<PaymentRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const openForm = (payment: PaymentRecord | null) => {
    setEditing(payment);
    setFormOpen(true);
  };
  const openPayment = (id: string) => {
    const payment = month?.payments.find((one) => one.id === id);
    if (payment) openForm(payment);
  };

  return (
    <>
      <RecurringHeader onNew={() => openForm(null)} />
      {/* The name is that of the rows on screen, also while the next month loads. */}
      <MonthNav mes={mes} shown={month?.mes ?? mes} last={last} />

      {month && (
        <div aria-busy={state.busy || undefined} className="space-y-6">
          <Sums month={month} state={state} />
          <Notices month={month} onOpenPayment={openPayment} />
          <MonthList month={month} state={state} onOpenPayment={openPayment} />
        </div>
      )}
      {!month && !state.failed && <RecordListSkeleton />}
      {state.failed && (
        <LoadError loading={state.busy} onRetry={state.reload} />
      )}

      <PaymentFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        payment={editing}
        onSaved={notifyEntriesChanged}
      />
    </>
  );
}

function MonthNav({
  mes,
  shown,
  last,
}: {
  mes: string;
  shown: string;
  last: string;
}) {
  const goTo = useGoTo();
  const button =
    'grid h-11 w-11 place-items-center rounded-full bg-surface-2 text-foreground transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 md:h-9 md:w-9 [&_svg]:h-4 [&_svg]:w-4';
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          tabIndex={0} // Safari skips a button without it.
          data-shortcut="page-prev"
          aria-label="Mes anterior"
          disabled={mes <= FIRST_DAY.slice(0, 7)}
          onClick={() => goTo(monthHref(shiftMonth(mes, -1)))}
          className={button}
        >
          <ChevronLeft />
        </button>
        <h2
          aria-live="polite"
          className="min-w-[150px] text-center text-[17px] font-semibold tracking-[-0.02em]"
        >
          {monthTitle(shown)}
        </h2>
        <button
          type="button"
          tabIndex={0} // Safari skips a button without it.
          data-shortcut="page-next"
          aria-label="Mes siguiente"
          disabled={mes >= last}
          onClick={() => goTo(monthHref(shiftMonth(mes, 1)))}
          className={button}
        >
          <ChevronRight />
        </button>
      </div>
      <p className="px-1 text-[13px] text-faint">Solo tus pagos recurrentes</p>
    </div>
  );
}

function Sums({ month, state }: { month: Month; state: MonthState }) {
  const { ingresos, gastos, ahorro, inversion, libre } = monthSums(
    month.rows,
    state.typed,
  );
  const sums = [
    { label: 'Ingresos', value: ingresos },
    { label: '− Gastos', value: gastos },
    { label: '= Ahorro', value: ahorro, result: true },
    { label: '− Inversión', value: inversion },
    { label: '= Libre', value: libre, result: true },
  ];
  return (
    <dl className="rounded-[20px] border border-hairline bg-surface px-4 md:grid md:grid-cols-5 md:px-0 md:py-4">
      {sums.map(({ label, value, result }) => {
        // Without the 0 a small minus would read "-0 €".
        const euros = Math.round(value) || 0;
        return (
          <div
            key={label}
            className="flex min-h-11 items-center justify-between gap-3 border-t border-hairline first:border-t-0 md:block md:border-l md:border-t-0 md:px-4 md:first:border-l-0"
          >
            <dt
              className={cn(
                'text-[13px]',
                result ? 'font-semibold text-foreground' : 'text-subtle',
              )}
            >
              {label}
            </dt>
            <dd
              className={cn(
                'num text-[17px] font-semibold md:mt-1 md:text-[20px]',
                euros < 0 && 'text-negative',
              )}
            >
              {WHOLE_EUROS.format(euros)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** What is open in the month before, and what is in no sum. */
function Notices({
  month: { before, payments: all },
  onOpenPayment,
}: {
  month: Month;
  onOpenPayment: (id: string) => void;
}) {
  const undated = all.filter((p) => p.active && p.first_dates.length === 0);
  if (!before && undated.length === 0) return null;
  const box =
    'rounded-2xl border border-hairline bg-surface px-4 py-3 text-[13px]';
  const link =
    'rounded-sm font-semibold underline decoration-faint underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  return (
    <div className="space-y-2">
      {before && (
        <p className={box}>
          <GoLink
            href={monthHref(before.mes)}
            tabIndex={0} // Safari skips a link without it.
            className={link}
          >
            {beforeWords(before)}
          </GoLink>
        </p>
      )}
      {undated.length > 0 && (
        <p className={cn(box, 'text-subtle')}>
          Sin fecha, y en ninguna suma:{' '}
          {undated.map(({ id, name }, index) => (
            <span key={id}>
              {index > 0 && ', '}
              <button
                type="button"
                tabIndex={0} // Safari skips a button without it.
                onClick={() => onOpenPayment(id)}
                className={cn(link, 'text-foreground')}
              >
                {name}
              </button>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function beforeWords({
  mes,
  missing,
  unconfirmed,
}: NonNullable<Month['before']>): string {
  return missing > 0
    ? `En ${monthName(mes)} ${missing === 1 ? 'falta' : 'faltan'} ${payments(missing)}`
    : `En ${monthName(mes)} ${unconfirmed === 1 ? 'queda' : 'quedan'} ${payments(unconfirmed)} por confirmar`;
}

interface ListProps {
  month: Month;
  state: MonthState;
  onOpenPayment: (id: string) => void;
}

/** Both groups, and the button between them. */
function MonthList({ month, state, onOpenPayment }: ListProps) {
  const list = useRef<HTMLDivElement>(null);
  /** The row at which "Guardar" stopped. */
  const [stoppedAt, setStoppedAt] = useState<string | null>(null);
  const { begun, rows } = month;
  const name = monthName(month.mes);
  const open = rows.filter((row) => row.state === 'open');
  const done = rows.filter((row) => row.state !== 'open');
  const ticked = open.filter(state.isTicked);
  const found = rows.filter((row) => row.state === 'found').length;

  const isWrong = (row: MonthRow) => !(state.importeOf(row) > 0);
  const stopped = ticked.find(
    (row) => rowKey(row) === stoppedAt && isWrong(row),
  );
  const wrong = stopped
    ? {
        key: rowKey(stopped),
        text: Number.isNaN(state.importeOf(stopped))
          ? INVALID_AMOUNT
          : 'Escribe un importe mayor que 0.',
      }
    : null;

  const save = () => {
    const row = ticked.find(isWrong);
    if (!row) {
      setStoppedAt(null);
      void state.save(month);
      return;
    }
    // The sentence is there before the field that it describes gets the cursor.
    flushSync(() => setStoppedAt(rowKey(row)));
    const field = [
      ...(list.current?.querySelectorAll<HTMLElement>('[data-row]') ?? []),
    ].find((one) => one.dataset.row === rowKey(row));
    field?.focus();
  };

  if (rows.length === 0) {
    return (
      <Empty
        text={
          month.payments.length === 0
            ? 'Todavía no hay pagos recurrentes. Crea uno con «Nuevo», o abre un registro y pulsa «Se repite».'
            : `No hay pagos en ${name}.`
        }
      />
    );
  }

  const rowProps = { month, state, wrong, onOpenPayment };
  const sums = monthSums(ticked, state.typed);
  const doneCount = done.filter((row) => row.state !== 'skipped').length;
  return (
    <div ref={list} className="space-y-6">
      {!begun && (
        <p className="px-1 text-[15px] text-subtle">
          Lo que vendrá en {name}. Podrás guardarlo desde el 1 de {name}.
        </p>
      )}
      {begun && open.length === 0 && found === 0 && (
        <p className="px-1 text-[15px] text-subtle">Todo guardado en {name}.</p>
      )}

      {open.length > 0 && (
        <section aria-labelledby="month-open">
          <div
            className={cn(
              'flex items-center gap-3 px-1 pb-2',
              begun && 'pl-[17px]', // Above the tick boxes of the rows.
            )}
          >
            {begun && (
              <Checkbox
                aria-label="Marcar todos"
                checked={
                  ticked.length === open.length ||
                  (ticked.length > 0 && 'indeterminate')
                }
                onCheckedChange={() => {
                  if (!state.busy) {
                    state.setTicked(open, ticked.length < open.length);
                  }
                }}
                className={TICK}
              />
            )}
            <GroupTitle
              id="month-open"
              title={begun ? 'Por guardar' : 'Previstos'}
              count={open.length}
            />
          </div>
          <MonthRows rows={open} {...rowProps} />
        </section>
      )}

      {state.error && (
        <p
          key={state.error}
          ref={bringIntoView}
          role="alert"
          className="rounded-2xl border border-negative/30 bg-negative/10 px-4 py-3 text-[13px] text-negative"
        >
          {state.error}
        </p>
      )}

      {begun && (ticked.length > 0 || found > 0) && (
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <p className="num px-1 text-[13px] text-subtle">
            {ticked.length > 0
              ? `Entran ${formatCurrency(sums.ingresos)} y salen ${formatCurrency(sums.gastos + sums.inversion)}`
              : `${payments(found)} ya ${found === 1 ? 'estaba' : 'estaban'} en Registros`}
          </p>
          <Button data-shortcut="save" disabled={state.busy} onClick={save}>
            {ticked.length > 0
              ? `Guardar ${payments(ticked.length)}`
              : `Confirmar ${payments(found)}`}
            <SaveHint />
          </Button>
        </div>
      )}

      {done.length > 0 && (
        <section aria-labelledby="month-done">
          <div className="flex items-center px-1 pb-2">
            <GroupTitle id="month-done" title="Guardados" count={doneCount} />
          </div>
          <MonthRows rows={done} {...rowProps} />
        </section>
      )}
    </div>
  );
}

function GroupTitle({
  id,
  title,
  count,
}: {
  id: string;
  title: string;
  count: number;
}) {
  return (
    <div className="flex flex-1 items-baseline justify-between">
      <h3 id={id} className="text-[13px] font-semibold text-subtle">
        {title}
      </h3>
      <span className="num text-[13px] text-faint">{payments(count)}</span>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center rounded-[20px] border border-hairline bg-surface px-6 py-14 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-surface-2 text-subtle">
        <Repeat className="h-6 w-6" aria-hidden />
      </span>
      <p className="mt-5 max-w-[40ch] text-[15px] text-subtle">{text}</p>
    </div>
  );
}

function LoadError({
  loading,
  onRetry,
}: {
  loading: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-[20px] border border-hairline bg-surface px-6 py-10 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-[14px] bg-surface-3 text-subtle">
        <AlertTriangle className="h-5 w-5" />
      </span>
      <p className="text-[15px] text-subtle">No se ha podido cargar el mes.</p>
      <Button
        variant="secondary"
        size="sm"
        disabled={loading}
        onClick={onRetry}
      >
        Reintentar
      </Button>
    </div>
  );
}
