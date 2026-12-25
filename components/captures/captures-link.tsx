'use client';

import { Smartphone } from 'lucide-react';

import { GoLink } from '@/components/shortcuts/page-change';
import { Button } from '@/components/ui/button';
import { usePendingCaptures } from '@/hooks/use-pending-captures';

/**
 * Header button on Registros that opens the capture review list, with the
 * number of captures waiting for review on it.
 */
export function CapturesLink() {
  const pending = usePendingCaptures(true);
  const label = pending > 0 ? `Capturas, ${pending} por revisar` : 'Capturas';
  return (
    <Button
      asChild
      variant="secondary"
      size="icon"
      className="relative border border-hairline"
    >
      <GoLink href="/records/captures" aria-label={label} title={label}>
        <Smartphone className="!size-[18px]" />
        {pending > 0 && (
          <span
            aria-hidden
            className="num absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 text-[11px] font-bold leading-none text-primary-foreground ring-2 ring-background"
          >
            {pending > 99 ? '99+' : pending}
          </span>
        )}
      </GoLink>
    </Button>
  );
}
