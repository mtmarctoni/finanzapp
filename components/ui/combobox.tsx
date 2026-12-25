'use client';

import { defaultFilter } from 'cmdk';
import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import * as React from 'react';

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const ITEM = 'min-h-11 rounded-[10px] px-3 text-[15px]';

const CREATE_ROW = ['crear'];
const MOVE_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);
/** With Ctrl, cmdk moves on these too. */
const CTRL_MOVE_KEYS = new Set(['n', 'j', 'p', 'k']);

/** A real option always comes before "Crear", which matches the search exactly. */
function createRowLast(value: string, search: string, keywords?: string[]) {
  const score = defaultFilter(value, search);
  return keywords?.includes(CREATE_ROW[0])
    ? Math.min(score, Number.MIN_VALUE)
    : score;
}

interface ComboboxProps {
  options: string[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  allowCreate?: boolean;
  /** For names that are often new (Qué, Comercio): the typed text stays the first choice. */
  preferTyped?: boolean;
  loading?: boolean;
  id?: string;
  ref?: React.Ref<HTMLButtonElement>;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

export function Combobox({
  options,
  value,
  onChange,
  placeholder = 'Seleccionar...',
  allowCreate = true,
  preferTyped = false,
  loading = false,
  id,
  ref,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [inputValue, setInputValue] = React.useState('');
  const fieldRef = React.useRef<HTMLButtonElement>(null);
  React.useImperativeHandle(
    ref,
    () => fieldRef.current as HTMLButtonElement,
    [],
  );
  const searchRef = React.useRef<HTMLInputElement>(null);
  const movedRef = React.useRef(false);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next || !loading) setInputValue('');
    movedRef.current = false;
  };

  /** Radix gives the cursor back a moment later. A fast next key would get lost. */
  const backToField = () => {
    changeOpen(false);
    fieldRef.current?.focus();
  };

  const choose = (option: string) => {
    onChange(option);
    backToField();
  };

  const filteredOptions = options.filter((option) =>
    option.toLowerCase().includes(inputValue.toLowerCase()),
  );

  const exactMatch = options.find(
    (option) => option.toLowerCase() === inputValue.toLowerCase(),
  );

  const showCreateOption = allowCreate && inputValue && !exactMatch;

  // Typed, and left with Tab, before the options were there. When they come, they
  // say what it is, as the list would. The form does not save without it.
  const waits = !open && loading && inputValue !== '';
  const shown = waits ? inputValue : value;
  const takeTyped = React.useEffectEvent(() => {
    const score = (option: string) => defaultFilter(option, inputValue);
    const [best] = filteredOptions.toSorted((a, b) => score(b) - score(a));
    if (showCreateOption && (preferTyped || !best)) {
      onChange(inputValue);
    } else if (best) {
      onChange(best);
    }
  });
  React.useEffect(() => {
    if (open || !inputValue) return undefined;
    if (!loading) {
      takeTyped();
      return undefined;
    }
    const form = fieldRef.current?.form;
    const hold = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      fieldRef.current?.focus();
    };
    form?.addEventListener('submit', hold);
    return () => form?.removeEventListener('submit', hold);
  }, [open, inputValue, loading]);

  const onFieldKeyDown = (event: React.KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const isLetter = event.key.length === 1 && event.key !== ' ';
    if (!isLetter && event.key !== 'ArrowDown') return;
    // Without this the letter can arrive a second time, in the search field.
    event.preventDefault();
    if (!open) changeOpen(true);
    if (isLetter) setInputValue((typed) => typed + event.key);
  };

  const onListKeyDown = (event: React.KeyboardEvent) => {
    if (
      MOVE_KEYS.has(event.key) ||
      (event.ctrlKey && CTRL_MOVE_KEYS.has(event.key))
    ) {
      movedRef.current = true;
      return;
    }
    if (event.key === 'Tab' && !event.ctrlKey) {
      if (inputValue || movedRef.current) {
        event.currentTarget
          .querySelector<HTMLElement>('[aria-selected="true"]')
          ?.click();
      }
      // The browser moves on from the field.
      backToField();
      if (loading) setInputValue(inputValue); // It waits, see above.
      return;
    }
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
    if (!inputValue && !movedRef.current) {
      event.preventDefault();
      changeOpen(false);
    } else if (inputValue && loading) {
      // Hides the key from the save listener on window: the search has no answer yet.
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <button
          ref={fieldRef}
          type="button"
          id={id}
          // Safari skips plain buttons with Tab.
          tabIndex={0}
          onKeyDown={onFieldKeyDown}
          // eslint-disable-next-line jsx-a11y/role-has-required-aria-props -- Radix PopoverTrigger injects aria-controls
          role="combobox"
          aria-expanded={open}
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedBy}
          className={cn(
            'flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-hairline bg-surface-2 px-3.5 text-left text-[15px] transition-colors hover:bg-surface-3 focus-visible:border-hairline-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 aria-expanded:border-hairline-strong aria-invalid:border-negative/60',
            shown ? 'font-medium text-foreground' : 'text-faint',
          )}
        >
          <span className={cn('truncate', waits && 'animate-pulse')}>
            {shown || placeholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-faint" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[var(--radix-popover-trigger-width)] min-w-[220px] overflow-hidden p-0"
        align="start"
        collisionPadding={16}
        onCloseAutoFocus={(event) => {
          const focused = document.activeElement;
          if (focused && focused !== document.body) event.preventDefault();
        }}
        onOpenAutoFocus={(event) => {
          // Radix would select the text, and the next letter would replace it.
          event.preventDefault();
          const search = searchRef.current;
          search?.focus({ preventScroll: true });
          search?.setSelectionRange(search.value.length, search.value.length);
        }}
      >
        {/* cmdk trims the values of its options. */}
        <Command
          defaultValue={value.trim()}
          filter={createRowLast}
          onKeyDown={onListKeyDown}
        >
          <CommandInput
            ref={searchRef}
            placeholder="Buscar..."
            className="h-12 text-base md:text-[15px]"
            value={inputValue}
            onValueChange={setInputValue}
          />
          <CommandList className="max-h-[min(320px,45dvh)] overscroll-contain">
            <CommandEmpty className="py-6 text-center text-[13px] text-subtle">
              No se encontraron opciones.
            </CommandEmpty>
            <CommandGroup>
              {loading ? (
                // Show skeleton items while loading
                Array.from({ length: 5 }).map((_, index) => (
                  // eslint-disable-next-line react/no-array-index-key -- static loading placeholders; identical items that never reorder
                  <CommandItem key={index} disabled className={ITEM}>
                    <Skeleton className="h-4 w-4 mr-2" />
                    <Skeleton className="h-4 flex-1" />
                  </CommandItem>
                ))
              ) : (
                <>
                  {filteredOptions.map((option) => (
                    <CommandItem
                      key={option}
                      className={ITEM}
                      value={option}
                      onSelect={() => choose(option)}
                    >
                      <Check
                        className={cn(
                          'mr-2 h-4 w-4',
                          value === option ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                      {option}
                    </CommandItem>
                  ))}
                  {showCreateOption && (
                    <CommandItem
                      className={cn(ITEM, 'text-subtle')}
                      value={inputValue}
                      keywords={preferTyped ? undefined : CREATE_ROW}
                      onSelect={() => choose(inputValue)}
                    >
                      <Plus className="mr-2 h-4 w-4" />
                      {`Crear "${inputValue}"`}
                    </CommandItem>
                  )}
                </>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
