'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

const isMac = () =>
  // oxlint-disable-next-line typescript/no-deprecated -- its successor, userAgentData, exists only in Chromium
  navigator.platform.startsWith('Mac');

/** The keys that save, shown inside a save button. Not on phones and tablets. */
export function SaveHint(): React.JSX.Element {
  // The server does not know the platform, so the first render assumes a Mac.
  const mac = useSyncExternalStore(subscribe, isMac, () => true);
  return (
    <kbd
      aria-hidden
      className="font-sans text-[12px] font-medium tracking-normal opacity-60 pointer-coarse:hidden"
    >
      {mac ? '⌘↵' : 'Ctrl ↵'}
    </kbd>
  );
}
