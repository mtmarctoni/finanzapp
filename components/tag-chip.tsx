import { GoLink } from '@/components/shortcuts/page-change';
import { cn } from '@/lib/utils';

const CHIP =
  'inline-flex h-7 max-w-full items-center rounded-full bg-surface-3 px-2.5 text-[13px] font-medium text-foreground';

/**
 * One tag, display only. With `href` it is a link, such as the records list
 * filtered by the tag.
 */
export function TagChip({
  tag,
  href,
  onNavigate,
}: {
  tag: string;
  href?: string;
  /** Called when the link is followed, for example to close a sheet. */
  onNavigate?: () => void;
}) {
  const label = <span className="truncate">{tag}</span>;
  if (!href) return <span className={CHIP}>{label}</span>;
  return (
    <GoLink
      href={href}
      onClick={onNavigate}
      className={cn(
        CHIP,
        'transition-colors hover:bg-surface-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      {label}
    </GoLink>
  );
}

/** The records list filtered by `tag`. */
export function tagHref(tag: string): string {
  return `/records?tag=${encodeURIComponent(tag)}`;
}
