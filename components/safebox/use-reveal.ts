'use client';

import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

/** How long the amounts stay on screen without use. */
const REVEAL_MS = 60_000;

const USE = [
  'pointermove',
  'pointerdown',
  'keydown',
  'wheel',
  'touchmove',
  'scroll',
] as const;

/** Starts hidden, and hides again by itself. */
export function useReveal(): {
  shown: boolean;
  show: () => void;
  hide: () => void;
} {
  const [shown, setShown] = useState(false);
  const show = useCallback(() => setShown(true), []);
  const hide = useCallback(() => setShown(false), []);

  useEffect(() => {
    if (!shown) return;

    // The clock decides: a timer stands still while the computer sleeps.
    let lastUse = Date.now();
    const hideWhenUnused = () => {
      const unused = Date.now() - lastUse >= REVEAL_MS;
      if (unused) setShown(false);
      return unused;
    };
    const onUse = () => {
      if (!hideWhenUnused()) lastUse = Date.now();
    };
    const timer = setInterval(hideWhenUnused, 1000);

    // The browser may keep the page or take its picture right after these two.
    const hideNow = () => flushSync(() => setShown(false));
    const onVisibility = () => {
      if (document.hidden) hideNow();
    };

    // In the capture phase, because the scroll of a box does not bubble.
    const options = { capture: true, passive: true };
    for (const type of USE) window.addEventListener(type, onUse, options);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', hideNow);
    return () => {
      clearInterval(timer);
      for (const type of USE) window.removeEventListener(type, onUse, options);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', hideNow);
    };
  }, [shown]);

  return { shown, show, hide };
}
