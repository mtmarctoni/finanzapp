'use client';

import { useEffect } from 'react';

const ENTRIES_CHANGED_EVENT = 'finanzapp:entries-changed';

/** Says that a record was added, so that a list on screen loads its rows again. */
export function notifyEntriesChanged() {
  window.dispatchEvent(new Event(ENTRIES_CHANGED_EVENT));
}

/** Runs `reload` whenever a record is added in the quick-add window. */
export function useEntriesChanged(reload: () => void) {
  useEffect(() => {
    window.addEventListener(ENTRIES_CHANGED_EVENT, reload);
    return () => window.removeEventListener(ENTRIES_CHANGED_EVENT, reload);
  }, [reload]);
}
