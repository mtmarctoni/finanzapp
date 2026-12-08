import Link from 'next/link';

import { cn } from '@/lib/utils';

const CHIP =
  'inline-flex h-7 max-w-full items-center rounded-full bg-surface-3 px-2.5 text-[13px] font-medium text-foreground';

/**
 * One tag, display only. With `href` it is a link, such as the records list
 * filtered by the tag.
 */
export function TagChip({ tag, href }: { tag: string; href?: string }) {
  const label = <span className="truncate">{tag}</span>;
  if (!href) return <span className={CHIP}>{label}</span>;
  return (
    <Link
      href={href}
      className={cn(
        CHIP,
        'transition-colors hover:bg-surface-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      {label}
    </Link>
  );
}

/** The records list filtered by `tag`. */
export function tagHref(tag: string): string {
  return `/records?tag=${encodeURIComponent(tag)}`;
}
