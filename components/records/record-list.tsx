'use client';

import { CategoryTile } from '@/components/quick-add/category-icon';
import { useNow } from '@/hooks/use-now';
import { formatDato } from '@/lib/entries/dato';
import { cn } from '@/lib/utils';
import type { Entry } from '@/types/finance';

import { RecordAmount } from './record-amount';
import {
  amountOf,
  dayLabel,
  groupByDay,
  netText,
  shortDate,
  timeOf,
} from './record-format';
import { RowTags } from './row-tags';

function RecordRow({
  entry,
  meta,
  onOpen,
}: {
  entry: Entry;
  meta: string | null;
  onOpen: (entry: Entry) => void;
}) {
  const subtitle = [
    entry.tipo,
    entry.plataforma_pago,
    entry.pago && `Pago ${entry.pago.numero}`,
    formatDato(entry.dato_valor, entry.dato_unidad),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <li
      data-shortcut-row
      // The search bar and the menu lie over the top and the bottom of the list.
      className="scroll-mb-24 scroll-mt-32 border-t border-hairline first:border-t-0"
    >
      <button
        type="button"
        onClick={() => onOpen(entry)}
        className={cn(
          '-mx-4 flex w-[calc(100%+2rem)] items-center gap-3 px-4 text-left transition-colors active:bg-surface-2 focus-visible:rounded-[19px] focus-visible:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          entry.tags.length > 0 ? 'min-h-16 py-2' : 'h-16',
        )}
      >
        <CategoryTile name={entry.tipo} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold leading-5 tracking-[-0.01em]">
            {entry.que}
          </span>
          <span className="mt-0.5 block truncate text-[13px] leading-[18px] text-subtle">
            {subtitle}
          </span>
          <RowTags tags={entry.tags} className="mt-1" />
        </span>
        <span className="shrink-0 text-right">
          <RecordAmount
            accion={entry.accion}
            amount={amountOf(entry)}
            className="justify-end text-[15px] font-semibold leading-5"
          />
          {meta && (
            <span className="num mt-0.5 block text-[12px] leading-[18px] text-faint">
              {meta}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

/**
 * Mobile records list. Grouped by day when sorted by date; a flat list for
 * any other sort, where each row shows its own date instead of the time.
 */
export function RecordList({
  entries,
  grouped,
  onOpen,
}: {
  entries: Entry[];
  grouped: boolean;
  onOpen: (entry: Entry) => void;
}) {
  const now = useNow();

  if (!grouped) {
    return (
      <ul className="rounded-[20px] border border-hairline bg-surface px-4">
        {entries.map((e) => (
          <RecordRow
            key={e.id}
            entry={e}
            meta={shortDate(e.fecha)}
            onOpen={onOpen}
          />
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-6">
      {groupByDay(entries).map((group) => {
        const label = dayLabel(group.key, now);
        return (
          <section key={group.key} aria-label={label}>
            <div className="flex items-baseline justify-between px-1 pb-2">
              <h2 className="text-[13px] font-semibold text-subtle">{label}</h2>
              <span className="num text-[13px] text-faint">
                {netText(group.net)}
              </span>
            </div>
            <ul className="overflow-hidden rounded-[20px] border border-hairline bg-surface px-4">
              {group.entries.map((e) => (
                <RecordRow
                  key={e.id}
                  entry={e}
                  meta={timeOf(e.fecha)}
                  onOpen={onOpen}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
