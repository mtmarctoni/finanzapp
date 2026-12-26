'use client';

import { ChevronDown, RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';

import { formTimeZone } from '@/components/entry-date';
import { getEntryHistory } from '@/lib/data';
import { cn } from '@/lib/utils';

import { historyText, type HistoryText } from './history-text';

/**
 * The last row of a record's window: who created it and how often it changed.
 * Pressed, it opens the list of changes below. The row has its full height
 * before the text is there, so the buttons under it never move.
 */
export function RecordHistory({ entryId }: { entryId: string }) {
  /** `null` until the answer is there. */
  const [text, setText] = useState<HistoryText | 'failed' | null>(null);
  const [tries, setTries] = useState(1);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // An answer that comes after the record was left is dropped.
    let current = true;
    getEntryHistory(entryId)
      .then((history) => {
        if (!current) return;
        const options = { timeZone: formTimeZone(), now: new Date() };
        setText(historyText(history, options));
      })
      // Also for a line that cannot be read, such as one of a newer version.
      .catch(() => {
        if (current) setText('failed');
      });
    return () => {
      current = false;
    };
  }, [entryId, tries]);

  const failed = text === 'failed';
  const loaded = failed ? null : text;
  const expanded = open && loaded !== null;

  function press() {
    if (!failed) {
      setOpen(!open);
      return;
    }
    setOpen(false);
    setText(null);
    setTries(tries + 1);
  }

  return (
    <div className="border-t border-hairline">
      <button
        type="button"
        tabIndex={0} // Safari skips a button without it.
        aria-expanded={expanded}
        onClick={press}
        className="-mx-4 flex min-h-12 w-[calc(100%+2rem)] items-center justify-between gap-4 px-4 py-3 text-[15px] focus-visible:rounded-[19px] focus-visible:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="shrink-0 text-subtle">Historial</span>
        <span className="flex min-w-0 items-center gap-1.5 font-medium">
          <span className="truncate">
            {failed ? 'No se pudo cargar' : loaded?.summary}
          </span>
          {failed ? (
            <RotateCw className="h-4 w-4 shrink-0 text-subtle" aria-hidden />
          ) : (
            <ChevronDown
              className={cn(
                'h-4 w-4 shrink-0 text-subtle transition-transform',
                expanded && 'rotate-180',
              )}
              aria-hidden
            />
          )}
        </span>
      </button>
      {expanded && (
        <ol className="space-y-3 pb-4 pt-1">
          {loaded.items.map((item) => (
            <li key={item.key} className="[overflow-wrap:anywhere]">
              <p className="flex items-baseline justify-between gap-4 text-[15px]">
                <span className="min-w-0 font-medium">{item.title}</span>
                <span className="num shrink-0 text-[13px] text-subtle">
                  {item.when}
                </span>
              </p>
              {item.details.map((detail) => (
                <p key={detail} className="mt-0.5 text-[13px] text-subtle">
                  {detail}
                </p>
              ))}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
