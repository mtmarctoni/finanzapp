'use client';

import * as React from 'react';

import { ToastAction } from '@/components/ui/toast';
import { notifyEntriesChanged } from '@/hooks/use-entries-changed';
import { useToast } from '@/hooks/use-toast';

/** How long a deleted record can be brought back before the server delete runs. */
export const UNDO_WINDOW_MS = 8000;

interface PendingDeleteOptions {
  /** Deletes on the server. Rejects when it fails. */
  commit: (ids: string[]) => Promise<void>;
  onCommitted: (ids: string[]) => void;
  onFailed: (ids: string[], error: unknown) => void;
}

type ToastFn = ReturnType<typeof useToast>['toast'];

interface Batch {
  ids: string[];
  timer: ReturnType<typeof setTimeout>;
  dismiss: () => void;
  commit: (ids: string[]) => Promise<void>;
  toast: ToastFn;
}

/*
 * The waiting batch lives outside React, like the toast store. Sending the
 * delete while the app changes page fails (the server rejects a server action
 * sent during navigation), so a page change must not end the wait: the batch
 * keeps its timer and its undo toast, and the delete runs when the window
 * ends, on whatever page the person is.
 */
let batch: Batch | null = null;
let pending: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
/** Callbacks of the mounted component that reports the outcome, if any. */
let reporter: { current: PendingDeleteOptions } | null = null;

function setPending(next: ReadonlySet<string>) {
  pending = next;
  for (const listener of listeners) listener();
}

function release(ids: string[]) {
  const next = new Set(pending);
  for (const id of ids) next.delete(id);
  setPending(next);
}

function flush(current: Batch) {
  clearTimeout(current.timer);
  current.dismiss();
  if (batch === current) batch = null;
  current.commit(current.ids).then(
    () => {
      if (reporter) reporter.current.onCommitted(current.ids);
      // The page that is on screen now may still show them, such as Mes.
      else notifyEntriesChanged();
      release(current.ids);
    },
    (error: unknown) => {
      if (reporter) {
        reporter.current.onFailed(current.ids, error);
      } else {
        console.error('Pending delete failed:', error);
        current.toast({
          title:
            current.ids.length === 1
              ? 'Error al eliminar la entrada'
              : 'Error al eliminar las entradas',
          variant: 'destructive',
        });
      }
      release(current.ids);
    },
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => pending;

/**
 * Holds one batch of ids that are deleted on screen but not yet on the server.
 * The server delete runs when the undo window ends or when a new batch starts.
 * Leaving the page does not cancel it.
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
  const pendingIds = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getSnapshot,
  );
  const optionsRef = React.useRef(options);

  React.useEffect(() => {
    optionsRef.current = options;
  });

  React.useEffect(() => {
    reporter = optionsRef;
    return () => {
      if (reporter === optionsRef) reporter = null;
    };
  }, []);

  const schedule = React.useCallback(
    (ids: string[], message: { title: string; description?: string }) => {
      if (batch) flush(batch);

      setPending(new Set([...pending, ...ids]));

      const undo = () => {
        if (batch !== next) return;
        clearTimeout(next.timer);
        batch = null;
        release(next.ids);
      };

      const { dismiss } = toast({
        title: message.title,
        description: message.description,
        duration: Infinity,
        action: (
          <ToastAction data-shortcut="undo" altText="Deshacer" onClick={undo}>
            Deshacer
          </ToastAction>
        ),
      });

      const next: Batch = {
        ids,
        dismiss,
        // Read when the delete runs, so the latest session is used.
        commit: async (batchIds) => await optionsRef.current.commit(batchIds),
        toast,
        timer: setTimeout(() => {
          flush(next);
        }, UNDO_WINDOW_MS),
      };
      batch = next;
    },
    [toast],
  );

  return { pendingIds, schedule };
}
