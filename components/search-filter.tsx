'use client';

import { endOfMonth, startOfMonth, subMonths } from 'date-fns';
import { CalendarDays, ChevronDown, SearchIcon, Tag, X } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';

import { useGoTo } from '@/components/shortcuts/page-change';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { MAX_TAGS } from '@/lib/entries/tags';
import {
  dropTypedWord,
  foldText,
  parseTagMatch,
  parseTagParams,
  suggestTags,
} from '@/lib/search-text';
import { cn } from '@/lib/utils';

interface SearchFilterProps {
  defaultValues?: {
    search?: string;
    accion?: string;
    fromDate?: Date;
    toDate?: Date;
  };
  onSearch?: (filters: {
    search: string;
    accion: string;
    from?: Date;
    to?: Date;
  }) => void;
  showActionFilter?: boolean;
  className?: string;
  /** The tags the tag sheet offers, most used first. */
  tagOptions?: string[];
}

type Filters = {
  search: string;
  accion: string;
  fromDate?: Date;
  toDate?: Date;
};

const ACCIONES = [
  { value: 'todos', label: 'Todos' },
  { value: 'Gasto', label: 'Gastos' },
  { value: 'Ingreso', label: 'Ingresos' },
  { value: 'Inversión', label: 'Inversiones' },
];

/** The URL parameters this bar sets and shows. */
const OWNED_PARAMS = [
  'search',
  'accion',
  'from',
  'to',
  'tag',
  'tagMatch',
] as const;

const PRESETS = [
  { months: 1, label: 'Este mes' },
  { months: 3, label: '3 meses' },
  { months: 6, label: '6 meses' },
  { months: 12, label: '1 año' },
];

const MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

/** yyyy-mm-dd in local time (the URL format for from/to). */
function toYMD(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Parse a yyyy-mm-dd URL value as a local calendar day. */
function fromYMD(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function presetRange(months: number) {
  const now = new Date();
  return {
    fromDate: startOfMonth(subMonths(now, months - 1)),
    toDate: endOfMonth(now),
  };
}

function sameDay(a?: Date, b?: Date) {
  return Boolean(a && b && toYMD(a) === toYMD(b));
}

function rangeLabel(from?: Date, to?: Date) {
  const fmt = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  if (from && to) return `${fmt(from)} – ${fmt(to)}`;
  if (from) return `Desde ${fmt(from)}`;
  if (to) return `Hasta ${fmt(to)}`;
  return 'Fechas';
}

function Chip({
  active,
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        'inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[13px] lg:px-3 font-semibold tracking-[-0.01em] transition-[background-color,color,border-color,transform] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active
          ? 'bg-foreground text-background'
          : 'bg-surface-2 text-subtle hover:bg-surface-3 hover:text-foreground',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/**
 * Records search + filters. A search field and a rail of chips that apply
 * immediately (type, period presets, custom dates in a sheet). Filters live
 * in the URL: search, accion, from, to, and page resets to 1 on every change.
 * Tags live in the URL as one `tag` parameter each, with `tagMatch=any` for
 * "any of them" (absent for "all of them"). A tag tapped on a record sets a
 * single `tag`; each selected tag shows as a chip that removes only it.
 */
export function SearchFilter({
  defaultValues,
  onSearch,
  showActionFilter = true,
  className = '',
  tagOptions = [],
}: SearchFilterProps) {
  const goTo = useGoTo();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initialFilters = (): Filters => ({
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty-string prop/URL values must fall through to the next source
    search: defaultValues?.search || searchParams.get('search') || '',
    accion:
      defaultValues?.accion ??
      // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty URL param must fall back to 'todos'
      (searchParams.get('accion') || 'todos'),
    fromDate: defaultValues?.fromDate ?? fromYMD(searchParams.get('from')),
    toDate: defaultValues?.toDate ?? fromYMD(searchParams.get('to')),
  });
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const selectedTags = parseTagParams(searchParams.getAll('tag'));
  const tagMatch = parseTagMatch(searchParams.get('tagMatch'));

  // The URL can change from outside the bar, such as a tag tapped in a
  // record's sheet: show the filters it now holds. Only the values this bar
  // owns count, so paging or sorting keeps a search typed but not submitted.
  const owned = OWNED_PARAMS.map((key) =>
    key === 'tag'
      ? searchParams.getAll('tag').join('\u0001')
      : (searchParams.get(key) ?? ''),
  ).join('\n');
  const [shownOwned, setShownOwned] = useState(owned);
  if (owned !== shownOwned) {
    setShownOwned(owned);
    setFilters(initialFilters());
  }
  const [datesOpen, setDatesOpen] = useState(false);
  const [draft, setDraft] = useState({ from: '', to: '' });
  const [tagsOpen, setTagsOpen] = useState(false);
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const [tagQuery, setTagQuery] = useState('');
  // Tag suggestions under the search box: open while the person types,
  // closed on blur, Escape, submit and after a pick.
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  // The search just sent; the address has it only once the next page arrives.
  const [sentSearch, setSentSearch] = useState<string | null>(null);
  const searchApplied =
    filters.search === (searchParams.get('search') ?? '') ||
    filters.search === sentSearch;
  const listboxId = useId();
  const suggestions = suggestOpen
    ? suggestTags(filters.search, tagOptions, selectedTags)
    : [];
  const active = highlight < suggestions.length ? highlight : -1;
  const optionId = (i: number) => `${listboxId}-option-${i}`;

  const apply = (next: Filters) => {
    setFilters(next);
    setSentSearch(next.search);
    const { search, accion, fromDate, toDate } = next;
    if (onSearch) {
      onSearch({ search, accion, from: fromDate, to: toDate });
      return;
    }
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    if (search) params.set('search', search);
    else params.delete('search');
    if (accion && accion !== 'todos') params.set('accion', accion);
    else params.delete('accion');
    if (fromDate) params.set('from', toYMD(fromDate));
    else params.delete('from');
    if (toDate) params.set('to', toYMD(toDate));
    else params.delete('to');
    // reset pagination when applying filters
    params.set('page', '1');
    goTo(`${pathname}?${params.toString()}`);
  };

  const handleReset = () => {
    setFilters({ search: '', accion: 'todos' });
    if (onSearch) {
      onSearch({ search: '', accion: 'todos' });
      return;
    }
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    params.delete('search');
    params.delete('accion');
    params.delete('from');
    params.delete('to');
    params.delete('tag');
    params.delete('tagMatch');
    params.set('page', '1');
    goTo(`${pathname}?${params.toString()}`);
  };

  /** Sets the tags; with `search`, also the search text, in one navigation. */
  const pushTags = (tags: string[], match: 'all' | 'any', search?: string) => {
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    if (search !== undefined) {
      if (search) params.set('search', search);
      else params.delete('search');
    }
    params.delete('tag');
    for (const t of tags) params.append('tag', t);
    if (tags.length >= 2 && match === 'any') params.set('tagMatch', 'any');
    else params.delete('tagMatch');
    params.set('page', '1');
    goTo(`${pathname}?${params.toString()}`);
  };

  const closeSuggestions = () => {
    setSuggestOpen(false);
    setHighlight(-1);
  };

  /** Adds a suggested tag and takes the typed word out of the search. */
  const pickSuggestion = (tag: string) => {
    const search = dropTypedWord(filters.search);
    closeSuggestions();
    setFilters((prev) => ({ ...prev, search }));
    setSentSearch(search);
    pushTags([...selectedTags, tag], tagMatch, search);
  };

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const count = suggestions.length;
    if (e.key === 'Escape') {
      if (count === 0) return;
      // A search input clears its text on Escape: keep the text.
      e.preventDefault();
      closeSuggestions();
    } else if (e.key === 'ArrowDown' && count > 0) {
      e.preventDefault();
      setHighlight(active + 1 >= count ? 0 : active + 1);
    } else if (
      e.key === 'ArrowDown' &&
      !suggestOpen &&
      !searchApplied &&
      suggestTags(filters.search, tagOptions, selectedTags).length > 0
    ) {
      // Closed after Escape or a blur: ArrowDown opens it again. After a
      // search it is left alone, so that it can go to the first row.
      e.preventDefault();
      setSuggestOpen(true);
      setHighlight(0);
    } else if (e.key === 'ArrowUp' && count > 0) {
      e.preventDefault();
      setHighlight(active <= 0 ? count - 1 : active - 1);
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      pickSuggestion(suggestions[active]);
    }
  };

  const openTags = () => {
    setDraftTags(selectedTags);
    setTagQuery('');
    setTagsOpen(true);
  };

  const toggleDraftTag = (t: string) =>
    setDraftTags((prev) =>
      prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t],
    );

  // A selected tag the user has no record tag list for (it came from a link)
  // still shows in the sheet, ticked.
  const sheetTags = [
    ...tagOptions,
    ...selectedTags.filter((t) => !tagOptions.includes(t)),
  ];
  const foldedQuery = foldText(tagQuery.trim());
  const visibleTags = sheetTags.filter((t) =>
    foldText(t).includes(foldedQuery),
  );

  const activePreset = PRESETS.find((p) => {
    const r = presetRange(p.months);
    return (
      sameDay(filters.fromDate, r.fromDate) && sameDay(filters.toDate, r.toDate)
    );
  });
  const customRange =
    !activePreset && Boolean(filters.fromDate ?? filters.toDate);
  const hasFilters =
    selectedTags.length > 0 ||
    Boolean(filters.search) ||
    filters.accion !== 'todos' ||
    Boolean(filters.fromDate ?? filters.toDate);

  const openDates = () => {
    setDraft({
      from: filters.fromDate ? toYMD(filters.fromDate) : '',
      to: filters.toDate ? toYMD(filters.toDate) : '',
    });
    setDatesOpen(true);
  };

  const invalidRange = Boolean(draft.from && draft.to && draft.from > draft.to);

  // Sentinel just above the sticky bar: once it leaves the viewport the bar
  // is stuck and content is scrolling under it.
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) =>
      setStuck(!entry.isIntersecting),
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <>
      <div ref={sentinelRef} aria-hidden className="h-px md:hidden" />
      <div
        className={cn(
          // Sticky glass bar on mobile; the ::before paints the status-bar
          // safe area so rows never show through above it.
          // Same tone as the page at rest; the hairline only appears once
          // content scrolls under the bar.
          'glass sticky top-0 z-30 -mx-4 border-b bg-background/80 px-4 pb-3 pt-2 transition-[border-color] duration-200 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top)] before:bg-background',
          stuck ? 'border-hairline' : 'border-transparent',
          'md:static md:mx-0 md:mb-2 md:border-0 md:bg-transparent md:px-0 md:pt-0 md:pb-4 md:backdrop-blur-none md:before:hidden',
          className,
        )}
      >
        <div className="flex flex-col gap-3">
          <form
            role="search"
            className="relative md:max-w-md"
            onSubmit={(e) => {
              e.preventDefault();
              closeSuggestions();
              apply(filters);
            }}
          >
            <button
              type="submit"
              aria-label="Aplicar filtros"
              className="absolute left-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-faint transition-colors hover:text-foreground"
            >
              <SearchIcon className="h-[18px] w-[18px]" />
            </button>
            <Input
              type="search"
              role="combobox"
              enterKeyHint="search"
              data-shortcut="search"
              aria-label="Buscar registros"
              aria-autocomplete="list"
              aria-expanded={suggestions.length > 0}
              aria-controls={listboxId}
              aria-activedescendant={active >= 0 ? optionId(active) : undefined}
              autoComplete="off"
              placeholder="Buscar por texto o etiqueta..."
              value={filters.search}
              onChange={(e) => {
                setFilters((prev) => ({ ...prev, search: e.target.value }));
                setSentSearch(null);
                setSuggestOpen(true);
                setHighlight(-1);
              }}
              onKeyDown={onSearchKeyDown}
              onBlur={closeSuggestions}
              className="h-11 pl-10 pr-10 [&::-webkit-search-cancel-button]:hidden"
            />
            {suggestions.length > 0 && (
              <div
                id={listboxId}
                role="listbox"
                aria-label="Etiquetas sugeridas"
                className="absolute inset-x-0 top-full z-40 mt-2 overflow-hidden rounded-[20px] border border-hairline bg-surface p-1 shadow-lg"
              >
                {suggestions.map((t, i) => (
                  // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- the focus stays in the search box, which handles the keys (aria-activedescendant)
                  <div
                    key={t}
                    id={optionId(i)}
                    role="option"
                    aria-selected={i === active}
                    // Keep the focus in the box, so its blur does not close
                    // the list before the click lands.
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHighlight(i)}
                    onClick={() => pickSuggestion(t)}
                    className={cn(
                      'flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl px-3 text-[15px]',
                      i === active && 'bg-surface-3',
                    )}
                  >
                    <Tag className="h-4 w-4 shrink-0 text-subtle" aria-hidden />
                    <span className="text-subtle">Etiqueta:</span>{' '}
                    <span className="min-w-0 truncate font-semibold">{t}</span>
                  </div>
                ))}
              </div>
            )}
            {filters.search && (
              <button
                type="button"
                aria-label="Borrar búsqueda"
                onClick={() => apply({ ...filters, search: '' })}
                className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-faint hover:text-foreground"
              >
                <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-surface-4 text-background">
                  <X className="h-3 w-3" strokeWidth={3} />
                </span>
              </button>
            )}
          </form>

          <div
            className="rail -mx-4 px-4 md:mx-0 md:min-w-0 md:flex-1 md:flex-wrap md:overflow-visible md:px-0 md:[mask-image:none] md:[-webkit-mask-image:none] lg:flex-nowrap"
            role="toolbar"
            aria-label="Filtros"
          >
            {/* On a phone and a tablet the chips sit straight in the rail. From
                lg they scroll in one line here, so "Limpiar" stays in view at
                the end of the row. */}
            <div className="contents lg:flex lg:min-w-0 lg:flex-1 lg:gap-2 lg:overflow-x-auto lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden">
              <Chip
                active={selectedTags.length > 0}
                onClick={openTags}
                aria-haspopup="dialog"
              >
                <Tag className="h-3.5 w-3.5" aria-hidden />
                {selectedTags.length > 0
                  ? `Etiquetas (${selectedTags.length})`
                  : 'Etiquetas'}
                <ChevronDown className="h-3.5 w-3.5 opacity-60" aria-hidden />
              </Chip>
              {showActionFilter && (
                <>
                  {ACCIONES.map((a) => (
                    <Chip
                      key={a.value}
                      active={filters.accion === a.value}
                      onClick={() => apply({ ...filters, accion: a.value })}
                    >
                      {a.label}
                    </Chip>
                  ))}
                </>
              )}
              {PRESETS.map((p) => (
                <Chip
                  key={p.months}
                  active={activePreset === p}
                  onClick={() =>
                    apply(
                      activePreset === p
                        ? { ...filters, fromDate: undefined, toDate: undefined }
                        : { ...filters, ...presetRange(p.months) },
                    )
                  }
                >
                  {p.label}
                </Chip>
              ))}
              <Chip
                active={customRange}
                onClick={openDates}
                aria-haspopup="dialog"
              >
                <CalendarDays className="h-3.5 w-3.5" aria-hidden />
                <span className="num">
                  {customRange
                    ? rangeLabel(filters.fromDate, filters.toDate)
                    : 'Fechas'}
                </span>
                <ChevronDown className="h-3.5 w-3.5 opacity-60" aria-hidden />
              </Chip>
            </div>
            {hasFilters && (
              <Chip onClick={handleReset} className="text-foreground">
                <X className="h-3.5 w-3.5" aria-hidden />
                Limpiar
              </Chip>
            )}
          </div>

          {selectedTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <ul
                className="flex min-w-0 flex-wrap gap-2"
                aria-label="Etiquetas elegidas"
              >
                {selectedTags.map((t) => (
                  <li
                    key={t}
                    className="inline-flex h-9 min-w-0 max-w-[14rem] items-center gap-1.5 rounded-full bg-surface-3 pl-3 pr-1 text-[13px] font-semibold tracking-[-0.01em] text-foreground"
                  >
                    <Tag
                      className="h-3.5 w-3.5 shrink-0 text-subtle"
                      aria-hidden
                    />
                    <span className="truncate">{t}</span>
                    <button
                      type="button"
                      aria-label={`Quitar etiqueta ${t}`}
                      onClick={() =>
                        pushTags(
                          selectedTags.filter((x) => x !== t),
                          tagMatch,
                        )
                      }
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-subtle transition-colors hover:bg-surface-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
              {selectedTags.length >= 2 && (
                <div
                  role="radiogroup"
                  aria-label="Coincidir etiquetas"
                  className="inline-flex h-9 items-center rounded-full bg-surface-2 p-1 text-[13px] font-semibold"
                >
                  {(
                    [
                      ['all', 'Todas'],
                      ['any', 'Cualquiera'],
                    ] as const
                  ).map(([value, label]) => (
                    <label
                      key={value}
                      className={cn(
                        'inline-flex h-7 cursor-pointer items-center rounded-full px-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                        tagMatch === value
                          ? 'bg-foreground text-background'
                          : 'text-subtle hover:text-foreground',
                      )}
                    >
                      <input
                        type="radio"
                        name="tag-match"
                        value={value}
                        checked={tagMatch === value}
                        onChange={() => pushTags(selectedTags, value)}
                        className="sr-only"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <Dialog open={tagsOpen} onOpenChange={setTagsOpen}>
          <DialogContent className="gap-0 sm:max-w-sm">
            <div
              aria-hidden
              className="mx-auto -mt-2 mb-4 h-1 w-9 rounded-full bg-surface-4 sm:hidden"
            />
            <DialogTitle className="text-[17px] font-semibold tracking-[-0.02em]">
              Etiquetas
            </DialogTitle>
            <DialogDescription className="mt-1 text-[13px] text-subtle">
              Muestra solo los registros con las etiquetas elegidas.
            </DialogDescription>
            {sheetTags.length === 0 ? (
              <p className="mt-5 text-[15px] text-subtle">
                Aún no has usado etiquetas.
              </p>
            ) : (
              <div className="mt-5">
                <Input
                  type="search"
                  aria-label="Filtrar etiquetas"
                  placeholder="Filtrar etiquetas..."
                  value={tagQuery}
                  onChange={(e) => setTagQuery(e.target.value)}
                  className="h-10"
                />
                <div className="mt-3 max-h-64 overflow-y-auto rounded-[20px] border border-hairline bg-surface px-4">
                  {visibleTags.length === 0 ? (
                    <p className="py-4 text-[15px] text-subtle">
                      Ninguna etiqueta coincide.
                    </p>
                  ) : (
                    visibleTags.map((t) => {
                      const checked = draftTags.includes(t);
                      return (
                        <label
                          key={t}
                          className="flex min-h-12 cursor-pointer items-center gap-3 border-t border-hairline text-[15px] first:border-t-0"
                        >
                          <Checkbox
                            checked={checked}
                            disabled={!checked && draftTags.length >= MAX_TAGS}
                            onCheckedChange={() => toggleDraftTag(t)}
                          />
                          <span className="min-w-0 truncate">{t}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            )}
            <div className="mt-5 grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setDraftTags([])}
              >
                Limpiar
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setTagsOpen(false);
                  pushTags(draftTags, tagMatch);
                }}
              >
                Aplicar
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={datesOpen} onOpenChange={setDatesOpen}>
          <DialogContent className="gap-0 sm:max-w-sm">
            <div
              aria-hidden
              className="mx-auto -mt-2 mb-4 h-1 w-9 rounded-full bg-surface-4 sm:hidden"
            />
            <DialogTitle className="text-[17px] font-semibold tracking-[-0.02em]">
              Rango de fechas
            </DialogTitle>
            <DialogDescription className="mt-1 text-[13px] text-subtle">
              Muestra solo los registros entre estas fechas.
            </DialogDescription>
            <form
              className="mt-5"
              onSubmit={(e) => {
                e.preventDefault();
                if (invalidRange) return;
                setDatesOpen(false);
                apply({
                  ...filters,
                  fromDate: fromYMD(draft.from),
                  toDate: fromYMD(draft.to),
                });
              }}
            >
              <div className="rounded-[20px] border border-hairline bg-surface px-4">
                <label className="flex min-h-14 items-center justify-between gap-4">
                  <span className="text-[15px] text-subtle">Desde</span>
                  <input
                    type="date"
                    value={draft.from}
                    max={draft.to || undefined}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, from: e.target.value }))
                    }
                    className="num h-10 min-w-0 rounded-xl bg-surface-2 px-3 text-right text-[15px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40 [&::-webkit-calendar-picker-indicator]:opacity-60 dark:[&::-webkit-calendar-picker-indicator]:invert"
                  />
                </label>
                <label className="flex min-h-14 items-center justify-between gap-4 border-t border-hairline">
                  <span className="text-[15px] text-subtle">Hasta</span>
                  <input
                    type="date"
                    value={draft.to}
                    min={draft.from || undefined}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, to: e.target.value }))
                    }
                    className="num h-10 min-w-0 rounded-xl bg-surface-2 px-3 text-right text-[15px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40 [&::-webkit-calendar-picker-indicator]:opacity-60 dark:[&::-webkit-calendar-picker-indicator]:invert"
                  />
                </label>
              </div>
              {invalidRange && (
                <p role="alert" className="mt-2 px-1 text-[13px] text-negative">
                  La fecha de inicio debe ser anterior a la final.
                </p>
              )}
              <div className="mt-5 grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setDraft({ from: '', to: '' })}
                >
                  Limpiar
                </Button>
                <Button type="submit" disabled={invalidRange}>
                  Aplicar
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </>
  );
}
