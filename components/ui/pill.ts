import { cn } from '@/lib/utils';

/** The look of a tab or a filter: a pill, filled when it is the active one. */
export const pillClass = (active: boolean) =>
  cn(
    'inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[13px] font-semibold transition-colors active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40',
    active
      ? 'bg-foreground text-background'
      : 'bg-surface-2 text-subtle hover:bg-surface-3 hover:text-foreground',
  );
