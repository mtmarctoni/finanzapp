import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { ToastAction } from '@/components/ui/toast';
import {
  notifyEntriesChanged,
  useEntriesChanged,
} from '@/hooks/use-entries-changed';
import { useListRows } from '@/hooks/use-list-rows';
import { UNDO_WINDOW_MS } from '@/hooks/use-pending-delete';
import { toast } from '@/hooks/use-toast';
import { readEuros } from '@/lib/entries/amount';
import { rowKey } from '@/lib/recurring/sums';
import { monthName } from '@/lib/recurring/words';
import { formatCurrency } from '@/lib/utils';
import type {
  Month,
  MonthRow,
  RowRequest,
  SavedMonth,
  SaveRequest,
} from '@/types/recurring';

const NOT_SAVED = 'No se ha podido guardar. Inténtalo otra vez.';
/** With these the server says in Spanish why the list is not right any more. */
const REFUSED = new Set([404, 409, 422]);

/** "19 pagos", "1 pago" */
export const payments = (count: number): string =>
  count === 1 ? '1 pago' : `${String(count)} pagos`;

/* ─── What the owner ticked and typed ────────────────────────────────────── */

/** Only what the owner changed, so a row that was not touched follows the server. */
interface Kept {
  unticked?: boolean;
  typed?: string;
}

/*
 * By `rowKey`, and outside React: it must still be there after another month or
 * the edit page of an entry. Otherwise a typed 51,37 € turns back into 48,00 €,
 * and nobody notices.
 */
let kept: ReadonlyMap<string, Kept> = new Map();
const listeners = new Set<() => void>();

function setKept(next: ReadonlyMap<string, Kept>) {
  kept = next;
  for (const listener of listeners) listener();
}

function keep(rows: readonly MonthRow[], change: Kept) {
  const next = new Map(kept);
  for (const row of rows) {
    next.set(rowKey(row), { ...next.get(rowKey(row)), ...change });
  }
  setKept(next);
}

function forget(rows: readonly MonthRow[]) {
  const next = new Map(kept);
  for (const row of rows) next.delete(rowKey(row));
  setKept(next);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getKept = () => kept;

const isTicked = (row: MonthRow) =>
  row.state === 'open' && !kept.get(rowKey(row))?.unticked;

/** What stands in the field of an open row. An untouched one is the proposed amount itself. */
function importeOf(row: MonthRow): number {
  const typed = kept.get(rowKey(row))?.typed;
  return typed === undefined ? row.importe : readEuros(typed);
}

/* ─── The requests ───────────────────────────────────────────────────────── */

const MONTH_URL = '/api/recurring/month';

const send = async (method: string, url: string, body: unknown) =>
  await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

/** The save that "Deshacer" takes back. Only the last one, and not for long. */
let last: {
  saved: SavedMonth;
  timer: ReturnType<typeof setTimeout>;
  dismiss: () => void;
} | null = null;

function endUndo() {
  if (!last) return;
  clearTimeout(last.timer);
  last.dismiss();
  last = null;
}

async function undoSave(saved: SavedMonth) {
  // Pressed twice, or while the message of an older save moves away.
  if (last?.saved !== saved) return;
  endUndo();
  try {
    const response = await send('DELETE', MONTH_URL, saved.undo);
    if (!response.ok) throw new Error(`Status ${String(response.status)}`);
  } catch (error: unknown) {
    console.error('Error undoing a month:', error);
    toast({ title: 'No se ha podido deshacer.', variant: 'destructive' });
  }
  notifyEntriesChanged();
}

/** Says what was saved. The message stays when the owner opens another page. */
function offerUndo(mes: string, saved: SavedMonth) {
  endUndo();
  const count = saved.saved || saved.confirmed;
  const done = `${saved.saved ? 'guardado' : 'confirmado'}${count === 1 ? '' : 's'}`;
  const amounts = saved.new_amounts.map(
    ({ name, importe }) => `${name} ${formatCurrency(importe)}`,
  );
  const { dismiss } = toast({
    title: `${payments(count)} ${done} en ${monthName(mes)}`,
    description:
      amounts.length > 0
        ? `Importe nuevo para la próxima vez: ${amounts.join(', ')}`
        : undefined,
    // Another message does not take its place; the timer ends it.
    duration: Infinity,
    action: (
      <ToastAction
        data-shortcut="undo"
        altText="Deshacer"
        onClick={() => void undoSave(saved)}
      >
        Deshacer
      </ToastAction>
    ),
  });
  last = { saved, dismiss, timer: setTimeout(endUndo, UNDO_WINDOW_MS) };
}

/* ─── The month on screen ────────────────────────────────────────────────── */

interface Shown {
  /** Null before the first answer, and when it could not load. */
  month: Month | null;
  failed?: boolean;
}

const NOTHING: Shown = { month: null };

async function loadMonth(mes: string): Promise<Shown> {
  try {
    const response = await fetch(`${MONTH_URL}?mes=${mes}`);
    if (!response.ok) throw new Error(`Status ${String(response.status)}`);
    return { month: (await response.json()) as Month };
  } catch (error: unknown) {
    console.error('Error loading a month:', error);
    return { month: null, failed: true };
  }
}

/** One month of Recurrentes, with what the owner ticked and typed in it. */
export function useMonth(mes: string) {
  const [version, setVersion] = useState(0);
  // Each version is another `load`. So the list knows that its rows are old, and
  // a month that cannot load again is not shown as if it were right.
  const load = useCallback(
    async () => await loadMonth(mes),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- see above
    [mes, version],
  );
  const { rows: shown, areOld } = useListRows(load, NOTHING);
  const reload = useCallback(() => setVersion((count) => count + 1), []);
  useEntriesChanged(reload);

  const changes = useSyncExternalStore(subscribe, getKept, getKept);
  const typed = useMemo(
    () =>
      new Map(
        [...changes].flatMap(([key, { typed: text }]) =>
          text === undefined ? [] : [[key, readEuros(text)] as const],
        ),
      ),
    [changes],
  );

  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ mes: string; text: string } | null>(
    null,
  );
  /**
   * The answer whose rows were sent. It changes at once, and the screen only
   * later: so a second press in between sends nothing, and neither do the old
   * rows that stay on screen until the new ones are there.
   */
  const sentFrom = useRef<Shown | null>(null);

  async function request(
    method: string,
    url: string,
    body: SaveRequest | RowRequest,
    onDone: (response: Response) => Promise<void> | void,
  ) {
    if (sentFrom.current === shown || areOld) return;
    sentFrom.current = shown;
    setSending(true);
    setError(null);
    try {
      const response = await send(method, url, body);
      if (REFUSED.has(response.status)) {
        const refusal = (await response.json()) as { error: string };
        setError({ mes, text: refusal.error });
      } else if (response.ok) {
        await onDone(response);
      } else {
        throw new Error(`Status ${String(response.status)}`);
      }
      notifyEntriesChanged();
    } catch (cause: unknown) {
      console.error('Error saving a month:', cause);
      sentFrom.current = null;
      setError({ mes, text: NOT_SAVED });
    } finally {
      setSending(false);
    }
  }

  return {
    month: shown.month,
    failed: shown.failed === true,
    /** Nothing may be changed or sent: a request runs, or the rows are old. */
    busy: sending || areOld,
    error: error?.mes === mes ? error.text : null,
    reload,
    /** What stands in the fields that the owner changed, by rowKey. */
    typed,
    isTicked,
    importeOf,
    /** The text in the field of an open row. Undefined: not touched. */
    textOf: (row: MonthRow) => changes.get(rowKey(row))?.typed,
    setTicked: (rows: readonly MonthRow[], ticked: boolean) =>
      keep(rows, { unticked: !ticked }),
    setText: (row: MonthRow, text: string | undefined) =>
      keep([row], { typed: text }),
    save: async ({ mes: of, rows }: Month) => {
      const ticked = rows.filter(isTicked);
      const body: SaveRequest = {
        mes: of,
        rows: ticked.map((row) => ({
          record_id: row.record_id,
          due_date: row.due_date,
          seen: row.importe,
          importe: importeOf(row),
        })),
        found: rows.flatMap(({ state, entry, record_id, due_date }) =>
          state === 'found' && entry
            ? [{ record_id, due_date, entry_id: entry.id }]
            : [],
        ),
      };
      await request('POST', MONTH_URL, body, async (response) => {
        const saved = (await response.json()) as SavedMonth;
        forget(ticked);
        offerUndo(of, saved);
      });
    },
    changeRow: async (row: MonthRow, body: RowRequest) =>
      await request('PUT', `${MONTH_URL}/row`, body, () => forget([row])),
  };
}

export type MonthState = ReturnType<typeof useMonth>;
