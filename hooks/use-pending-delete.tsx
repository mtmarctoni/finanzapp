'use client';

import * as React from 'react';

import { ToastAction } from '@/components/ui/toast';
import { useToast } from '@/hooks/use-toast';

/** How long a deleted record can be brought back before the server delete runs. */
export const UNDO_WINDOW_MS = 8000;

interface PendingDeleteOptions {
  /** Deletes on the server. Rejects when it fails. */
  commit: (ids: string[]) => Promise<void>;
  onCommitted: (ids: string[]) => void;
  onFailed: (ids: string[], error: unknown) => void;
}

interface Batch {
  ids: string[];
  timer: ReturnType<typeof setTimeout>;
  dismiss: () => void;
}

/**
 * Holds one batch of ids that are deleted on screen but not yet on the server.
 * The server delete runs when the undo window ends, when a new batch starts
 * (the app shows one toast at a time), or when the component unmounts.
 */
export function usePendingDelete(options: PendingDeleteOptions): {
  /** Ids hidden on screen and not yet deleted on the server. */
  pendingIds: ReadonlySet<string>;
  schedule: (
    ids: string[],
    message: { title: string; description?: string },
  ) => void;
} {
  const { toast } = useToast();
  const [pendingIds, setPendingIds] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const batchRef = React.useRef<Batch | null>(null);
  const optionsRef = React.useRef(options);

  React.useEffect(() => {
    optionsRef.current = options;
  });

  const release = React.useCallback((ids: string[]) => {
    setPendingIds((current) => {
      const next = new Set(current);
      for (const id of ids) next.delete(id);
      return next;
    });
  }, []);

  const flush = React.useCallback(
    (batch: Batch) => {
      clearTimeout(batch.timer);
      batch.dismiss();
      if (batchRef.current === batch) batchRef.current = null;
      optionsRef.current.commit(batch.ids).then(
        () => {
          optionsRef.current.onCommitted(batch.ids);
          release(batch.ids);
        },
        (error: unknown) => {
          optionsRef.current.onFailed(batch.ids, error);
          release(batch.ids);
        },
      );
    },
    [release],
  );

  React.useEffect(
    () => () => {
      const batch = batchRef.current;
      if (!batch) return;
      batchRef.current = null;
      clearTimeout(batch.timer);
      // Nobody is listening any more, so the outcome is not reported.
      optionsRef.current.commit(batch.ids).catch((error: unknown) => {
        console.error('Pending delete failed after leaving the page:', error);
      });
    },
    [],
  );

  const schedule = React.useCallback(
    (ids: string[], message: { title: string; description?: string }) => {
      if (batchRef.current) flush(batchRef.current);

      setPendingIds((current) => new Set([...current, ...ids]));

      const undo = () => {
        if (batchRef.current !== batch) return;
        clearTimeout(batch.timer);
        batchRef.current = null;
        release(batch.ids);
      };

      const { dismiss } = toast({
        title: message.title,
        description: message.description,
        duration: Infinity,
        action: (
          <ToastAction altText="Deshacer" onClick={undo}>
            Deshacer
          </ToastAction>
        ),
      });

      const batch: Batch = {
        ids,
        dismiss,
        timer: setTimeout(() => {
          flush(batch);
        }, UNDO_WINDOW_MS),
      };
      batchRef.current = batch;
    },
    [flush, release, toast],
  );

  return { pendingIds, schedule };
}
