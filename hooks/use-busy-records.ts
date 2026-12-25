'use client';

import { useCallback, useState } from 'react';

/**
 * The records the server works on. Only their own buttons are off: the keys for
 * the next record come before the answer.
 */
export function useBusyRecords() {
  const [busy, setBusy] = useState<string[]>([]);

  const whileBusy = useCallback(
    async (ids: string[], work: () => Promise<void>) => {
      setBusy((old) => [...old, ...ids]);
      try {
        await work();
      } finally {
        setBusy((old) => old.filter((id) => !ids.includes(id)));
      }
    },
    [],
  );

  return { isBusy: (id: string) => busy.includes(id), whileBusy };
}
