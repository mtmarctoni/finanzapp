'use client';

import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { useSession } from 'next-auth/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { CategoryTile } from '@/components/quick-add/category-icon';
import { RecordAmount } from '@/components/records/record-amount';
import { RecordDetailSheet } from '@/components/records/record-detail-sheet';
import {
  amountOf,
  flowOf,
  rowDato,
  shortDate,
} from '@/components/records/record-format';
import { RecordList } from '@/components/records/record-list';
import { RecordsEmpty } from '@/components/records/records-empty';
import { useIsDesktop } from '@/components/records/use-is-desktop';
import { PaymentFormDialog } from '@/components/recurring/payment-form-dialog';
import { useGoTo } from '@/components/shortcuts/page-change';
import {
  RecordListSkeleton,
  TableRowsSkeleton,
  TableSkeleton,
} from '@/components/table-skeleton';
import { TagChip, tagHref } from '@/components/tag-chip';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DEFAULT_ACCION_FILTER,
  DEFAULT_SORT_BY,
  DEFAULT_SORT_ORDER,
  ITEMS_PER_PAGE,
} from '@/config';
import { useBusyRecords } from '@/hooks/use-busy-records';
import { useEntriesChanged } from '@/hooks/use-entries-changed';
import { useListRows } from '@/hooks/use-list-rows';
import { usePendingDelete } from '@/hooks/use-pending-delete';
import { useToast } from '@/hooks/use-toast';
import { deleteEntries, duplicateEntry, getFinanceEntries } from '@/lib/data';
import { editHref } from '@/lib/entries/edit-link';
import { parseTagMatch, parseTagParams } from '@/lib/search-text';
import { cn, formatCurrency, shouldSplitTransaction } from '@/lib/utils';
import { type PaginatedEntriesResponse } from '@/types/api';
import type { Entry } from '@/types/finance';

type SortField =
  | 'fecha'
  | 'accion'
  | 'que'
  | 'tipo'
  | 'plataforma_pago'
  | 'cantidad'
  | 'quien';

type SearchParams = {
  search?: string;
  accion?: string;
  from?: string;
  to?: string;
  tag?: string | string[];
  tagMatch?: string;
  page?: string;
  itemsPerPage?: string;
  sortBy?: string;
  sortOrder?: string;
};

const FLOW_DOT: Record<ReturnType<typeof flowOf>, string> = {
  income: 'bg-positive',
  expense: 'bg-faint',
  invest: 'bg-invest',
};

function toResponse(
  result: PaginatedEntriesResponse,
): PaginatedEntriesResponse {
  return {
    data: result.data,
    totalItems:
      result.totalItems || ((result as { total?: number }).total ?? 0),
    totalPages: result.totalPages,
    currentPage: result.currentPage,
    failed: result.failed,
  };
}

const NO_ENTRIES: PaginatedEntriesResponse = {
  data: [],
  totalItems: 0,
  totalPages: 0,
  currentPage: 1,
};

export default function FinanceTable({
  searchParams,
}: {
  searchParams?: SearchParams;
}) {
  const { isBusy, whileBusy } = useBusyRecords();
  const goTo = useGoTo();
  const { toast } = useToast();
  const signedOut = useSession().status === 'unauthenticated';
  const isDesktop = useIsDesktop();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [detail, setDetail] = useState<Entry | null>(null);
  /** The entry in the form of "Se repite". It stays while that form fades out. */
  const [repeated, setRepeated] = useState<Entry | null>(null);
  const [repeating, setRepeating] = useState(false);
  /** What had the focus when the window of an entry opened: its row. */
  const openerRef = useRef<Element | null>(null);
  const [confirmingBulk, setConfirmingBulk] = useState(false);
  // Kept after the dialog closes, so its title does not change while it fades out.
  const [bulkIds, setBulkIds] = useState<string[]>([]);

  const search = searchParams?.search ?? '';
  const accion =
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty URL param must fall back to 'todos'
    searchParams?.accion || DEFAULT_ACCION_FILTER;
  const from = searchParams?.from ?? '';
  const to = searchParams?.to ?? '';
  // A stable key, so a new array from the same URL does not refetch.
  const tagsKey = parseTagParams(searchParams?.tag).join('\n');
  const tags = useMemo(() => (tagsKey ? tagsKey.split('\n') : []), [tagsKey]);
  const tagMatch = parseTagMatch(searchParams?.tagMatch);
  const currentPage = Number(searchParams?.page) || 1;
  const itemsPerPage = Number(searchParams?.itemsPerPage) || ITEMS_PER_PAGE;
  const [sortBy, setSortBy] = useState<SortField>(
    (searchParams?.sortBy as SortField | undefined) ?? DEFAULT_SORT_BY,
  );
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>(
    (searchParams?.sortOrder as 'asc' | 'desc' | undefined) ??
      DEFAULT_SORT_ORDER,
  );
  const filtered = Boolean(
    search || from || to || tags.length > 0 || accion !== 'todos',
  );

  const fetchEntries = useCallback(
    async () =>
      toResponse(
        (await getFinanceEntries({
          search,
          accion,
          from,
          to,
          tags,
          tagMatch,
          page: currentPage,
          itemsPerPage,
          sortBy,
          sortOrder,
        })) as PaginatedEntriesResponse,
      ),
    [
      search,
      accion,
      from,
      to,
      tags,
      tagMatch,
      currentPage,
      itemsPerPage,
      sortBy,
      sortOrder,
    ],
  );

  const {
    rows: entries,
    setRows: setEntries,
    loaded,
    areOld,
    reload,
  } = useListRows(fetchEntries, NO_ENTRIES);
  useEntriesChanged(reload);

  const { pendingIds, schedule } = usePendingDelete({
    commit: async (ids) => {
      if (signedOut) {
        throw new Error('User session not available');
      }
      await deleteEntries(ids);
    },
    onCommitted: (ids) => {
      setEntries((prev) => ({
        ...prev,
        data: prev.data.filter((item) => !ids.includes(item.id)),
        totalItems: Math.max(0, prev.totalItems - ids.length),
      }));
      // An older answer, still on its way, has the deleted rows.
      reload();
    },
    onFailed: (ids, error) => {
      console.error('Error eliminando entradas:', error);
      toast({
        title:
          ids.length === 1
            ? 'Error al eliminar la entrada'
            : 'Error al eliminar las entradas',
        variant: 'destructive',
      });
    },
  });

  // Rows waiting to be deleted stay in state, so undo puts them back in place.
  const visibleEntries = entries.data.filter((e) => !pendingIds.has(e.id));
  const visibleTotal = Math.max(0, entries.totalItems - pendingIds.size);

  /*
   * The table scrolls inside its own box. Its height is capped to what is left
   * of the window, so the sideways scrollbar is always on screen. The two flags
   * say whether columns are hidden on each side, for the fade on the pinned
   * columns.
   */
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hiddenLeft, setHiddenLeft] = useState(false);
  const [hiddenRight, setHiddenRight] = useState(false);
  const [maxHeight, setMaxHeight] = useState<number>();
  const hasRows = visibleEntries.length > 0;
  const hasSelection = selectedIds.length > 0;
  // Also the page asked for: it can lose its last row, and the way back stays.
  const totalPages = Math.max(entries.totalPages, loaded ? currentPage : 1);
  const hasPagination = totalPages > 1;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      setHiddenLeft(el.scrollLeft > 0);
      setHiddenRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
      const top = el.getBoundingClientRect().top + window.scrollY;
      const main = el.closest('main');
      const pager = el.nextElementSibling;
      const below =
        (main ? parseFloat(getComputedStyle(main).paddingBottom) : 0) +
        (pager ? pager.getBoundingClientRect().height : 0) +
        1;
      setMaxHeight(
        Math.max(MIN_TABLE_HEIGHT, window.innerHeight - top - below),
      );
    };
    const frame = requestAnimationFrame(measure);
    el.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    observer?.observe(el);
    if (el.firstElementChild) observer?.observe(el.firstElementChild);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [isDesktop, loaded, hasRows, hasSelection, hasPagination]);

  const allSelected =
    visibleEntries.length > 0 && selectedIds.length === visibleEntries.length;

  const toggleAll = () =>
    setSelectedIds(allSelected ? [] : visibleEntries.map((e) => e.id));

  const toggleOne = (id: string) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id],
    );

  const pushParams = (mutate: (p: URLSearchParams) => void) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(searchParams ?? {})) {
      for (const item of Array.isArray(value) ? value : [value]) {
        params.append(key, item);
      }
    }
    mutate(params);
    goTo(`/records?${params.toString()}`);
  };

  const handleSort = (field: SortField) => {
    const nextOrder = sortBy === field && sortOrder === 'desc' ? 'asc' : 'desc';
    setSortBy(field);
    setSortOrder(nextOrder);
    pushParams((p) => {
      p.set('sortBy', field);
      p.set('sortOrder', nextOrder);
    });
  };

  const goToPage = (page: number) =>
    pushParams((p) => {
      p.set('page', String(page));
      p.set('itemsPerPage', String(itemsPerPage));
    });

  // Same sign rules as the list: expenses "-", income "+", investments none.
  const describeEntry = (id: string) => {
    const entry = entries.data.find((e) => e.id === id);
    if (!entry) return undefined;
    const flow = flowOf(entry.accion);
    const sign = flow === 'expense' ? '-' : flow === 'income' ? '+' : '';
    const amount = formatCurrency(Math.abs(amountOf(entry)));
    // Non-breaking spaces keep the amount and the date each on one line.
    const date = shortDate(entry.fecha).replaceAll(' ', '\u00a0');
    return `${entry.que} · ${sign}${amount} · ${date}`;
  };

  const openDetail = (entry: Entry) => {
    openerRef.current = document.activeElement;
    setDetail(entry);
  };

  const handleDelete = (id: string) => {
    setSelectedIds((prev) => prev.filter((i) => i !== id));
    setDetail(null);
    schedule([id], {
      title: 'Registro eliminado',
      description: describeEntry(id),
    });
  };

  const handleDuplicate = (id: string) => {
    if (signedOut) {
      toast({
        title: 'Debes iniciar sesión para duplicar entradas',
        variant: 'destructive',
      });
      return;
    }
    void whileBusy([id], async () => {
      try {
        await duplicateEntry(id);
        reload();
        setDetail((open) => (open?.id === id ? null : open));
        toast({ title: 'Registro duplicado' });
      } catch (error) {
        console.error('Error duplicando entrada:', error);
        toast({
          title: 'Error al duplicar la entrada',
          variant: 'destructive',
        });
      }
    });
  };

  const handleBulkDelete = () => {
    const ids = bulkIds;
    setConfirmingBulk(false);
    setSelectedIds([]);
    schedule(
      ids,
      ids.length === 1
        ? { title: 'Registro eliminado', description: describeEntry(ids[0]) }
        : { title: `${ids.length} registros eliminados` },
    );
  };

  if (isDesktop === null) return <TableSkeleton />;

  const sheet = (
    <>
      <RecordDetailSheet
        entry={detail}
        onOpenChange={(open) => !open && setDetail(null)}
        onDuplicate={handleDuplicate}
        onRepeat={(entry) => {
          setDetail(null);
          setRepeated(entry);
          setRepeating(true);
        }}
        onDelete={handleDelete}
        busy={detail !== null && isBusy(detail.id)}
      />
      <PaymentFormDialog
        open={repeating}
        onOpenChange={setRepeating}
        payment={null}
        fromEntry={repeated ?? undefined}
        onSaved={reload}
        onCloseAutoFocus={(event) => {
          // The window that the form came from is gone, and its button with it.
          const row = openerRef.current;
          if (!(row instanceof HTMLElement) || !row.isConnected) return;
          event.preventDefault();
          row.focus();
        }}
      />
    </>
  );

  const pagination = hasPagination ? (
    <Pagination
      page={currentPage}
      totalPages={totalPages}
      totalItems={visibleTotal}
      perPage={itemsPerPage}
      onPage={goToPage}
    />
  ) : null;

  if (!isDesktop) {
    if (!loaded) return <RecordListSkeleton />;
    return (
      <>
        {visibleEntries.length === 0 ? (
          <RecordsEmpty filtered={filtered} />
        ) : (
          <div aria-busy={areOld || undefined}>
            <RecordList
              entries={visibleEntries}
              grouped={sortBy === 'fecha'}
              onOpen={openDetail}
            />
          </div>
        )}
        {pagination && <div className="mt-6">{pagination}</div>}
        {sheet}
      </>
    );
  }

  const sortProps = { sortBy, sortOrder, onSort: handleSort };

  return (
    <>
      {loaded && visibleEntries.length === 0 ? (
        <>
          <RecordsEmpty filtered={filtered} />
          {pagination && <div className="mt-6">{pagination}</div>}
        </>
      ) : (
        <div className="overflow-hidden rounded-[20px] border border-hairline bg-surface">
          {selectedIds.length > 0 && (
            <div className="flex h-14 items-center justify-between gap-3 border-b border-hairline bg-surface-2 px-4 animate-in fade-in">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  aria-label="Deseleccionar todo"
                  className="grid h-8 w-8 place-items-center rounded-full text-subtle hover:bg-surface-3 hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
                <span className="num text-[13px] font-medium">
                  {selectedIds.length} seleccionados
                </span>
              </div>
              <Button
                variant="destructive"
                size="sm"
                type="button"
                aria-label="Eliminar entradas seleccionadas"
                onClick={() => {
                  setBulkIds(selectedIds);
                  setConfirmingBulk(true);
                }}
              >
                <Trash2 />
                Eliminar seleccionados
              </Button>
            </div>
          )}
          <div
            ref={scrollRef}
            data-testid="records-scroll"
            aria-busy={areOld || undefined}
            data-hidden-left={hiddenLeft ? '' : undefined}
            data-hidden-right={hiddenRight ? '' : undefined}
            style={{ maxHeight }}
            className="group/scroll scroll-pt-11 overflow-auto"
          >
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th
                    className={cn(
                      'left-0 h-11 w-12 min-w-12 max-w-12 pl-4 pr-0 text-left align-middle',
                      PINNED_HEAD,
                    )}
                  >
                    <Checkbox
                      checked={allSelected}
                      onCheckedChange={toggleAll}
                      aria-label="Seleccionar todas las filas"
                      className="border-hairline-strong"
                    />
                  </th>
                  <SortHead
                    field="que"
                    label="Qué"
                    aria="qué"
                    className={cn('left-12', PINNED_HEAD, HEAD_EDGE_LEFT)}
                    {...sortProps}
                  />
                  <SortHead
                    field="tipo"
                    label="Tipo"
                    aria="tipo"
                    {...sortProps}
                  />
                  <SortHead
                    field="accion"
                    label="Accion"
                    aria="acción"
                    {...sortProps}
                  />
                  <SortHead
                    field="plataforma_pago"
                    label="Plataforma pago"
                    aria="plataforma pago"
                    {...sortProps}
                  />
                  <SortHead
                    field="quien"
                    label="Quién"
                    aria="quién pagó"
                    {...sortProps}
                  />
                  <PlainHead>Nota</PlainHead>
                  <PlainHead>Comercio</PlainHead>
                  <PlainHead>Etiquetas</PlainHead>
                  <PlainHead>Dato</PlainHead>
                  <SortHead
                    field="fecha"
                    label="Fecha"
                    aria="fecha"
                    {...sortProps}
                  />
                  <SortHead
                    field="cantidad"
                    label="Cantidad"
                    aria="cantidad"
                    align="right"
                    className={cn(
                      'right-0 min-w-[132px]',
                      PINNED_HEAD,
                      HEAD_EDGE_RIGHT,
                    )}
                    {...sortProps}
                  />
                </tr>
              </thead>
              <tbody>
                {!loaded ? (
                  <TableRowsSkeleton columns={12} />
                ) : (
                  visibleEntries.map((entry) => (
                    <DesktopRow
                      key={entry.id}
                      entry={entry}
                      selected={selectedIds.includes(entry.id)}
                      busy={isBusy(entry.id)}
                      onToggle={() => toggleOne(entry.id)}
                      onOpen={() => openDetail(entry)}
                      onEdit={() =>
                        goTo(editHref(entry.id, window.location.search))
                      }
                      onDuplicate={() => handleDuplicate(entry.id)}
                      onDelete={() => handleDelete(entry.id)}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>
          {pagination && (
            <div className="border-t border-hairline px-4 py-3">
              {pagination}
            </div>
          )}
        </div>
      )}
      {sheet}
      <Dialog open={confirmingBulk} onOpenChange={setConfirmingBulk}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {bulkIds.length === 1
                ? '¿Eliminar 1 registro?'
                : `¿Eliminar ${bulkIds.length} registros?`}
            </DialogTitle>
            <DialogDescription>
              Podrás deshacerlo durante unos segundos.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="secondary"
              onClick={() => setConfirmingBulk(false)}
            >
              Cancelar
            </Button>
            <Button variant="destructive" onClick={handleBulkDelete}>
              Eliminar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function PlainHead({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <th
      className={cn(
        'h-11 whitespace-nowrap px-3 text-left align-middle text-xs font-semibold uppercase tracking-[0.04em] text-faint',
        HEAD,
        className,
      )}
    >
      {children}
    </th>
  );
}

function SortHead({
  field,
  label,
  aria,
  align = 'left',
  className,
  sortBy,
  sortOrder,
  onSort,
}: {
  field: SortField;
  label: string;
  aria: string;
  align?: 'left' | 'right';
  className?: string;
  sortBy: SortField;
  sortOrder: 'asc' | 'desc';
  onSort: (field: SortField) => void;
}) {
  const active = sortBy === field;
  const Icon = active
    ? sortOrder === 'asc'
      ? ArrowUp
      : ArrowDown
    : ArrowUpDown;
  return (
    <th
      onClick={() => onSort(field)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSort(field);
        }
      }}
      tabIndex={0}
      aria-label={`Ordenar por ${aria}`}
      aria-sort={
        active ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'
      }
      className={cn(
        'group h-11 cursor-pointer select-none whitespace-nowrap px-3 align-middle text-xs font-semibold uppercase tracking-[0.04em] outline-none transition-colors focus-visible:text-foreground',
        active ? 'text-foreground' : 'text-faint hover:text-subtle',
        align === 'right' ? 'text-right' : 'text-left',
        HEAD,
        className,
      )}
    >
      <span
        className={cn(
          'inline-flex items-center gap-1',
          align === 'right' && 'flex-row-reverse',
        )}
      >
        {label}
        <Icon
          aria-hidden
          className={cn(
            'h-3 w-3 transition-opacity',
            active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
          )}
        />
      </span>
    </th>
  );
}

/** The table box never gets shorter than this, even in a very low window. */
const MIN_TABLE_HEIGHT = 320;

/*
 * The header row stays at the top while the rows scroll. The line under it is a
 * shadow, because a border does not move with a sticky cell.
 */
const HEAD = 'sticky top-0 z-20 bg-surface shadow-[0_1px_0_var(--hairline)]';

/*
 * Pinned columns stay put while the middle columns scroll sideways. Their
 * background is opaque and follows the row's hover, focus and selected colours,
 * so text scrolling underneath never shows through.
 */
const PINNED_HEAD = cn(HEAD, 'z-30');
const PINNED_CELL =
  'sticky z-10 bg-surface transition-colors group-hover:bg-surface-2 group-has-[:focus-visible]:bg-surface-2 group-data-[state=selected]:bg-surface-2';

/*
 * The edge of a pinned column: a hairline, plus a soft fade that shows only
 * while columns are hidden behind that side.
 */
const FADE =
  'after:pointer-events-none after:absolute after:inset-y-0 after:w-4 after:from-foreground/10 after:to-transparent after:opacity-0 after:transition-opacity';
const FADE_LEFT = cn(
  FADE,
  'after:left-full after:bg-gradient-to-r group-data-[hidden-left]/scroll:after:opacity-100',
);
const FADE_RIGHT = cn(
  FADE,
  'after:right-full after:bg-gradient-to-l group-data-[hidden-right]/scroll:after:opacity-100',
);
const EDGE_LEFT = cn('shadow-[1px_0_0_var(--hairline)]', FADE_LEFT);
const EDGE_RIGHT = cn('shadow-[-1px_0_0_var(--hairline)]', FADE_RIGHT);
const HEAD_EDGE_LEFT = cn(
  'shadow-[1px_0_0_var(--hairline),0_1px_0_var(--hairline)]',
  FADE_LEFT,
);
const HEAD_EDGE_RIGHT = cn(
  'shadow-[-1px_0_0_var(--hairline),0_1px_0_var(--hairline)]',
  FADE_RIGHT,
);

/** Tags shown as chips in a row; the rest collapse into one "+N" chip. */
const MAX_TAG_CHIPS = 2;

function DesktopRow({
  entry,
  selected,
  busy,
  onToggle,
  onOpen,
  onEdit,
  onDuplicate,
  onDelete,
}: {
  entry: Entry;
  selected: boolean;
  busy: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const amount = amountOf(entry);
  const split = shouldSplitTransaction(
    entry.plataforma_pago,
    entry.detalle1,
    entry.accion,
  );
  const dato = rowDato(entry);
  const shownTags = entry.tags.slice(0, MAX_TAG_CHIPS);
  const hiddenTags = entry.tags.slice(MAX_TAG_CHIPS);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <tr
      data-shortcut-row
      data-state={selected ? 'selected' : undefined}
      onClick={onOpen}
      className="group cursor-pointer border-b border-hairline transition-colors last:border-0 hover:bg-surface-2 has-[:focus-visible]:bg-surface-2 data-[state=selected]:bg-surface-2"
    >
      <td
        className={cn('left-0 w-12 min-w-12 max-w-12 pl-4 pr-0', PINNED_CELL)}
        onClick={stop}
      >
        <Checkbox
          checked={selected}
          onCheckedChange={onToggle}
          aria-label={`Seleccionar fila ${entry.id}`}
          className="border-hairline-strong"
        />
      </td>
      <td
        className={cn(
          'left-12 max-w-[220px] px-3 py-2.5',
          PINNED_CELL,
          EDGE_LEFT,
        )}
      >
        <div className="flex items-center gap-3">
          <CategoryTile name={entry.tipo} size="sm" />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
            title={entry.que}
            className="truncate rounded-sm text-left font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            {entry.que}
          </button>
        </div>
      </td>
      <td className="whitespace-nowrap px-3 text-subtle">{entry.tipo}</td>
      <td className="whitespace-nowrap px-3">
        <span className="inline-flex items-center gap-2 text-subtle">
          <span
            aria-hidden
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              FLOW_DOT[flowOf(entry.accion)],
            )}
          />
          {entry.accion}
        </span>
      </td>
      <td
        className="max-w-[160px] truncate whitespace-nowrap px-3 text-subtle"
        title={entry.plataforma_pago}
      >
        {entry.plataforma_pago}
      </td>
      <td className="whitespace-nowrap px-3 text-subtle">
        {entry.quien || 'Yo'}
      </td>
      <td
        className="max-w-[240px] truncate px-3 text-faint"
        title={entry.detalle1 ?? undefined}
      >
        {entry.detalle1}
      </td>
      <td
        className="max-w-[180px] truncate px-3 text-faint"
        title={entry.detalle2 ?? undefined}
      >
        {entry.detalle2}
      </td>
      <td className="px-3" onClick={stop}>
        <div className="flex gap-1">
          {shownTags.map((tag) => (
            <span key={tag} className="flex min-w-0 max-w-[120px]">
              <TagChip tag={tag} href={tagHref(tag)} />
            </span>
          ))}
          {hiddenTags.length > 0 && (
            <span
              title={hiddenTags.join(', ')}
              className="inline-flex h-7 shrink-0 items-center rounded-full bg-surface-3 px-2.5 text-[13px] font-medium text-subtle"
            >
              +{hiddenTags.length}
            </span>
          )}
        </div>
      </td>
      <td className="num whitespace-nowrap px-3 text-subtle">{dato}</td>
      <td className="num whitespace-nowrap px-3 text-subtle">
        {shortDate(entry.fecha)}
      </td>
      <td
        className={cn(
          'right-0 min-w-[132px] whitespace-nowrap px-3 text-right',
          PINNED_CELL,
          EDGE_RIGHT,
        )}
      >
        <RecordAmount
          accion={entry.accion}
          amount={amount}
          className="justify-end font-semibold"
        />
        {split && (
          <span
            className="num block text-[11px] text-faint"
            title="Total compartido"
          >
            {formatCurrency(amount * 2)} total
          </span>
        )}
        <div
          role="group"
          aria-label={`Acciones de ${entry.que}`}
          className="glass absolute inset-y-1.5 right-full z-10 mr-2 flex items-center gap-0.5 rounded-full border border-hairline px-1 opacity-0 transition-opacity group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 [@media(hover:none)]:pointer-events-none"
        >
          <RowAction
            data-shortcut="edit"
            title="Editar"
            aria-label={`Editar entrada ${entry.id}`}
            onClick={onEdit}
          >
            <Pencil />
          </RowAction>
          <RowAction
            data-shortcut="duplicate"
            title="Duplicar"
            aria-label={`Duplicar entrada ${entry.id}`}
            disabled={busy}
            onClick={onDuplicate}
          >
            <Copy />
          </RowAction>
          <RowAction
            data-shortcut="delete"
            title="Eliminar"
            aria-label={`Eliminar entrada ${entry.id}`}
            disabled={busy}
            onClick={onDelete}
            className="hover:text-negative"
          >
            <Trash2 />
          </RowAction>
        </div>
      </td>
    </tr>
  );
}

/** A round icon button in the floating bar. A click never opens the row. */
function RowAction({
  className,
  onClick,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(e);
      }}
      className={cn(
        'grid h-8 w-8 place-items-center rounded-full text-subtle transition-colors hover:bg-surface-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 [&_svg]:h-4 [&_svg]:w-4',
        className,
      )}
      {...props}
    />
  );
}

function Pagination({
  page,
  totalPages,
  totalItems,
  perPage,
  onPage,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  perPage: number;
  onPage: (page: number) => void;
}) {
  const first = (page - 1) * perPage + 1;
  const last = Math.min(page * perPage, totalItems);
  return (
    <nav
      aria-label="Paginación"
      className="flex items-center justify-between gap-3"
    >
      <p className="num text-[13px] text-subtle">
        {first <= totalItems ? (
          <>
            {first}–{last}{' '}
            <span className="text-faint">
              de {totalItems} · página {page} de {totalPages}
            </span>
          </>
        ) : (
          <>
            Página {page} de {totalPages}
          </>
        )}
      </p>
      <div className="flex items-center gap-1">
        <PageButton
          data-shortcut="page-prev"
          aria-label="Página anterior"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft />
        </PageButton>
        <PageButton
          data-shortcut="page-next"
          aria-label="Página siguiente"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight />
        </PageButton>
      </div>
    </nav>
  );
}

function PageButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className="grid h-11 w-11 place-items-center rounded-full bg-surface-2 text-foreground transition-colors hover:bg-surface-3 disabled:opacity-30 md:h-9 md:w-9 [&_svg]:h-4 [&_svg]:w-4"
      {...props}
    />
  );
}
