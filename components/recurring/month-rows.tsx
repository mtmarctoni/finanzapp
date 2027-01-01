import { Check } from 'lucide-react';
import { Fragment } from 'react';

import { RecordAmount } from '@/components/records/record-amount';
import type { MonthState } from '@/components/recurring/use-month';
import { useGoTo } from '@/components/shortcuts/page-change';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { euroInput } from '@/lib/entries/amount';
import { editHref } from '@/lib/entries/edit-link';
import { toCents } from '@/lib/entries/payment-label';
import { rowKey } from '@/lib/recurring/sums';
import { monthName, shortDay } from '@/lib/recurring/words';
import { cn, formatCurrency, halfOf } from '@/lib/utils';
import type { Month, MonthRow } from '@/types/recurring';

/** "1.100,00", as the field shows an amount that was not touched. */
const IN_FIELD = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: 'always',
});

interface RowsProps {
  month: Month;
  state: MonthState;
  rows: readonly MonthRow[];
  /** Why "Guardar" stopped, and at which row. */
  wrong: { key: string; text: string } | null;
  onOpenPayment: (id: string) => void;
}

/** The rows of one group. They stand in no form: there, letters are no keys. */
export function MonthRows({ rows, ...props }: RowsProps) {
  return (
    <ul className="overflow-hidden rounded-[20px] border border-hairline bg-surface">
      {rows.map((row) => (
        <Row key={rowKey(row)} row={row} {...props} />
      ))}
    </ul>
  );
}

function Row({
  row,
  month,
  state,
  wrong,
  onOpenPayment,
}: Omit<RowsProps, 'rows'> & { row: MonthRow }) {
  const goTo = useGoTo();
  const { entry } = row;
  const isOpen = row.state === 'open';
  const canSave = isOpen && month.begun;
  /** A tick box or a ✓. A row that is still to come has neither. */
  const hasMark = !isOpen || month.begun;
  const ticked = state.isTicked(row);
  const label = `${row.name}, ${Number(row.due_date.slice(8))} de ${monthName(row.due_date)}`;
  const error = wrong?.key === rowKey(row) ? wrong.text : null;
  const errorId = `importe-${row.record_id}-${row.due_date}`;

  const toggle = () => {
    if (!state.busy) state.setTicked([row], !ticked);
  };

  /** Firefox presses a button when Espacio comes up, so both must stop. */
  const onSpace = (event: React.KeyboardEvent) => {
    if (event.key !== ' ') return;
    event.preventDefault();
    if (event.type === 'keydown' && !event.repeat && canSave) toggle();
  };

  return (
    <li
      data-shortcut-row
      className={cn(
        'grid items-center gap-x-3 border-t border-hairline px-4 py-2.5 first:border-t-0 has-[:focus-visible]:bg-surface-2/50 max-md:scroll-mb-24',
        hasMark
          ? 'grid-cols-[20px_42px_minmax(0,1fr)_auto]'
          : 'grid-cols-[42px_minmax(0,1fr)_auto]',
      )}
    >
      {canSave && (
        <Checkbox
          checked={ticked}
          onCheckedChange={toggle}
          aria-label={`Guardar ${label}`}
          className={cn(TICK, 'row-span-2')}
        />
      )}
      {!isOpen && (
        <span className="row-span-2">
          {(row.state === 'found' || row.state === 'saved') && (
            <Check aria-hidden className="h-4 w-4 text-positive" />
          )}
        </span>
      )}
      <span className="num row-span-2 whitespace-nowrap text-[13px] text-subtle">
        {shortDay(row.due_date)}
      </span>
      {/* A button also for an entry: on a link, ⌘↵ opens a new tab. */}
      <button
        type="button"
        tabIndex={0} // Safari skips a button without it.
        data-shortcut="edit"
        onKeyDown={onSpace}
        onKeyUp={onSpace}
        onClick={() =>
          entry
            ? goTo(editHref(entry.id, `mes:${month.mes}`))
            : onOpenPayment(row.record_id)
        }
        className={cn(
          'min-w-0 max-w-full justify-self-start self-end break-words rounded-md text-left text-[15px] font-semibold leading-5 tracking-[-0.01em] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          row.state === 'skipped' && 'text-subtle',
        )}
      >
        {row.name}
      </button>

      <div className="row-span-2">
        {canSave ? (
          <AmountField
            row={row}
            state={state}
            label={`Importe de ${label}`}
            errorId={error ? errorId : undefined}
          />
        ) : (
          <RecordAmount
            accion={row.accion}
            amount={row.importe}
            className={cn(
              'justify-end text-[15px] font-semibold',
              row.state === 'skipped' && 'opacity-40',
            )}
          />
        )}
      </div>

      <p
        className={cn(
          'self-start break-words text-[13px] leading-[18px] text-subtle',
          hasMark ? 'col-start-3' : 'col-start-2',
        )}
      >
        <Parts row={row} month={month} state={state} ticked={ticked} />
      </p>
      {error && (
        <p
          id={errorId}
          className="col-span-full pt-1.5 text-right text-[13px] font-medium text-negative"
        >
          {error}
        </p>
      )}
    </li>
  );
}

/** A tick box of 20 px that a finger can hit. */
export const TICK =
  "relative h-5 w-5 rounded-md after:absolute after:-inset-3 after:content-['']";

/** `↓` and `↑`: to the amount of the next or the previous open row. */
function moveToAmount(event: React.KeyboardEvent<HTMLInputElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (
    !step ||
    event.shiftKey ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey
  ) {
    return;
  }
  event.preventDefault();
  const fields = [
    ...(event.currentTarget
      .closest('ul')
      ?.querySelectorAll<HTMLInputElement>('input[inputmode]') ?? []),
  ];
  const next = fields.at(
    Math.max(0, fields.indexOf(event.currentTarget) + step),
  );
  if (!next) return;
  next.focus({ preventScroll: true });
  next.select();
  next.closest('li')?.scrollIntoView({ block: 'nearest' });
}

function AmountField({
  row,
  state,
  label,
  errorId,
}: {
  row: MonthRow;
  state: MonthState;
  label: string;
  errorId?: string;
}) {
  const shown = state.textOf(row) ?? IN_FIELD.format(row.importe);
  return (
    <div className="flex items-center gap-1.5">
      {row.accion === 'Ingreso' && (
        <span aria-hidden className="text-[15px] font-semibold text-positive">
          +
        </span>
      )}
      <div className="relative">
        <Input
          {...euroInput(shown, (text) => state.setText(row, text))}
          data-row={rowKey(row)}
          readOnly={state.busy}
          aria-label={label}
          aria-invalid={errorId !== undefined}
          aria-describedby={errorId}
          onFocus={(event) => event.currentTarget.select()}
          // Put back to what the app proposes: then it was not touched.
          onBlur={() => {
            if (state.importeOf(row) === row.importe) {
              state.setText(row, undefined);
            }
          }}
          onKeyDown={moveToAmount}
          className="num h-10 w-[104px] pl-2 pr-7 text-right font-semibold aria-invalid:border-negative md:text-[15px]"
        />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[15px] text-faint">
          €
        </span>
      </div>
    </div>
  );
}

/** "Pago 11 · quedarán 100,00 €". It follows the fields of the plan up to this row. */
function planWords(
  row: MonthRow,
  rows: readonly MonthRow[],
  importeOf: MonthState['importeOf'],
): string | null {
  if (!row.plan) return null;
  const pago = `Pago ${row.plan.numero}`;
  if (row.plan.left === null) return pago;
  let { left } = row.plan;
  for (const other of rows) {
    if (
      other.state === 'open' &&
      other.record_id === row.record_id &&
      other.due_date <= row.due_date
    ) {
      // An amount that cannot be read changes nothing.
      left += other.importe - (importeOf(other) || other.importe);
    }
  }
  return toCents(left) > 0
    ? `${pago} · quedarán ${formatCurrency(toCents(left))}`
    : `${pago}, el último`;
}

/** What stands under the name, with its small actions. */
function Parts({
  row,
  month,
  state,
  ticked,
}: {
  row: MonthRow;
  month: Month;
  state: MonthState;
  ticked: boolean;
}) {
  const { record_id, due_date, entry, refused } = row;
  const action = (
    label: string,
    body: Parameters<MonthState['changeRow']>[1],
  ) =>
    month.begun && (
      <button
        key={label}
        type="button"
        tabIndex={0} // Safari skips a button without it.
        disabled={state.busy}
        onClick={() => void state.changeRow(row, body)}
        className="relative rounded-sm underline decoration-faint underline-offset-2 transition-colors after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[''] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {label}
      </button>
    );
  const importe =
    row.state === 'open' ? state.importeOf(row) || row.importe : row.importe;
  const half =
    row.shared &&
    `tu parte ${formatCurrency(halfOf(importe))}`.replaceAll(' ', '\u00a0');
  const platform = row.plataforma_pago !== 'any' && row.plataforma_pago;
  const plan = planWords(row, month.rows, state.importeOf);

  const parts: React.ReactNode[] = [];
  if (row.state === 'skipped') {
    parts.push(
      'Este mes no',
      action('Sí viene', { action: 'unskip', record_id, due_date }),
    );
  } else if (row.state === 'open' && month.begun && !ticked) {
    parts.push(
      'Se queda pendiente',
      action('Este mes no', { action: 'skip', record_id, due_date }),
    );
  } else if (entry?.was_there) {
    parts.push(
      half,
      plan,
      `Ya estaba en Registros, del ${shortDay(entry.dia)}`,
      action('No es este', {
        action: 'refuse',
        record_id,
        entry_id: entry.id,
      }),
    );
  } else {
    parts.push(
      row.late && <span className="text-negative">Falta</span>,
      platform,
      half,
      plan,
    );
  }
  if (refused) {
    parts.push(
      `No es el del ${shortDay(refused.dia)}`,
      action('Sí es este', {
        action: 'accept',
        record_id,
        entry_id: refused.id,
      }),
    );
  }

  return parts.filter(Boolean).map((part, index) => (
    // oxlint-disable-next-line react/no-array-index-key -- the parts have no state
    <Fragment key={index}>
      {index > 0 && ' · '}
      {part}
    </Fragment>
  ));
}
