import { ROW } from './targets';

/*
 * `:focus-visible` cannot answer this: in Chrome, one key press after a click
 * makes the clicked button look as if the keys had reached it.
 */
const MOVES = new Set([
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

/** What Tab or an arrow brought the focus to, and its row, until it is clicked. */
const reached = new WeakSet<Element>();

/**
 * The row counts too: a question can take the place of its buttons, and then a
 * new button gets the focus back.
 */
function note(el: Element, byKeys: boolean) {
  for (const place of [el, el.closest(ROW)]) {
    if (!place) continue;
    if (byKeys) reached.add(place);
    else reached.delete(place);
  }
}

/** Follows the focus; returns the function that stops it. */
export function trackInputMode(): () => void {
  let last: 'move' | 'click' | 'other' = 'other';

  const onPointerDown = () => {
    last = 'click';
    // A click on what already has the focus moves nothing.
    if (document.activeElement) note(document.activeElement, false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    last = MOVES.has(event.key) ? 'move' : 'other';
  };
  const onFocusIn = (event: FocusEvent) => {
    // After any other key the app moves the focus, for example back to the row
    // whose window closed. How you got to that row stays the same.
    if (last === 'other' || !(event.target instanceof Element)) return;
    note(event.target, last === 'move');
  };
  // Capture: a handler in the page may keep the event for itself.
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('focusin', onFocusIn, true);
  return () => {
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('focusin', onFocusIn, true);
  };
}

/** True when Tab or an arrow brought the focus here, or to this row, not a click. */
export function reachedWithKeys(place = document.activeElement): boolean {
  return place !== null && reached.has(place);
}
