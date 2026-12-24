'use client';

import { useIsMac } from './use-is-mac';

/** The keys that save, shown inside a save button. Not on phones and tablets. */
export function SaveHint(): React.JSX.Element {
  const mac = useIsMac();
  return (
    <kbd
      aria-hidden
      className="font-sans text-[12px] font-medium tracking-normal opacity-60 pointer-coarse:hidden"
    >
      {mac ? '⌘↵' : 'Ctrl ↵'}
    </kbd>
  );
}
