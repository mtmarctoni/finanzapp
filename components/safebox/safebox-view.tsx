'use client';

import { AlertTriangle, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { getSafebox } from '@/lib/safebox-data';
import type { SafeboxState } from '@/types/finance';

import { openSafeboxForm, SafeboxFormSheet } from './safebox-form-sheet';
import { SafeboxHistory } from './safebox-history';
import { SafeboxOverview } from './safebox-overview';
import { useReveal } from './use-reveal';

/** The whole page. It loads the cash, and says if the amounts are shown. */
export function SafeboxView(): React.JSX.Element {
  // Undefined until the first answer, null when it could not load.
  const [state, setState] = useState<SafeboxState | null>();
  const [now, setNow] = useState(() => new Date());
  const { shown, show, hide } = useReveal();

  const asked = useRef(0);
  const answered = useRef(0);
  const load = useCallback(async (quiet = false) => {
    asked.current += 1;
    const mine = asked.current;
    const answer = await getSafebox();
    // An older answer can come after a newer one. And when a load fails that
    // nobody asked for, the old rows stay.
    if (mine > answered.current && (answer || !quiet)) {
      answered.current = mine;
      setState(answer);
    }
  }, []);
  const reload = useCallback(() => {
    void load();
  }, [load]);
  useEffect(reload, [reload]);

  // The page can stay open for weeks: it is another day, or another device
  // saved something.
  const refresh = useCallback(() => {
    setNow(new Date());
    void load(true);
  }, [load]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);

  // The person counts without seeing what should be there.
  const count = () => {
    hide();
    openSafeboxForm('count');
  };

  const hasRows = Boolean(state?.rows.length);

  return (
    <>
      <PageHeader
        title="Caja débil"
        eyebrow="Efectivo"
        actions={
          hasRows && (
            <Button
              variant="secondary"
              size="sm"
              data-shortcut="reveal"
              onClick={shown ? hide : show}
            >
              {shown ? <EyeOff /> : <Eye />}
              {shown ? 'Ocultar' : 'Mostrar'}
            </Button>
          )
        }
      />

      {state === undefined && <SafeboxSkeleton />}
      {state === null && <LoadError onRetry={load} />}
      {state && (
        <div className="space-y-8">
          <SafeboxOverview
            state={state}
            now={now}
            shown={shown}
            onCount={count}
          />
          {hasRows && (
            <SafeboxHistory
              rows={state.rows}
              shown={shown}
              onDeleted={reload}
            />
          )}
        </div>
      )}

      <SafeboxFormSheet
        rows={state?.rows ?? []}
        onOpen={refresh}
        onSaved={reload}
      />
    </>
  );
}

/** Everything under the title, while it loads. */
export function SafeboxSkeleton(): React.JSX.Element {
  return (
    <div className="space-y-3">
      <Skeleton className="h-[218px] w-full rounded-[20px]" />
      <div className="grid grid-cols-4 gap-2 md:gap-3">
        <Skeleton className="h-[70px] rounded-[16px]" />
        <Skeleton className="h-[70px] rounded-[16px]" />
        <Skeleton className="h-[70px] rounded-[16px]" />
        <Skeleton className="h-[70px] rounded-[16px]" />
      </div>
      <Skeleton className="h-72 w-full rounded-[20px]" />
    </div>
  );
}

function LoadError({ onRetry }: { onRetry: () => Promise<void> }) {
  const [isLoading, setIsLoading] = useState(false);
  const retry = async () => {
    setIsLoading(true);
    await onRetry();
    setIsLoading(false);
  };

  return (
    <div className="flex flex-col items-center gap-4 rounded-[20px] border border-hairline bg-surface px-6 py-10 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-[14px] bg-surface-3 text-subtle">
        <AlertTriangle className="h-5 w-5" />
      </span>
      <p className="text-[15px] text-subtle">No se pudo cargar la caja.</p>
      <Button variant="secondary" size="sm" onClick={retry}>
        <RefreshCw className={isLoading ? 'animate-spin' : undefined} />
        Reintentar
      </Button>
    </div>
  );
}
