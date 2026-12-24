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

/** What Tab or an arrow brought the focus to, until it is clicked. */
const reached = new WeakSet<Element>();

/** Follows the focus; returns the function that stops it. */
export function trackInputMode(): () => void {
  let last: 'move' | 'click' | 'other' = 'other';

  const onPointerDown = () => {
    last = 'click';
    // A click on what already has the focus moves nothing.
    if (document.activeElement) reached.delete(document.activeElement);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    last = MOVES.has(event.key) ? 'move' : 'other';
  };
  const onFocusIn = (event: FocusEvent) => {
    const el = event.target as Element;
    if (last === 'move') reached.add(el);
    if (last === 'click') reached.delete(el);
    // After any other key the app moves the focus, for example back to the row
    // whose window closed. How you got to that row stays the same.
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

/** True when Tab or an arrow brought the focus to where it is, not a click. */
export function reachedWithKeys(): boolean {
  return document.activeElement !== null && reached.has(document.activeElement);
}
