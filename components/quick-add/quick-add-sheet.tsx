'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { format, isThisYear, isToday, isYesterday } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  Delete,
  Loader2,
  NotebookPen,
  Plus,
  TrendingUp,
  UserRound,
  X,
} from 'lucide-react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import {
  startTransition,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';

import { QuickEntryBar } from '@/components/ai/QuickEntryBar';
import { ReceiptUpload } from '@/components/ai/ReceiptUpload';
import { focusFirstField } from '@/components/shortcuts/first-field';
import { moveWithArrows } from '@/components/shortcuts/move-with-arrows';
import { reachedWithKeys } from '@/components/shortcuts/reached-with-keys';
import { SaveHint } from '@/components/shortcuts/save-hint';
import { rememberOpener, returnFocus } from '@/components/ui/dialog';
import { notifyEntriesChanged } from '@/hooks/use-entries-changed';
import { toast } from '@/hooks/use-toast';
import { createEntry } from '@/lib/actions';
import { cn, formatCurrency, shouldSplitTransaction } from '@/lib/utils';

import { CategoryTile, paymentIcon } from './category-icon';
import {
  loadMemory,
  orderOptions,
  rememberSave,
  type QuickAddMemory,
} from './memory';

type Accion = 'Gasto' | 'Ingreso' | 'Inversión';
type Mode = 'form' | 'ai' | 'receipt';
type Field = 'cantidad' | 'que' | 'tipo' | 'plataforma_pago' | 'fecha';

type Hints = {
  tipoAccion: Record<string, string>;
  byQue: Record<string, { tipo: string; plataforma_pago: string }>;
};

type Options = {
  hints: Hints | null;
  tipo: string[];
  que: string[];
  plataforma_pago: string[];
  quien: string[];
};

const ACCIONES: { value: Accion; icon: typeof ArrowUpRight }[] = [
  { value: 'Gasto', icon: ArrowUpRight },
  { value: 'Ingreso', icon: ArrowDownLeft },
  { value: 'Inversión', icon: TrendingUp },
];

const FIELD_LABEL: Record<Field, string> = {
  cantidad: 'importe',
  que: 'qué',
  tipo: 'categoría',
  plataforma_pago: 'pago',
  fecha: 'fecha',
};

const SAVE_VERB: Record<Accion, string> = {
  Gasto: 'Guardar gasto',
  Ingreso: 'Guardar ingreso',
  Inversión: 'Guardar inversión',
};

const SAVED_TITLE: Record<Accion, string> = {
  Gasto: 'Gasto guardado',
  Ingreso: 'Ingreso guardado',
  Inversión: 'Inversión guardada',
};

const NO_OPTIONS: Options = {
  hints: null,
  tipo: [],
  que: [],
  plataforma_pago: [],
  quien: ['Yo'],
};
const NOTHING_PICKED = { tipo: false, plataforma_pago: false };

const MAX_INT_DIGITS = 7;

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

/** For a pill around an invisible field: the pill shows the ring. */
const PILL_FOCUS_RING =
  'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background';

/** "12,5" and "12.5" -> 12.5; "" -> 0. Dots of thousands are not kept. */
function parseAmount(raw: string) {
  const n = parseFloat(raw.replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

/** Group thousands while typing, keeping the user's partial decimals. */
function displayAmount(raw: string) {
  if (!raw) return { int: '0', dec: '' };
  const [i, d] = raw.split(/[.,]/) as [string, string?];
  const int = (i || '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return { int, dec: d === undefined ? '' : `,${d}` };
}

/** The lists of choices, or null when they cannot be loaded. */
async function fetchOptions(): Promise<Options | null> {
  try {
    const response = await fetch('/api/options');
    if (!response.ok) return null;
    const data: Partial<Options> = await response.json();
    return {
      hints: data.hints ?? null,
      tipo: data.tipo ?? [],
      que: data.que ?? [],
      plataforma_pago: data.plataforma_pago ?? [],
      quien: data.quien?.length ? data.quien : ['Yo'],
    };
  } catch {
    return null;
  }
}

/** This device's last save of a qué wins; otherwise fall back to history. */
function lastSaveOf(
  que: string,
  memory: QuickAddMemory | null,
  options: Options | null,
) {
  const key = que.trim().toLowerCase();
  return memory?.byQue[key] ?? options?.hints?.byQue[key];
}

/** For a record that is gone from the screen. */
function tellNotSaved(name: string) {
  toast({
    variant: 'destructive',
    duration: Infinity,
    title: `No se ha guardado: ${name}`,
    description: 'Vuelve a añadirlo.',
  });
}

function whenLabel(when: Date | null) {
  if (!when) return 'Ahora';
  const time = format(when, 'HH:mm');
  if (isToday(when)) return `Hoy, ${time}`;
  if (isYesterday(when)) return `Ayer, ${time}`;
  const day = isThisYear(when) ? 'd MMM' : 'd MMM yyyy';
  return `${format(when, day, { locale: es })}, ${time}`;
}

/** For a suggestion or a chip that the keys reach: its row scrolls sideways. */
function keepInView(el: HTMLElement | null) {
  el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function toLocalInput(d: Date) {
  return format(d, "yyyy-MM-dd'T'HH:mm");
}

export function QuickAddSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const signedOut = useSession().status === 'unauthenticated';

  const [mode, setMode] = useState<Mode>('form');
  const [options, setOptions] = useState<Options | null>(null);
  const [memory, setMemory] = useState<QuickAddMemory | null>(null);

  const [accion, setAccion] = useState<Accion>('Gasto');
  const [amount, setAmount] = useState('');
  const [que, setQue] = useState('');
  const [tipo, setTipo] = useState('');
  const [plataforma, setPlataforma] = useState('');
  /** What was picked by hand in this record. */
  const [picked, setPicked] = useState(NOTHING_PICKED);
  const [quien, setQuien] = useState('Yo');
  const [now, setNow] = useState(() => new Date());
  /** The last complete date in the field; null is now. */
  const [when, setWhen] = useState<Date | null>(null);
  const [dateMissing, setDateMissing] = useState(false);
  const [nota, setNota] = useState('');
  const [showNota, setShowNota] = useState(false);
  const [adding, setAdding] = useState<'tipo' | 'plataforma_pago' | null>(null);
  const [draft, setDraft] = useState('');
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [flash, setFlash] = useState<Field | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dateRef = useRef<HTMLInputElement>(null);
  const queRef = useRef<HTMLInputElement>(null);
  const notaRef = useRef<HTMLInputElement>(null);
  const tipoRef = useRef<HTMLDivElement>(null);
  const plataformaRef = useRef<HTMLDivElement>(null);
  const amountRef = useRef<HTMLDivElement>(null);
  /** Counts the records: a save can end when its record is gone from the screen. */
  const recordRef = useRef(0);
  /** The newest request for the lists. Null: the next open asks for them. */
  const listsRef = useRef<Promise<Options | null> | null>(null);
  /** What a key has moved the cursor to: the next Enter presses it. */
  const pointedRef = useRef<HTMLElement | null>(null);

  // A fresh record, with the last-used choices preselected so the common case
  // is: amount, qué, save.
  const startRecord = useCallback(() => {
    const mem = loadMemory();
    recordRef.current += 1;
    pointedRef.current = null;
    setMemory(mem);
    setMode('form');
    setAccion((mem.accion as Accion | undefined) ?? 'Gasto');
    setAmount('');
    setQue('');
    setTipo(mem.recentTipos[0] ?? '');
    setPlataforma(mem.plataforma_pago ?? '');
    setPicked(NOTHING_PICKED);
    setQuien(mem.quien ?? 'Yo');
    setNow(new Date());
    setWhen(null);
    setDateMissing(false);
    setNota('');
    setShowNota(false);
    setAdding(null);
    setSuggestOpen(false);
    setHighlight(-1);
    setSaving(false);
    setError(null);
    setFlash(null);
  }, []);

  // Before the next key can arrive, not a moment later.
  useLayoutEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset on open
    startRecord();
    return () => {
      recordRef.current += 1;
    };
  }, [open, startRecord]);

  // The old lists stay in use until the new ones are there.
  const loadLists = useCallback(() => {
    const request = fetchOptions();
    listsRef.current = request;
    void request.then((lists) => {
      if (listsRef.current !== request) return;
      setOptions((old) => lists ?? old ?? NO_OPTIONS);
    });
  }, []);

  // Once per page load, on first open, and again after a save.
  useEffect(() => {
    if (open && !listsRef.current) loadLists();
  }, [open, loadLists]);

  const tipoAccion = options?.hints?.tipoAccion;

  // Categories that belong to the selected action come first, so "Salario"
  // does not sit at the front of the row while recording an expense.
  const tipos = useMemo(() => {
    const all = orderOptions(
      [tipo, ...(memory?.recentTipos ?? [])].filter(Boolean),
      options?.tipo ?? [],
    );
    if (!tipoAccion) return all;
    const fits = (t: string) => !tipoAccion[t] || tipoAccion[t] === accion;
    return [...all.filter(fits), ...all.filter((t) => !fits(t))];
  }, [accion, memory, options, tipo, tipoAccion]);
  const plataformas = useMemo(
    () =>
      orderOptions(
        [plataforma, ...(memory?.recentPlataformas ?? [])].filter(Boolean),
        options?.plataforma_pago ?? [],
      ),
    [memory, options, plataforma],
  );
  const queSuggestions = useMemo(() => {
    const q = que.trim().toLowerCase();
    const all = options?.que ?? [];
    const list = q
      ? all.filter((v) => v.toLowerCase().includes(q) && v.toLowerCase() !== q)
      : all;
    return list.slice(0, 8);
  }, [options, que]);
  const listboxId = useId();
  const optionId = (i: number) => `${listboxId}-option-${i}`;
  const listOpen = suggestOpen && queSuggestions.length > 0;
  const active = listOpen && highlight < queSuggestions.length ? highlight : -1;

  const value = parseAmount(amount);
  // A name in the field of "Otra" counts, also without "Usar": the choice that
  // it replaces is not on screen.
  const typedName = draft.trim();
  const typedTipo = adding === 'tipo' ? typedName : '';
  const typedPlataforma = adding === 'plataforma_pago' ? typedName : '';
  const missing: Field | null =
    value <= 0
      ? 'cantidad'
      : !que.trim()
        ? 'que'
        : !typedTipo && !tipo
          ? 'tipo'
          : !typedPlataforma && !plataforma
            ? 'plataforma_pago'
            : dateMissing
              ? 'fecha'
              : null;
  const split = shouldSplitTransaction(
    typedPlataforma || plataforma,
    nota,
    accion,
  );

  const applyQue = useCallback(
    (next: string) => {
      setQue(next);
      const known = lastSaveOf(next, memory, options);
      if (known) {
        setTipo(known.tipo);
        setPlataforma(known.plataforma_pago);
      }
    },
    [memory, options],
  );

  const pick = useCallback(
    (field: 'tipo' | 'plataforma_pago', next: string) => {
      (field === 'tipo' ? setTipo : setPlataforma)(next);
      setPicked((before) => ({ ...before, [field]: true }));
    },
    [],
  );

  /** The choices once these lists are there. A pick by hand stays. */
  const choose = useCallback(
    (lists: Options | null) => {
      const known = lastSaveOf(que, memory, lists);
      return {
        tipo: known && !picked.tipo ? known.tipo : tipo,
        plataforma_pago:
          known && !picked.plataforma_pago ? known.plataforma_pago : plataforma,
      };
    },
    [memory, picked, plataforma, que, tipo],
  );

  // The lists can arrive after the qué was typed.
  const [usedOptions, setUsedOptions] = useState(options);
  if (options !== usedOptions) {
    setUsedOptions(options);
    const choices = choose(options);
    setTipo(choices.tipo);
    setPlataforma(choices.plataforma_pago);
  }

  // While a date is half typed, the label keeps the last complete one.
  const readDate = (field: HTMLInputElement) => {
    const emptied = !field.value && !field.validity.badInput;
    if (emptied) field.value = toLocalInput(now);
    if (!field.validity.valid) return;
    setWhen(emptied ? null : new Date(field.value));
    setDateMissing(false);
  };

  const chooseAccion = useCallback(
    (next: Accion) => {
      setAccion(next);
      // A category that belongs to another action is almost certainly wrong
      // now; clearing it makes the save button ask for one again.
      if (tipo && tipoAccion?.[tipo] && tipoAccion[tipo] !== next)
        pick('tipo', '');
    },
    [pick, tipo, tipoAccion],
  );

  const press = useCallback((key: string) => {
    setError(null);
    setAmount((prev) => {
      if (key === 'back') return prev.slice(0, -1);
      const [int, dec] = prev.split(/[.,]/) as [string, string?];
      if (key === ',' || key === '.') {
        if (dec === undefined) return `${int || '0'}${key}`;
        return key === ',' ? prev.replace('.', ',') : prev;
      }
      if (dec === undefined) {
        if (int === '0') return key;
        return int.length >= MAX_INT_DIGITS ? prev : prev + key;
      }
      if (dec.length < 2) return prev + key;
      // Three digits after a dot: it was the dot of the thousands.
      const isThousands =
        prev.includes('.') && int !== '0' && int.length + 3 <= MAX_INT_DIGITS;
      return isThousands ? int + dec + key : prev;
    });
  }, []);

  const pointAt = useCallback((field: Field, withKeys: boolean) => {
    setFlash(field);
    window.setTimeout(() => setFlash(null), 900);
    const el =
      field === 'cantidad'
        ? amountRef.current
        : field === 'que'
          ? queRef.current
          : field === 'fecha'
            ? dateRef.current
            : stopOf(
                field === 'tipo' ? tipoRef.current : plataformaRef.current,
              );
    pointedRef.current = withKeys ? el : null;
    // A date field that gets the focus again closes the part being typed.
    if (el !== document.activeElement)
      el?.focus({ preventScroll: field !== 'que' });
    el?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'smooth',
    });
  }, []);

  const save = useCallback(
    async (withKeys: boolean) => {
      if (saving) return;
      const halfDate = dateRef.current?.validity.valid === false;
      // The first lists can still bring the category and the payment.
      const canCome =
        !options && (missing === 'tipo' || missing === 'plataforma_pago');
      const stop = (canCome ? null : missing) ?? (halfDate ? 'fecha' : null);
      if (stop) {
        setDateMissing(halfDate);
        pointAt(stop, withKeys);
        return;
      }
      if (signedOut) {
        setError('Tu sesión ha caducado. Vuelve a iniciar sesión.');
        return;
      }
      setSaving(true);
      setError(null);
      const record = recordRef.current;
      const isOnScreen = () => recordRef.current === record;
      const name = `${que.trim()} · ${formatCurrency(value)}`;
      const fecha = (when ?? new Date()).toISOString();
      const chosen = options
        ? { tipo, plataforma_pago: plataforma }
        : choose(await listsRef.current);
      const choices = {
        tipo: typedTipo || chosen.tipo,
        plataforma_pago: typedPlataforma || chosen.plataforma_pago,
      };
      if (!choices.tipo || !choices.plataforma_pago) {
        if (isOnScreen()) {
          flushSync(() => setSaving(false));
          pointAt(choices.tipo ? 'plataforma_pago' : 'tipo', withKeys);
        } else tellNotSaved(name);
        return;
      }
      const isSplit = shouldSplitTransaction(
        choices.plataforma_pago,
        nota,
        accion,
      );
      // Not after the answer: the next record may start before that.
      rememberSave({ accion, que, quien, ...choices });
      try {
        await createEntry({
          fecha,
          accion,
          que: que.trim(),
          cantidad: isSplit ? value / 2 : value,
          detalle1: nota.trim(),
          detalle2: '',
          quien,
          ...choices,
        });
        // The new qué/category/platform should be selectable next time.
        listsRef.current = null;
        if (isOnScreen()) {
          // At once: a window about to close would swallow the next key.
          flushSync(onClose);
        } else loadLists();
        toast({ title: SAVED_TITLE[accion], description: name });
        router.refresh();
        notifyEntriesChanged();
      } catch {
        if (isOnScreen()) {
          setError(
            'No se ha podido guardar. Revisa tu conexión e inténtalo otra vez.',
          );
        } else tellNotSaved(name);
      } finally {
        if (isOnScreen()) setSaving(false);
      }
    },
    [
      accion,
      choose,
      loadLists,
      missing,
      nota,
      onClose,
      options,
      plataforma,
      pointAt,
      que,
      quien,
      router,
      saving,
      signedOut,
      tipo,
      typedPlataforma,
      typedTipo,
      value,
      when,
    ],
  );

  // Hardware keyboard: digits go to the amount unless a text field has focus.
  useEffect(() => {
    if (!open || mode !== 'form') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (saving && /^(.|Backspace)$/.test(e.key)) {
        e.preventDefault();
        if (e.key.toLowerCase() !== 'n' || e.repeat) return;
        flushSync(startRecord);
        amountRef.current?.focus();
        return;
      }
      const t = e.target as HTMLElement | null;
      if (e.key === 'Enter' && e.repeat) {
        e.preventDefault();
        return;
      }
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) {
        if (e.key === 'Enter' && t.tagName === 'INPUT') {
          e.preventDefault();
          void save(true);
        }
        return;
      }
      // The browser presses the button.
      if (e.key === 'Enter' && t?.closest('button')) {
        const pointed = t === pointedRef.current;
        pointedRef.current = null;
        if (pointed || reachedWithKeys()) return;
      }
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === ',' || e.key === '.') press(e.key);
      else if (e.key === 'Backspace') press('back');
      else if (e.key === 'Enter') {
        e.preventDefault();
        void save(true);
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, mode, press, save, saving, startRecord]);

  // While a record is being saved, this is the next one already.
  const openView = (view: 'ai' | 'receipt') => {
    if (saving) startRecord();
    setMode(view);
  };

  const closeSuggestions = () => {
    setSuggestOpen(false);
    setHighlight(-1);
  };

  const onQueKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const count = queSuggestions.length;
    if (e.key === 'ArrowDown' && count > 0) {
      e.preventDefault();
      setSuggestOpen(true);
      setHighlight(active + 1 >= count ? 0 : active + 1);
    } else if (e.key === 'ArrowUp' && listOpen) {
      e.preventDefault();
      setHighlight(active <= 0 ? count - 1 : active - 1);
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      applyQue(queSuggestions[active]);
      closeSuggestions();
    }
  };

  const commitDraft = () => {
    const v = draft.trim();
    if (v && adding) pick(adding, v);
    setDraft('');
    setAdding(null);
  };

  const openNameField = (field: 'tipo' | 'plataforma_pago') => {
    commitDraft(); // The one of the other row can be open.
    setAdding(field);
  };

  // The cursor goes back to "Otra", the last button of the row.
  const closeNameField = () => {
    const row = adding === 'tipo' ? tipoRef : plataformaRef;
    flushSync(() => setAdding(null));
    // Not when it is in another field.
    if (document.activeElement instanceof HTMLInputElement) return;
    pointedRef.current =
      row.current?.querySelector<HTMLElement>('button:last-child') ?? null;
    pointedRef.current?.focus();
  };

  // The form on /new takes over from the AI and the receipt photo. It can be
  // the page behind the window, so the window closes in one step with the page.
  const review = (query: URLSearchParams) => {
    // The form starts again, also when the answer is the same as the last one.
    query.set('at', String(Date.now()));
    startTransition(() => {
      router.push(`/new?${query.toString()}`);
      onClose();
    });
  };

  const shown = displayAmount(amount);
  const dateLabel = dateMissing ? 'Fecha incompleta' : whenLabel(when);
  // Longer than "24 feb, 14:07": it needs the room of the icons beside it.
  const longDate = dateLabel.length > 13;
  const quienes = options?.quien ?? ['Yo'];

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-[var(--scrim)] animate-fade-in" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            rememberOpener(e);
            focusFirstField(e);
          }}
          onCloseAutoFocus={returnFocus}
          onEscapeKeyDown={(e) => {
            if (listOpen) closeSuggestions();
            else if (adding && mode === 'form') closeNameField();
            else return;
            e.preventDefault();
          }}
          onPointerDownCapture={() => {
            pointedRef.current = null;
          }}
          className={cn(
            'glass-sheet fixed z-[61] flex flex-col overflow-hidden text-foreground outline-none',
            'inset-x-0 bottom-0 max-h-[calc(100dvh-env(safe-area-inset-top)-12px)] rounded-t-[28px] border-t border-hairline-strong animate-sheet-in',
            'sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[420px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[28px] sm:border sm:[animation:pop-in_200ms_ease-out]',
          )}
        >
          {/* Grabber in its own band, clear of the header controls. */}
          <div
            aria-hidden
            className="flex h-4 shrink-0 justify-center pt-2 sm:h-2 sm:pt-0"
          >
            <span className="h-[5px] w-10 rounded-full bg-surface-4 sm:hidden" />
          </div>

          {/* Header: close, when, who, and the two auto-fill shortcuts. */}
          <div className="flex h-12 shrink-0 items-center gap-2 px-4">
            {mode === 'form' ? (
              <DialogPrimitive.Close
                tabIndex={0}
                aria-label="Cerrar"
                className={cn(
                  'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-3 text-subtle transition active:scale-95',
                  FOCUS_RING,
                )}
              >
                <X className="h-[18px] w-[18px]" />
              </DialogPrimitive.Close>
            ) : (
              <button
                type="button"
                tabIndex={0}
                onClick={() => {
                  setMode('form');
                  setDateMissing(false);
                }}
                aria-label="Volver"
                className={cn(
                  'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-3 text-subtle transition active:scale-95',
                  FOCUS_RING,
                )}
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            <DialogPrimitive.Title
              className={cn(
                'text-[15px] font-semibold tracking-[-0.01em]',
                mode === 'form' ? 'sr-only' : 'flex-1 self-center pt-1',
              )}
            >
              {mode === 'form'
                ? 'Nuevo registro'
                : mode === 'ai'
                  ? 'Escribir con IA'
                  : 'Foto de recibo'}
            </DialogPrimitive.Title>
            {mode === 'form' && (
              <>
                <div className="flex min-w-0 flex-1 gap-1.5">
                  <label
                    className={cn(
                      'relative flex h-10 min-w-0 cursor-pointer items-center gap-1.5 rounded-full bg-surface-3 pl-3 pr-2.5 text-[13px] font-semibold',
                      PILL_FOCUS_RING,
                    )}
                  >
                    <CalendarClock
                      className={cn(
                        'h-4 w-4 shrink-0 text-subtle',
                        longDate && 'hidden sm:block',
                      )}
                    />
                    <span
                      className={cn('truncate', dateMissing && 'text-negative')}
                    >
                      {dateLabel}
                    </span>
                    {!longDate && (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-faint" />
                    )}
                    <input
                      // No `value`: when React writes to a date that is half
                      // typed, Firefox empties all of it.
                      key={now.getTime()}
                      defaultValue={toLocalInput(when ?? now)}
                      ref={dateRef}
                      type="datetime-local"
                      // Four digits make a year: the next key goes to the time.
                      min="1000-01-01T00:00"
                      max="9999-12-31T23:59"
                      aria-label="Fecha y hora"
                      onChange={(e) => readDate(e.target)}
                      onKeyUp={(e) => {
                        // The browser reports no change when the last part of
                        // a date is emptied.
                        if (!e.currentTarget.value) readDate(e.currentTarget);
                      }}
                      className="absolute inset-0 cursor-pointer opacity-0"
                    />
                  </label>
                  <label
                    className={cn(
                      'relative flex h-10 min-w-0 cursor-pointer items-center gap-1.5 rounded-full bg-surface-3 pl-3 pr-2.5 text-[13px] font-semibold',
                      PILL_FOCUS_RING,
                    )}
                  >
                    <UserRound className="h-4 w-4 shrink-0 text-subtle" />
                    <span className="truncate">{quien}</span>
                    {!longDate && (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-faint" />
                    )}
                    <select
                      aria-label="Quién"
                      value={quien}
                      onChange={(e) => setQuien(e.target.value)}
                      className="absolute inset-0 cursor-pointer opacity-0"
                    >
                      {orderOptions([quien], quienes).map((q) => (
                        <option key={q} value={q}>
                          {q}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <button
                  type="button"
                  tabIndex={0}
                  onClick={() => openView('ai')}
                  aria-label="Escribir con IA"
                  className={cn(
                    'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-3 text-[13px] font-bold tracking-[0.02em] text-subtle transition hover:text-foreground active:scale-95',
                    FOCUS_RING,
                  )}
                >
                  IA
                </button>
                <button
                  type="button"
                  tabIndex={0}
                  onClick={() => openView('receipt')}
                  aria-label="Foto de recibo"
                  className={cn(
                    'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-3 text-subtle transition hover:text-foreground active:scale-95',
                    FOCUS_RING,
                  )}
                >
                  <Camera className="h-[18px] w-[18px]" />
                </button>
              </>
            )}
          </div>

          {mode === 'ai' && (
            <div className="space-y-3 px-4 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-2">
              <p className="text-sm text-subtle">
                Escribe como hablas. Lo revisarás antes de guardar.
              </p>
              <QuickEntryBar onParsed={review} />
            </div>
          )}

          {mode === 'receipt' && (
            <div className="space-y-3 px-4 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-2">
              <p className="text-sm text-subtle">
                Haz una foto del ticket. Leemos el importe, el comercio y la
                fecha, y lo revisas antes de guardar.
              </p>
              <ReceiptUpload onParsed={review} />
            </div>
          )}

          {mode === 'form' && (
            <>
              <div
                // Firefox makes a box that scrolls a Tab stop of its own.
                tabIndex={-1}
                className="no-scrollbar flex-1 scroll-py-2 overflow-y-auto px-4 pt-1 outline-none"
              >
                {/* Gasto / Ingreso / Inversión */}
                <div
                  role="radiogroup"
                  aria-label="Tipo de movimiento"
                  tabIndex={-1}
                  onKeyDown={(e) => moveWithArrows(e, { pick: true })}
                  className="grid h-10 grid-cols-3 rounded-[13px] bg-surface-3 p-[3px]"
                >
                  {ACCIONES.map(({ value: v, icon: Icon }) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={accion === v}
                      tabIndex={accion === v ? 0 : -1}
                      onClick={() => chooseAccion(v)}
                      className={cn(
                        'flex items-center justify-center gap-1.5 rounded-[10px] text-[14px] font-semibold tracking-[-0.01em] transition-colors',
                        FOCUS_RING,
                        accion === v
                          ? 'bg-foreground text-background'
                          : 'text-subtle',
                      )}
                    >
                      <Icon className="h-4 w-4" strokeWidth={2.2} />
                      {v}
                    </button>
                  ))}
                </div>

                {/* Amount */}
                <div
                  ref={amountRef}
                  data-first-field
                  tabIndex={-1}
                  aria-live="polite"
                  aria-label={`Importe ${shown.int}${shown.dec} euros`}
                  className={cn(
                    'mt-1 flex h-[64px] items-center justify-center rounded-2xl outline-none transition-colors',
                    flash === 'cantidad' && 'bg-negative/10',
                  )}
                >
                  <span
                    className={cn(
                      'display-num text-[56px] font-semibold',
                      !amount && 'text-faint',
                    )}
                  >
                    {shown.int}
                    <span className={cn(!shown.dec && 'hidden')}>
                      {shown.dec}
                    </span>
                  </span>
                  <span className="mx-1.5 h-11 w-[3px] rounded-full bg-primary motion-safe:animate-pulse" />
                  <span className="self-end pb-2 text-[30px] font-medium text-subtle">
                    €
                  </span>
                </div>
                {split && value > 0 && (
                  <p className="-mt-1 mb-1 text-center text-xs text-subtle">
                    Gasto compartido: se guardará tu mitad,{' '}
                    {formatCurrency(value / 2)}
                  </p>
                )}

                {/* Qué, with the optional note tucked inside */}
                <div
                  className={cn(
                    'mt-1 flex h-12 items-center gap-3 rounded-[14px] border bg-surface-3 pl-4 pr-1.5 transition-colors',
                    flash === 'que'
                      ? 'border-negative/70'
                      : 'border-hairline focus-within:border-hairline-strong',
                  )}
                >
                  <label
                    htmlFor="quick-que"
                    className="w-8 shrink-0 text-[13px] text-subtle"
                  >
                    Qué
                  </label>
                  <input
                    id="quick-que"
                    ref={queRef}
                    value={que}
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={listOpen}
                    aria-controls={listboxId}
                    aria-activedescendant={
                      active >= 0 ? optionId(active) : undefined
                    }
                    onChange={(e) => {
                      applyQue(e.target.value);
                      setSuggestOpen(true);
                      setHighlight(-1);
                    }}
                    onKeyDown={onQueKeyDown}
                    onFocus={() => setSuggestOpen(true)}
                    onBlur={() => window.setTimeout(closeSuggestions, 120)}
                    placeholder="Mercadona, cena, gasolina…"
                    autoComplete="off"
                    enterKeyHint="done"
                    maxLength={255}
                    className="min-w-0 flex-1 bg-transparent text-base font-semibold tracking-[-0.01em] outline-none placeholder:font-normal placeholder:text-faint"
                  />
                  {que && (
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label="Borrar qué"
                      onClick={() => {
                        setQue('');
                        queRef.current?.focus();
                      }}
                      className="grid h-9 w-9 place-items-center rounded-full text-faint"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      flushSync(() => setShowNota((s) => !s));
                      notaRef.current?.focus();
                    }}
                    aria-pressed={showNota}
                    tabIndex={0}
                    aria-label="Añadir nota"
                    className={cn(
                      'grid h-9 w-9 place-items-center rounded-[10px] transition-colors',
                      FOCUS_RING,
                      showNota || nota
                        ? 'bg-surface-4 text-foreground'
                        : 'text-faint',
                    )}
                  >
                    <NotebookPen className="h-4 w-4" />
                  </button>
                </div>
                {listOpen && (
                  <div
                    id={listboxId}
                    role="listbox"
                    aria-label="Sugerencias"
                    tabIndex={-1}
                    className="rail -mx-4 mt-2 scroll-pl-4 scroll-pr-7 px-4 outline-none"
                  >
                    {queSuggestions.map((s, i) => (
                      <button
                        key={s}
                        ref={i === active ? keepInView : undefined}
                        id={optionId(i)}
                        type="button"
                        role="option"
                        aria-selected={i === active}
                        tabIndex={-1}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          applyQue(s);
                          setHighlight(-1);
                          queRef.current?.blur();
                        }}
                        className={cn(
                          'h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold',
                          i === active
                            ? 'bg-foreground text-background'
                            : 'bg-surface-4',
                        )}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
                {showNota && (
                  <input
                    ref={notaRef}
                    aria-label="Nota"
                    value={nota}
                    onChange={(e) => setNota(e.target.value)}
                    placeholder="Nota opcional"
                    maxLength={255}
                    className="mt-2 h-11 w-full rounded-[14px] border border-hairline bg-surface-3 px-4 text-[15px] outline-none placeholder:text-faint focus:border-hairline-strong"
                  />
                )}

                {/* Categoría */}
                <ChipRow
                  label="Categoría"
                  innerRef={tipoRef}
                  flashing={flash === 'tipo'}
                  loading={!options}
                  adding={adding === 'tipo'}
                  draft={draft}
                  onDraft={setDraft}
                  onCommit={commitDraft}
                  onAdd={() => openNameField('tipo')}
                  options={tipos}
                  value={tipo}
                  onPick={(t) => pick('tipo', t)}
                  renderIcon={(t) => <CategoryTile name={t} size="sm" />}
                />

                {/* Pago */}
                <ChipRow
                  label={accion === 'Ingreso' ? 'Cobro' : 'Pago'}
                  innerRef={plataformaRef}
                  flashing={flash === 'plataforma_pago'}
                  loading={!options}
                  adding={adding === 'plataforma_pago'}
                  draft={draft}
                  onDraft={setDraft}
                  onCommit={commitDraft}
                  onAdd={() => openNameField('plataforma_pago')}
                  options={plataformas}
                  value={plataforma}
                  onPick={(p) => pick('plataforma_pago', p)}
                  renderIcon={(p) => {
                    const Icon = paymentIcon(p);
                    return (
                      <span className="grid h-7 w-7 place-items-center rounded-[9px] bg-surface-4 text-subtle">
                        <Icon className="h-3.5 w-3.5" strokeWidth={2} />
                      </span>
                    );
                  }}
                />

                {/* Keypad */}
                <div className="mt-3 grid grid-cols-3 gap-1.5 pb-1">
                  {[
                    '1',
                    '2',
                    '3',
                    '4',
                    '5',
                    '6',
                    '7',
                    '8',
                    '9',
                    ',',
                    '0',
                    'back',
                  ].map((k) => (
                    <button
                      key={k}
                      type="button"
                      tabIndex={-1}
                      onClick={() => press(k)}
                      aria-label={
                        k === 'back' ? 'Borrar' : k === ',' ? 'Coma decimal' : k
                      }
                      className="grid h-[52px] place-items-center rounded-2xl bg-surface-3 text-[26px] font-medium tracking-[-0.02em] transition-[background-color,transform] duration-100 active:scale-[0.96] active:bg-surface-4 [@media(max-height:820px)]:h-12 [@media(max-height:720px)]:h-11"
                    >
                      {k === 'back' ? (
                        <Delete
                          className="h-6 w-6 text-subtle"
                          strokeWidth={1.75}
                        />
                      ) : k === ',' ? (
                        // The comma glyph sits on the baseline; lift it to
                        // the optical centre like the digits.
                        <span className="-translate-y-1.5">,</span>
                      ) : (
                        k
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* Save */}
              <div className="shrink-0 px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-2">
                {error && (
                  <p
                    role="alert"
                    className="mb-2 text-center text-sm text-negative"
                  >
                    {error}
                  </p>
                )}
                <button
                  type="button"
                  data-shortcut="save"
                  tabIndex={0}
                  // A key press arrives as a click with detail 0.
                  onClick={(e) => void save(e.detail === 0)}
                  disabled={saving}
                  className={cn(
                    'flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl text-[17px] font-bold [@media(max-height:720px)]:h-[52px] tracking-[-0.02em] transition-[background-color,transform] active:scale-[0.98]',
                    FOCUS_RING,
                    missing
                      ? 'bg-surface-4 text-subtle'
                      : 'bg-primary text-primary-foreground',
                  )}
                >
                  {saving ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : missing ? (
                    <>Falta: {FIELD_LABEL[missing]}</>
                  ) : (
                    <>
                      <Check className="h-5 w-5" strokeWidth={2.6} />
                      {SAVE_VERB[accion]}
                      <span className="h-1 w-1 rounded-full bg-current opacity-40" />
                      <span className="num">{formatCurrency(value)}</span>
                      <SaveHint />
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** What Tab reaches in a row of chips: its name field, or the stop of the row. */
function stopOf(row: HTMLElement | null) {
  return row?.querySelector<HTMLElement>('input, button[tabindex="0"]') ?? null;
}

function Chip({
  selected,
  isStop,
  onPick,
  children,
}: {
  selected: boolean;
  isStop: boolean;
  onPick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      tabIndex={isStop ? 0 : -1}
      onClick={(e) => {
        const chip = e.currentTarget;
        // The chosen chip jumps to the front: scroll after that.
        flushSync(onPick);
        // A key press arrives as a click with detail 0.
        if (e.detail === 0) keepInView(chip);
      }}
      className={cn(
        'flex h-11 shrink-0 items-center gap-2 rounded-[14px] border pl-2 pr-3.5 text-[14px] font-semibold tracking-[-0.01em] transition-colors [@media(max-height:700px)]:h-10',
        FOCUS_RING,
        selected
          ? 'border-foreground bg-foreground text-background'
          : 'border-hairline bg-surface-3',
      )}
    >
      {children}
    </button>
  );
}

function ChipRow({
  label,
  innerRef,
  flashing,
  loading,
  adding,
  draft,
  onDraft,
  onCommit,
  onAdd,
  options,
  value,
  onPick,
  renderIcon,
}: {
  label: string;
  innerRef: React.RefObject<HTMLDivElement | null>;
  flashing: boolean;
  loading: boolean;
  adding: boolean;
  draft: string;
  onDraft: (v: string) => void;
  onCommit: () => void;
  onAdd: () => void;
  options: string[];
  value: string;
  onPick: (v: string) => void;
  renderIcon: (v: string) => React.ReactNode;
}) {
  const shownOptions = loading ? [] : options;
  const stop = shownOptions.includes(value) ? value : shownOptions.at(0);

  // The name field goes away with the cursor in it. Radix would put the focus
  // on the window, so move it in the same commit.
  const wasAdding = useRef(adding);
  useLayoutEffect(() => {
    const closed = wasAdding.current && !adding;
    wasAdding.current = adding;
    // The name field of the other row may have just opened.
    if (closed && !(document.activeElement instanceof HTMLInputElement)) {
      stopOf(innerRef.current)?.focus();
    }
  }, [adding, innerRef]);

  return (
    <div ref={innerRef} className="mt-2.5">
      {adding ? (
        <div className="flex gap-2">
          <input
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- the field appears after pressing add
            autoFocus
            aria-label={`Añadir ${label.toLowerCase()}`}
            value={draft}
            onChange={(e) => onDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (!e.repeat) onCommit();
              }
            }}
            maxLength={255}
            placeholder="Escribe un nombre"
            className="h-11 min-w-0 flex-1 rounded-[14px] border border-hairline-strong bg-surface-3 px-4 text-[15px] outline-none placeholder:text-faint"
          />
          <button
            type="button"
            tabIndex={0}
            onClick={onCommit}
            className={cn(
              'h-11 rounded-[14px] bg-foreground px-4 text-sm font-semibold text-background',
              FOCUS_RING,
            )}
          >
            Usar
          </button>
        </div>
      ) : (
        <div
          role="group"
          aria-label={label}
          className="-mr-4 flex items-center"
        >
          {/* Pinned outside the scroller so it never slides away. */}
          <span
            aria-hidden
            className={cn(
              'w-[64px] shrink-0 text-[12px] font-medium leading-tight transition-colors',
              flashing ? 'text-negative' : 'text-subtle',
            )}
          >
            {label}
          </span>
          {/* The rail cuts off what sticks out: 4px of room for the focus ring. */}
          <div
            role="presentation"
            // Firefox makes a box that scrolls a Tab stop of its own.
            tabIndex={-1}
            onKeyDown={moveWithArrows}
            onFocus={(e) => {
              if (reachedWithKeys()) keepInView(e.target);
            }}
            className="rail rail-end -my-0.5 -ml-1 min-w-0 flex-1 scroll-pl-1 scroll-pr-8 py-1 pl-1 pr-4 outline-none has-[:focus-visible]:pr-8"
          >
            {loading &&
              [0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="h-11 w-28 shrink-0 animate-pulse rounded-[14px] bg-surface-3"
                />
              ))}
            {shownOptions.map((option) => (
              <Chip
                key={option}
                selected={option === value}
                isStop={option === stop}
                onPick={() => onPick(option)}
              >
                {renderIcon(option)}
                {option}
              </Chip>
            ))}
            <button
              type="button"
              tabIndex={stop === undefined ? 0 : -1}
              onClick={onAdd}
              className={cn(
                'flex h-11 shrink-0 items-center gap-1.5 rounded-[14px] border border-dashed border-hairline-strong px-3.5 text-[14px] font-medium text-subtle',
                FOCUS_RING,
              )}
            >
              <Plus className="h-4 w-4" />
              Otra
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
