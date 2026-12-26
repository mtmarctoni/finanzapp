'use client';

import { Check, Pencil, Smartphone, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { flushSync } from 'react-dom';

import { CategoryTile } from '@/components/quick-add/category-icon';
import { RecordAmount } from '@/components/records/record-amount';
import { shortDate } from '@/components/records/record-format';
import { GoLink } from '@/components/shortcuts/page-change';
import { Button } from '@/components/ui/button';
import { refreshPendingCaptures } from '@/hooks/use-pending-captures';
import { confirmCapture, deleteEntry } from '@/lib/actions';
import { cn } from '@/lib/utils';

export interface CaptureRow {
  id: string;
  fecha: string;
  tipo: string;
  accion: string;
  /** The title: the shop, or Qué for an older capture that names none. */
  comercio: string;
  /** `null` when it only repeats the title. */
  que: string | null;
  plataforma_pago: string;
  cantidad: number;
  /** What to check, in plain Spanish; empty when nothing in particular. */
  reasons: string[];
  /** The amount on screen, for a capture still without its euros. */
  original: string | null;
  /**
   * On a capture, the app's own notes: another currency, a second amount, a
   * half. On an entry from an agent, its Nota.
   */
  notas: string[];
  /** Where it came from: "Desde una captura", or "Desde" and the agent. */
  desde: string;
}

/** Saved without its euro amount: it cannot be confirmed as it is. */
const needsEuros = (row: CaptureRow) => !(Number(row.cantidad) > 0);

type Action = 'confirm' | 'delete';
/** The rows with a change in flight, each with its own action. */
type Busy = Readonly<Partial<Record<string, Action>>>;

/**
 * The review list for screenshot captures and entries from an agent: the ones
 * waiting for review first, each with one-tap confirm, edit and delete, then
 * the most recent ones that do not wait.
 */
export function CaptureList({
  pending,
  recent,
}: {
  pending: CaptureRow[];
  recent: CaptureRow[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<Busy>({});
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // A saved row stays on screen until the refreshed lists arrive. Until then
  // it counts as busy, so the keyboard cannot confirm it twice.
  const [saved, setSaved] = useState<readonly string[]>([]);
  const [shown, setShown] = useState(pending);
  if (pending !== shown) {
    setShown(pending);
    setSaved([]);
  }

  // Each row tracks its own change, so one finishing never re-enables or
  // closes another row that is still saving.
  function run(id: string, action: Action) {
    setBusy((current) => ({ ...current, [id]: action }));
    setError(null);
    startTransition(async () => {
      try {
        if (action === 'confirm') {
          const confirmed = await confirmCapture(id);
          if (!confirmed) {
            setError(
              'No se ha podido confirmar: puede que falte el importe en euros o que ya estuviera revisada.',
            );
          }
        } else {
          const form = new FormData();
          form.set('entryId', id);
          await deleteEntry(form);
        }
        setConfirmingDelete((current) => (current === id ? null : current));
        setSaved((current) => [...current, id]);
        router.refresh();
        void refreshPendingCaptures();
      } catch {
        setError(
          'No se ha podido guardar el cambio. Revisa tu conexión e inténtalo otra vez.',
        );
      } finally {
        setBusy(({ [id]: _done, ...rest }) => rest);
      }
    });
  }

  if (pending.length === 0 && recent.length === 0) {
    return <CapturesEmpty />;
  }

  const rowProps = {
    busy,
    saved,
    confirmingDelete,
    onConfirm: (id: string) => run(id, 'confirm'),
    onAskDelete: setConfirmingDelete,
    onDelete: (id: string) => run(id, 'delete'),
  };

  return (
    <div className="space-y-7">
      {error && (
        <p
          role="alert"
          className="rounded-2xl border border-negative/30 bg-negative/10 px-4 py-3 text-[13px] text-negative"
        >
          {error}
        </p>
      )}

      <section aria-labelledby="captures-pending">
        <div className="flex items-baseline justify-between px-1 pb-2">
          <h2
            id="captures-pending"
            className="text-[13px] font-semibold text-subtle"
          >
            Por revisar
          </h2>
          <span className="num text-[13px] text-faint">{pending.length}</span>
        </div>
        {pending.length === 0 ? (
          <p className="rounded-[20px] border border-hairline bg-surface px-4 py-4 text-[15px] text-subtle">
            Nada pendiente. Todo está revisado.
          </p>
        ) : (
          <ul className="overflow-hidden rounded-[20px] border border-hairline bg-surface">
            {pending.map((row) => (
              <CaptureItem key={row.id} row={row} pending {...rowProps} />
            ))}
          </ul>
        )}
      </section>

      {recent.length > 0 && (
        <section aria-labelledby="captures-recent">
          <h2
            id="captures-recent"
            className="px-1 pb-2 text-[13px] font-semibold text-subtle"
          >
            Recientes
          </h2>
          <ul className="overflow-hidden rounded-[20px] border border-hairline bg-surface">
            {recent.map((row) => (
              <CaptureItem
                key={row.id}
                row={row}
                pending={false}
                {...rowProps}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function CaptureItem({
  row,
  pending,
  busy,
  saved,
  confirmingDelete,
  onConfirm,
  onAskDelete,
  onDelete,
}: {
  row: CaptureRow;
  pending: boolean;
  busy: Busy;
  saved: readonly string[];
  confirmingDelete: string | null;
  onConfirm: (id: string) => void;
  onAskDelete: (id: string | null) => void;
  onDelete: (id: string) => void;
}) {
  const action = busy[row.id];
  const working = action !== undefined;
  const asking = confirmingDelete === row.id;
  const askButton = useRef<HTMLButtonElement>(null);
  const subtitle = [row.tipo, row.que, row.plataforma_pago]
    .filter(Boolean)
    .join(' · ');
  const reasons = pending ? row.reasons : [];

  return (
    <li
      data-shortcut-row
      className="border-t border-hairline px-4 py-3 first:border-t-0 has-[:focus-visible]:bg-surface-2/50 max-md:scroll-mb-24"
      aria-busy={working || saved.includes(row.id) || undefined}
    >
      <div className="flex items-start gap-3">
        <CategoryTile name={row.tipo} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-5 tracking-[-0.01em]">
            {row.comercio}
          </p>
          {/* Wraps, never cut: the platform is last and must be checked. */}
          <p className="mt-0.5 break-words text-[13px] leading-[18px] text-subtle">
            {subtitle}
          </p>
        </div>
        <div className="shrink-0 text-right">
          {row.original !== null ? (
            <p className="num text-[15px] font-semibold leading-5">
              {row.original}
            </p>
          ) : (
            <RecordAmount
              accion={row.accion}
              amount={Number(row.cantidad)}
              className="justify-end text-[15px] font-semibold leading-5"
            />
          )}
          <p className="num mt-0.5 text-[12px] leading-[18px] text-faint">
            {shortDate(row.fecha, true)}
          </p>
        </div>
      </div>

      <p className="mt-2 flex flex-wrap gap-x-2 gap-y-1 pl-[52px] text-[12px] leading-[18px] text-subtle">
        {reasons.map((reason) => (
          <span
            key={reason}
            className="rounded-full bg-primary/15 px-2 font-semibold text-primary"
          >
            {reason}
          </span>
        ))}
        {row.notas.map((nota) => (
          <span key={nota} className="min-w-0 break-words text-foreground">
            {nota}
          </span>
        ))}
        {/* A name can be long and have no space. */}
        <span className="ml-auto min-w-0 text-right [overflow-wrap:anywhere]">
          {row.desde}
        </span>
      </p>

      {pending && needsEuros(row) && (
        <p
          id={`needs-euros-${row.id}`}
          className="mt-2 pl-[52px] text-[12px] leading-[18px] text-subtle"
        >
          Se guardó sin importe en euros. Añádelo con Editar: al guardarlo,
          queda confirmado.
        </p>
      )}

      {asking ? (
        <div
          role="alertdialog"
          aria-label={`¿Eliminar ${row.comercio}?`}
          className="mt-3 flex items-center gap-2 pl-[52px]"
        >
          <span className="flex-1 text-[13px] font-medium">¿Eliminar?</span>
          <Button
            size="sm"
            variant="secondary"
            // The icon button is back on screen before it takes the focus.
            onClick={() => {
              flushSync(() => onAskDelete(null));
              askButton.current?.focus();
            }}
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- focus the safe choice in the delete confirmation
            autoFocus
          >
            Cancelar
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={working}
            onClick={() => onDelete(row.id)}
          >
            Eliminar
          </Button>
        </div>
      ) : (
        // One labelled primary action with room to breathe; edit and delete
        // are icon buttons, named for screen readers and 40 px square.
        <div
          className={cn(
            'mt-3 flex items-center gap-2 pl-[52px]',
            !pending && 'justify-end',
          )}
        >
          {pending && (
            <Button
              size="sm"
              className="h-10 flex-1"
              disabled={working || needsEuros(row)}
              aria-describedby={
                needsEuros(row) ? `needs-euros-${row.id}` : undefined
              }
              aria-label={`Confirmar ${row.comercio}`}
              onClick={() => onConfirm(row.id)}
            >
              <Check />
              {action === 'confirm' ? 'Guardando' : 'Confirmar'}
            </Button>
          )}
          <Button
            asChild
            size="sm"
            variant="secondary"
            className="h-10 w-10 shrink-0 px-0"
            data-shortcut="edit"
            aria-label={`Editar ${row.comercio}`}
            title="Editar"
          >
            <GoLink href={`/edit/${row.id}?volver=capturas`}>
              <Pencil />
            </GoLink>
          </Button>
          <Button
            ref={askButton}
            size="sm"
            variant="secondary"
            className="h-10 w-10 shrink-0 px-0 text-negative"
            disabled={working}
            data-shortcut="delete"
            aria-label={`Eliminar ${row.comercio}`}
            title="Eliminar"
            onClick={() => onAskDelete(row.id)}
          >
            <Trash2 />
          </Button>
        </div>
      )}
    </li>
  );
}

function CapturesEmpty() {
  return (
    <div className="flex flex-col items-center rounded-[20px] border border-hairline bg-surface px-6 py-14 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-surface-2 text-subtle">
        <Smartphone className="h-6 w-6" aria-hidden />
      </span>
      <h2 className="mt-5 text-[17px] font-semibold tracking-[-0.02em]">
        Aún no hay capturas
      </h2>
      <p className="mt-1.5 max-w-[32ch] text-[15px] text-subtle">
        Comparte una captura de tu banco con el atajo y aparecerá aquí.
      </p>
      <Button asChild variant="secondary" className="mt-6">
        <GoLink href="/user#capturas">Configurar el atajo</GoLink>
      </Button>
    </div>
  );
}
