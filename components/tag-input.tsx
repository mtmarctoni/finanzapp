'use client';

import { X } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { isTouchScreen } from '@/components/shortcuts/first-field';
import { normalizeTags, tagKey } from '@/lib/entries/tags';
import { cn } from '@/lib/utils';

interface TagInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
  /** The user's existing tags, most used first. */
  suggestions: string[];
  id?: string;
}

const MAX_SUGGESTIONS = 6;

/**
 * Free-form tags shown as chips. Enter or a comma adds what is typed, and a
 * tag the user already has keeps its existing spelling. A tag that breaks the
 * rules in `lib/entries/tags` is not added; the reason shows under the input.
 */
export function TagInput({ value, onChange, suggestions, id }: TagInputProps) {
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  /** Adds the given tags; returns false when the rules reject them. */
  const add = (tags: string[]) => {
    if (tags.every((tag) => !tag.trim())) return true;
    try {
      onChange(normalizeTags([...value, ...tags], suggestions));
      setError(null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  /** For a button that goes away when it is pressed. */
  const focusInput = () => {
    if (!isTouchScreen()) inputRef.current?.focus();
  };

  const remove = (tag: string) => {
    onChange(value.filter((current) => current !== tag));
    setError(null);
    focusInput();
  };

  const handleChange = (text: string) => {
    if (!text.includes(',')) {
      setDraft(text);
      return;
    }
    const parts = text.split(',');
    const rest = parts.pop() ?? '';
    setDraft(add(parts) ? rest : text);
  };

  const chosen = new Set(value.map(tagKey));
  const query = tagKey(draft);
  const matches = query
    ? suggestions
        .filter(
          (tag) => !chosen.has(tagKey(tag)) && tagKey(tag).includes(query),
        )
        .slice(0, MAX_SUGGESTIONS)
    : [];

  return (
    <div className="space-y-2">
      <div className="flex min-h-11 w-full flex-wrap items-center gap-1.5 rounded-xl border border-hairline bg-surface-2 px-2 py-1.5 transition-colors focus-within:border-hairline-strong focus-within:ring-2 focus-within:ring-ring/30">
        {value.map((tag) => (
          <span
            key={tag}
            className="inline-flex h-7 max-w-full items-center gap-1 rounded-full bg-surface-4 pl-2.5 pr-1 text-[13px] font-medium"
          >
            <span className="truncate">{tag}</span>
            <button
              type="button"
              tabIndex={0} // Safari skips a button without it.
              aria-label={`Quitar etiqueta ${tag}`}
              onClick={() => remove(tag)}
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-subtle transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          id={id}
          value={draft}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (add([draft])) setDraft('');
            // Hides Cmd+Enter from the save listener on window: a save now
            // would leave out the tag, and the reason with it.
            else e.stopPropagation();
          }}
          onBlur={() => {
            if (add([draft])) setDraft('');
          }}
          placeholder={value.length ? '' : 'Añadir etiqueta'}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="h-8 min-w-[8rem] flex-1 bg-transparent px-1.5 text-base placeholder:text-muted-foreground focus-visible:outline-none md:text-sm"
        />
      </div>

      {matches.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {matches.map((tag) => (
            <button
              key={tag}
              type="button"
              // Tab adds the typed text, and then this button is gone.
              tabIndex={-1}
              // Keep focus in the input so its blur does not add the draft.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (add([tag])) setDraft('');
                focusInput();
              }}
              className={cn(
                'h-7 rounded-full border border-hairline px-2.5 text-[13px] text-subtle transition-colors',
                'hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              )}
            >
              {tag}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p id={errorId} role="alert" className="px-1 text-[12px] text-negative">
          {error}
        </p>
      )}
    </div>
  );
}
