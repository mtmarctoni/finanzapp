import { Search, X } from 'lucide-react';

import { type FilterState, type SortState } from '@/components/recurring/types';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const FILTERS: { value: FilterState; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'active', label: 'Activos' },
  { value: 'inactive', label: 'Pausados' },
];

const SORTS: { value: SortState; label: string }[] = [
  { value: 'date', label: 'Por fecha' },
  { value: 'amount', label: 'Por importe' },
  { value: 'name', label: 'Por nombre' },
];

function Pill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'h-9 shrink-0 rounded-full px-4 text-[13px] font-semibold transition-colors',
        active
          ? 'bg-foreground text-background'
          : 'bg-surface-2 text-subtle hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

interface RecordsControlsProps {
  search: string;
  filter: FilterState;
  sortBy: SortState;
  resultsCount: number;
  hasActiveFilters: boolean;
  onSearchChange: (value: string) => void;
  onFilterChange: (value: FilterState) => void;
  onSortChange: (value: SortState) => void;
  onClearFilters: () => void;
}

export function RecordsControls({
  search,
  filter,
  sortBy,
  resultsCount,
  hasActiveFilters,
  onSearchChange,
  onFilterChange,
  onSortChange,
  onClearFilters,
}: RecordsControlsProps) {
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
        <Input
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Buscar recurrentes"
          aria-label="Buscar recurrentes"
          data-shortcut="search"
          className="rounded-xl border-transparent pl-10"
        />
        {search && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            aria-label="Borrar búsqueda"
            className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-faint hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="rail -mx-4 px-4 md:mx-0 md:px-0 md:[-webkit-mask-image:none] md:[mask-image:none]">
        {FILTERS.map((item) => (
          <Pill
            key={item.value}
            active={filter === item.value}
            onClick={() => onFilterChange(item.value)}
          >
            {item.label}
          </Pill>
        ))}
        <span
          aria-hidden
          className="mx-1 my-2 w-px shrink-0 bg-hairline-strong"
        />
        {SORTS.map((item) => (
          <Pill
            key={item.value}
            active={sortBy === item.value}
            onClick={() => onSortChange(item.value)}
          >
            {item.label}
          </Pill>
        ))}
      </div>

      <div className="flex h-6 items-center justify-between px-1 text-[13px]">
        <span className="text-faint">
          {resultsCount} {resultsCount === 1 ? 'recurrente' : 'recurrentes'}
        </span>
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={onClearFilters}
            className="font-medium text-subtle hover:text-foreground"
          >
            Limpiar filtros
          </button>
        ) : null}
      </div>
    </div>
  );
}
