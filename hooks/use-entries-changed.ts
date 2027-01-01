'use client';

import { useEffect } from 'react';

const ENTRIES_CHANGED_EVENT = 'finanzapp:entries-changed';

/** Says that records were added, changed or deleted, so that a list on screen loads its rows again. */
export function notifyEntriesChanged() {
  window.dispatchEvent(new Event(ENTRIES_CHANGED_EVENT));
}

/** Runs `reload` whenever another part of the app changes the records. */
export function useEntriesChanged(reload: () => void) {
  useEffect(() => {
    window.addEventListener(ENTRIES_CHANGED_EVENT, reload);
    return () => window.removeEventListener(ENTRIES_CHANGED_EVENT, reload);
  }, [reload]);
}
