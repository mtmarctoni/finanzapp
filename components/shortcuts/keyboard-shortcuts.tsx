'use client';

import { useSession } from 'next-auth/react';
import { useEffect } from 'react';

import { useQuickAdd } from '@/components/quick-add/quick-add-context';

import { trackInputMode } from './reached-with-keys';
import { findTarget, isTyping, openWindow } from './targets';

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
  // Wait for what the key did in the field: a picked option, a typed tag.
  setTimeout(() => findTarget('save')?.click(), 0);
}

/**
 * Held down on "Editar", Enter would also save the form that opens. Only in a
 * long text it goes on: there it makes new lines.
 */
function isHeldEnter(event: KeyboardEvent) {
  const makesLines =
    event.target instanceof HTMLTextAreaElement && !isSaveKey(event);
  return event.key === 'Enter' && event.repeat && !makesLines;
}

/** False when the key belongs to the browser or to where the focus is. */
function isOurs(event: KeyboardEvent) {
  return !(
    event.defaultPrevented ||
    event.isComposing ||
    event.altKey ||
    event.metaKey ||
    event.ctrlKey ||
    (event.repeat && !event.key.startsWith('Arrow')) ||
    isTyping(event.target)
  );
}

/** The one key listener of the app. It presses buttons already on screen. */
export function KeyboardShortcuts(): null {
  const { data: session } = useSession();
  const signedIn = Boolean(session);
  const { open: openQuickAdd } = useQuickAdd();

  useEffect(() => {
    if (!signedIn) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Some browser extensions send key events that have no key.
      if (!event.key) return;
      if (isHeldEnter(event)) {
        event.preventDefault();
        return;
      }
      if (isSaveKey(event)) {
        pressSave(event);
        return;
      }
      if (!isOurs(event)) return;
      if (event.key.toLowerCase() === 'n' && !openWindow()) {
        event.preventDefault();
        openQuickAdd();
      }
    };
    const stopTracking = trackInputMode();
    window.addEventListener('keydown', onKeyDown);
    return () => {
      stopTracking();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [signedIn, openQuickAdd]);

  return null;
}
