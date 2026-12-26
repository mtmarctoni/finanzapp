'use client';

import { useSession } from 'next-auth/react';
import { useEffect, useRef } from 'react';

import { openChat } from '@/components/ai/chat-events';
import { useQuickAdd } from '@/components/quick-add/quick-add-context';
import { GO_KEYS, GO_WAIT_MS } from '@/config';

import { useGoTo } from './page-change';
import { trackInputMode } from './reached-with-keys';
import { moveRow, pressRowAction, rememberPlace } from './rows';
import { focusSearch, sendSearch } from './search';
import { openShortcuts } from './shortcut-events';
import {
  findTarget,
  isTyping,
  openWindow,
  pressButton,
  ROW,
  takesKeys,
} from './targets';

/** Pressed alone, these are not keys of their own. */
const MODIFIERS = new Set([
  'Shift',
  'CapsLock',
  'Meta',
  'Control',
  'Alt',
  'AltGraph',
]);

const ROW_ACTIONS: Partial<Record<string, 'edit' | 'duplicate' | 'delete'>> = {
  e: 'edit',
  d: 'duplicate',
  backspace: 'delete',
  delete: 'delete',
};

function isSaveKey(event: KeyboardEvent) {
  return (
    event.key === 'Enter' &&
    (event.metaKey || event.ctrlKey) &&
    !event.shiftKey &&
    !event.altKey
  );
}

function isUndoKey(event: KeyboardEvent) {
  return (
    event.key.toLowerCase() === 'z' &&
    (event.metaKey || event.ctrlKey) &&
    !event.shiftKey &&
    !event.altKey
  );
}

function pressSave(event: KeyboardEvent) {
  const from = event.target instanceof Element ? event.target : null;
  if (from?.closest('a[href], [data-shortcuts="off"]')) return;

  const canSave = findTarget('save') !== null;
  // Firefox presses the button that has the focus. After a save that is the one
  // that opened the window: a second press would open it again.
  if (canSave || from?.closest('button')) event.preventDefault();
  if (!canSave) return;
  // After what the key did in the field, a picked option or a typed tag, but
  // before the next key: that one could still change what is saved.
  queueMicrotask(() => findTarget('save')?.click());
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

/**
 * The browser itself presses a button with Enter and Space, also in a row that
 * is about to change. A list that the key has just closed is not such a place.
 */
function isOnOldRecord(event: KeyboardEvent) {
  if (event.key !== 'Enter' && event.key !== ' ') return false;
  const record =
    event.target instanceof Element
      ? event.target.closest(`${ROW}, [role="dialog"]`)
      : null;
  return record?.isConnected === true && !takesKeys(record);
}

function pressUndo(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.repeat) return false;
  if (isTyping(event.target) || openWindow()) return false;
  return pressButton(findTarget('undo'));
}

/** False when the key belongs to the browser or to where the focus is. */
function isOurs(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.altKey ||
    event.metaKey ||
    event.ctrlKey ||
    (event.repeat && !event.key.startsWith('Arrow'))
  ) {
    return false;
  }
  return !isTyping(event.target) || leavesSearch(event);
}

/** The one key that works in a field: from the search field down to the rows. */
function leavesSearch(event: KeyboardEvent) {
  return (
    event.key === 'ArrowDown' &&
    event.target instanceof Element &&
    event.target.matches('[data-shortcut="search"]')
  );
}

/** The next Tab then goes into the page, not through the side menu. */
function focusPage() {
  const main = document.querySelector('main');
  if (!main) return;
  // Only for as long as it has the focus. In Chrome a click on plain text
  // would focus it too, and then Tab would start at the top of the page.
  main.tabIndex = -1;
  main.addEventListener('blur', () => main.removeAttribute('tabindex'), {
    once: true,
  });
  main.focus({ preventScroll: true });
}

/** The one key listener of the app. It presses buttons already on screen. */
export function KeyboardShortcuts(): null {
  // The page is on screen before the app knows who is signed in: that can take
  // more than a second. The first key must not wait for it.
  const signedOut = useSession().status === 'unauthenticated';
  const { open: openQuickAdd } = useQuickAdd();
  const goTo = useGoTo();
  const goUntil = useRef(0);

  useEffect(() => {
    if (signedOut) return;

    const startGo = () => {
      goUntil.current = Date.now() + GO_WAIT_MS;
      return true;
    };

    const goByKey = (key: string): boolean => {
      const page = GO_KEYS.find((go) => go.key === key);
      if (!page) return false;
      goTo(page.href);
      focusPage();
      return true;
    };

    /** False when there was nothing to do: then the browser keeps the key. */
    const act = (event: KeyboardEvent, afterG: boolean): boolean => {
      const key = event.key.toLowerCase();
      const inWindow = openWindow() !== null;
      if (key === 'g') return startGo();
      // From a window G goes nowhere, but its letter is still not a key there.
      if (afterG) return !inWindow && goByKey(key);
      const rowAction = ROW_ACTIONS[key];
      if (rowAction) return pressRowAction(rowAction);
      if (inWindow) return false;

      switch (key) {
        case 'n':
          openQuickAdd();
          return true;
        case 'a':
          openChat();
          return true;
        case 'b':
        case '/':
          return focusSearch();
        case 'm':
          return pressButton(findTarget('reveal'));
        case '?':
          openShortcuts();
          return true;
        case 'arrowdown':
          if (event.shiftKey) return false;
          if (!leavesSearch(event)) return moveRow(1);
          return sendSearch() || moveRow(1, true);
        case 'arrowup':
          return !event.shiftKey && moveRow(-1);
        case 'arrowleft':
        case 'arrowright':
          return (
            event.shiftKey &&
            !event.repeat &&
            pressButton(
              findTarget(key === 'arrowleft' ? 'page-prev' : 'page-next'),
            )
          );
        default:
          return false;
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      // Some browser extensions send key events that have no key.
      if (!event.key || MODIFIERS.has(event.key)) return;
      if (window.location.pathname.startsWith('/auth')) return;
      if (isHeldEnter(event) || isOnOldRecord(event)) {
        event.preventDefault();
        return;
      }
      rememberPlace();
      const afterG = Date.now() < goUntil.current;
      // While G is held down it is still the same G.
      if (!event.repeat) goUntil.current = 0;

      if (isSaveKey(event)) {
        pressSave(event);
        return;
      }
      const done = isUndoKey(event)
        ? pressUndo(event)
        : isOurs(event) && act(event, afterG);
      if (done) event.preventDefault();
    };

    const stopTracking = trackInputMode();
    window.addEventListener('keydown', onKeyDown);
    return () => {
      stopTracking();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [signedOut, openQuickAdd, goTo]);

  return null;
}
