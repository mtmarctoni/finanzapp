'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

const isMac = () =>
  // oxlint-disable-next-line typescript/no-deprecated -- its successor, userAgentData, exists only in Chromium
  navigator.platform.startsWith('Mac');

/** Whether the keys read ⌘ or Ctrl. The server does not know: it says a Mac. */
export function useIsMac(): boolean {
  return useSyncExternalStore(subscribe, isMac, () => true);
}
