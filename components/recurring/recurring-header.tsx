'use client';

import { Plus } from 'lucide-react';
import { usePathname } from 'next/navigation';

import { PageHeader } from '@/components/page-header';
import { GoLink } from '@/components/shortcuts/page-change';
import { Button } from '@/components/ui/button';
import { pillClass } from '@/components/ui/pill';
import { cn } from '@/lib/utils';

const TABS = [
  { href: '/recurring', label: 'Mes' },
  { href: '/recurring/all', label: 'Todos' },
];

/** The title, the tabs Mes and Todos, and "Nuevo". */
export function RecurringHeader({ onNew }: { onNew: () => void }) {
  const pathname = usePathname();
  return (
    <>
      <PageHeader
        title="Recurrentes"
        eyebrow="Cargos e ingresos fijos"
        actions={
          <Button size="sm" onClick={onNew} className="h-10 px-4">
            <Plus />
            Nuevo
          </Button>
        }
      />
      <nav className="mb-6 flex gap-2" aria-label="Recurrentes">
        {TABS.map(({ href, label }) => {
          const active = pathname === href;
          return (
            <GoLink
              key={href}
              href={href}
              tabIndex={0} // Safari skips a link without it.
              className={cn(pillClass(active), active && 'pointer-events-none')}
              aria-current={active ? 'page' : undefined}
            >
              {label}
            </GoLink>
          );
        })}
      </nav>
    </>
  );
}
