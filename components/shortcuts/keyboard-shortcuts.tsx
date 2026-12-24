'use client';

import { useSession } from 'next-auth/react';
import { useEffect } from 'react';

import { trackInputMode } from './reached-with-keys';
import { findTarget } from './targets';

function isSaveKey(event: KeyboardEvent) {
  return (
    event.key === 'Enter' &&
    (event.metaKey || event.ctrlKey) &&
    !event.shiftKey &&
    !event.altKey
  );
}

function pressSave(event: KeyboardEvent) {
  const from = event.target instanceof Element ? event.target : null;
  if (from?.closest('a[href], [data-shortcuts="off"]')) return;

  if (!findTarget('save')) return;
  event.preventDefault();
  if (event.repeat) return;
  // Wait for what the key did in the field: a picked option, a typed tag.
  setTimeout(() => findTarget('save')?.click(), 0);
}

/** The one key listener of the app. It presses buttons already on screen. */
export function KeyboardShortcuts(): null {
  const { data: session } = useSession();
  const signedIn = Boolean(session);

  useEffect(() => {
    if (!signedIn) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isSaveKey(event)) pressSave(event);
    };
    const stopTracking = trackInputMode();
    window.addEventListener('keydown', onKeyDown);
    return () => {
      stopTracking();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [signedIn]);

  return null;
}
