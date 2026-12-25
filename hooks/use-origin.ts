'use client';

import { useSyncExternalStore } from 'react';

const subscribeNoop = () => () => {};

/** `window.location.origin`; '' while the page is rendered on the server. */
export function useOrigin(): string {
  return useSyncExternalStore(
    subscribeNoop,
    () => window.location.origin,
    () => '',
  );
}
