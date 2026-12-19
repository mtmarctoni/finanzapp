import { cn } from '@/lib/utils';

const MAX_SHOWN = 3;

/**
 * A record's tags on one muted line, for a list row. Plain text, so the row
 * itself stays the only thing to click. Renders nothing without tags.
 */
export function RowTags({
  tags,
  className,
}: {
  tags: readonly string[];
  className?: string;
}) {
  if (tags.length === 0) return null;
  const shown = tags.slice(0, MAX_SHOWN);
  const rest = tags.length - shown.length;
  return (
    <span
      className={cn(
        'flex min-w-0 items-center gap-1 overflow-hidden',
        className,
      )}
    >
      <span className="sr-only">Etiquetas: </span>
      {shown.map((tag) => (
        <span
          key={tag}
          className="inline-flex h-[18px] min-w-0 max-w-[96px] shrink items-center rounded-full bg-surface-3 px-1.5 text-[11px] font-medium leading-none text-subtle"
        >
          <span className="truncate">{tag}</span>
        </span>
      ))}
      {rest > 0 && (
        <span className="num shrink-0 text-[11px] leading-none text-faint">
          <span aria-hidden>+{rest}</span>
          <span className="sr-only">y {rest} más</span>
        </span>
      )}
    </span>
  );
}
