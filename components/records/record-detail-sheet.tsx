'use client';

import { Copy, Pencil, Repeat, Trash2 } from 'lucide-react';
import { createElement, useState, useTransition } from 'react';

import {
  CategoryTile,
  paymentIcon,
} from '@/components/quick-add/category-icon';
import { GoLink, useGoTo } from '@/components/shortcuts/page-change';
import { TagChip, tagHref } from '@/components/tag-chip';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatDato } from '@/lib/entries/dato';
import { editHref } from '@/lib/entries/edit-link';
import { paymentLabel, paymentRemaining } from '@/lib/entries/payment-label';
import { cn, formatCurrency, shouldSplitTransaction } from '@/lib/utils';
import type { Entry } from '@/types/finance';

import { RecordAmount } from './record-amount';
import { amountOf, longDate, timeOf } from './record-format';
import { RecordHistory } from './record-history';

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 border-t border-hairline py-3 first:border-t-0">
      <dt className="shrink-0 text-[15px] text-subtle">{label}</dt>
      <dd className="min-w-0 text-right text-[15px] font-medium [overflow-wrap:anywhere]">
        {children}
      </dd>
    </div>
  );
}

const empty = <span className="text-faint">—</span>;

/**
 * Bottom sheet with every field of one record and its actions. Delete asks
 * for confirmation inside the sheet instead of a browser dialog.
 */
export function RecordDetailSheet({
  entry,
  onOpenChange,
  onDuplicate,
  onRepeat,
  onDelete,
  busy,
}: {
  entry: Entry | null;
  onOpenChange: (open: boolean) => void;
  onDuplicate: (id: string) => void;
  onRepeat: (entry: Entry) => void;
  onDelete: (id: string) => void;
  busy?: boolean;
}) {
  const goTo = useGoTo();
  // The window stays until the edit page is there, and meanwhile takes no keys.
  const [leaving, startLeaving] = useTransition();
  const [confirming, setConfirming] = useState(false);

  // Keep the last entry rendered while the sheet animates out.
  const [shown, setShown] = useState<Entry | null>(entry);
  if (entry && entry !== shown) {
    setShown(entry);
    setConfirming(false);
  }
  const e = entry ?? shown;
  if (!e) return null;

  const amount = amountOf(e);
  const time = timeOf(e.fecha);
  const split = shouldSplitTransaction(e.plataforma_pago, e.detalle1, e.accion);
  const dato = formatDato(e.dato_valor, e.dato_unidad);
  const remaining = e.pago ? paymentRemaining(e.pago) : null;

  return (
    <Dialog
      open={entry !== null}
      onOpenChange={(open) => {
        if (!open) setConfirming(false);
        onOpenChange(open);
      }}
    >
      <DialogContent
        aria-busy={leaving || undefined}
        className="gap-0 px-4 pt-3 sm:px-6 sm:pt-6"
        onOpenAutoFocus={(ev) => {
          ev.preventDefault();
          (ev.currentTarget as HTMLElement).focus();
        }}
      >
        <div
          aria-hidden
          className="mx-auto mb-4 h-1 w-9 rounded-full bg-surface-4 sm:hidden"
        />
        <div className="flex items-center gap-3 pr-10">
          <CategoryTile name={e.tipo} size="lg" />
          <div className="min-w-0">
            <DialogTitle className="truncate text-[17px] font-semibold leading-tight tracking-[-0.02em]">
              {e.que}
            </DialogTitle>
            <DialogDescription className="mt-0.5 truncate text-[13px] text-subtle">
              {e.tipo} · {e.accion}
            </DialogDescription>
          </div>
        </div>

        <div className="pb-6 pt-7 text-center">
          <p className="display-num text-[44px] font-bold">
            <RecordAmount
              accion={e.accion}
              amount={amount}
              className="gap-2"
              iconClassName="h-7 w-7"
              tailClassName="text-[28px] tracking-[-0.03em]"
            />
          </p>
          <p className="mt-2 text-[13px] text-subtle first-letter:uppercase">
            {longDate(e.fecha)}
            {time && <span className="num"> · {time}</span>}
          </p>
        </div>

        <div className="min-w-0 rounded-[20px] border border-hairline bg-surface px-4">
          <dl>
            <Field label="Plataforma">
              <span className="inline-flex items-center gap-2">
                {createElement(paymentIcon(e.plataforma_pago), {
                  className: 'h-4 w-4 text-subtle',
                  'aria-hidden': true,
                })}
                {e.plataforma_pago || empty}
              </span>
            </Field>
            <Field label="Quién">{e.quien || 'Yo'}</Field>
            <Field label="Nota">{e.detalle1 ?? empty}</Field>
            <Field label="Comercio">{e.detalle2 ?? empty}</Field>
            {dato && (
              <Field label="Dato">
                <span className="num">{dato}</span>
              </Field>
            )}
            {e.pago && (
              <Field label="Pagos">
                <span className="num block">{paymentLabel(e.pago)}</span>
                {remaining !== null && (
                  <span className="num mt-0.5 block text-[13px] font-normal text-subtle">
                    Quedan {formatCurrency(remaining)}
                  </span>
                )}
              </Field>
            )}
            {e.recurrente && (
              <Field label="Pago recurrente">
                <GoLink
                  href={`/recurring/all?pago=${e.recurrente.id}`}
                  onClick={() => onOpenChange(false)}
                  className="rounded-sm underline decoration-faint underline-offset-4 transition-colors hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {e.recurrente.texto}
                </GoLink>
              </Field>
            )}
            {e.tags.length > 0 && (
              <Field label="Etiquetas">
                {/* A tag lands on the list filtered by it: close the sheet. */}
                <span className="flex flex-wrap justify-end gap-1.5">
                  {e.tags.map((tag) => (
                    <TagChip
                      key={tag}
                      tag={tag}
                      href={tagHref(tag)}
                      onNavigate={() => onOpenChange(false)}
                    />
                  ))}
                </span>
              </Field>
            )}
            {split && (
              <Field label="Total compartido">
                <span className="num">{formatCurrency(amount * 2)}</span>
              </Field>
            )}
          </dl>
          <RecordHistory key={e.id} entryId={e.id} />
        </div>

        {confirming ? (
          <div
            role="alertdialog"
            aria-labelledby="confirm-delete-title"
            className="mt-4 rounded-[20px] border border-hairline bg-surface p-4"
          >
            <p
              id="confirm-delete-title"
              className="text-[15px] font-semibold tracking-[-0.01em]"
            >
              ¿Eliminar este registro?
            </p>
            <p className="mt-1 text-[13px] text-subtle">
              Podrás deshacerlo durante unos segundos.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                onClick={() => setConfirming(false)}
                // oxlint-disable-next-line jsx-a11y/no-autofocus -- focus the safe choice in the delete confirmation
                autoFocus
              >
                Cancelar
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                aria-label={`Eliminar entrada ${e.id}`}
                onClick={() => onDelete(e.id)}
              >
                Eliminar
              </Button>
            </div>
          </div>
        ) : (
          <div
            className={cn(
              'mt-4 grid gap-2',
              e.recurrente ? 'grid-cols-3' : 'grid-cols-4',
            )}
          >
            <SheetAction
              data-shortcut="edit"
              label="Editar"
              aria-label={`Editar entrada ${e.id}`}
              onClick={() =>
                startLeaving(() => goTo(editHref(e.id, window.location.search)))
              }
            >
              <Pencil />
            </SheetAction>
            <SheetAction
              data-shortcut="duplicate"
              label="Duplicar"
              aria-label={`Duplicar entrada ${e.id}`}
              disabled={busy}
              onClick={() => onDuplicate(e.id)}
            >
              <Copy />
            </SheetAction>
            {!e.recurrente && (
              <SheetAction label="Se repite" onClick={() => onRepeat(e)}>
                <Repeat />
              </SheetAction>
            )}
            <SheetAction
              data-shortcut="delete"
              label="Eliminar"
              className="text-negative"
              onClick={() => setConfirming(true)}
            >
              <Trash2 />
            </SheetAction>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SheetAction({
  label,
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      tabIndex={0} // Safari skips a button without it.
      className={cn(
        'flex h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl bg-surface-2 text-[13px] font-medium transition-[background-color,transform] duration-150 hover:bg-surface-3 active:scale-[0.97] disabled:opacity-40 [&_svg]:h-[18px] [&_svg]:w-[18px]',
        className,
      )}
      {...props}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}
