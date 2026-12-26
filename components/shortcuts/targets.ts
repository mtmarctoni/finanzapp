type ShortcutName =
  | 'save'
  | 'search'
  | 'edit'
  | 'duplicate'
  | 'delete'
  | 'page-prev'
  | 'page-next'
  | 'undo'
  | 'reveal';

/** A row that the arrow keys can mark. */
export const ROW = '[data-shortcut-row]';

// A Radix popover also has role="dialog", but a list that drops down from a
// field is not a window.
const POPOVER = '[data-radix-popper-content-wrapper]';

/** The window on top, or null. */
export function openWindow(): HTMLElement | null {
  const windows = [
    ...document.querySelectorAll<HTMLElement>(
      '[role="dialog"][data-state="open"]',
    ),
  ].filter((el) => !el.closest(POPOVER));
  return windows.at(-1) ?? null;
}

/**
 * False for what no key may press: a page, a list or a row that is about to
 * change, the list of the other screen width, and the second copy that React
 * keeps in a hidden box while a page loads.
 */
export function takesKeys(el: Element): boolean {
  if (el.closest('[aria-busy="true"]')) return false;
  // jsdom has no checkVisibility.
  return typeof el.checkVisibility !== 'function' || el.checkVisibility();
}

/** The marked button: in the window on top if there is one, else on the page. */
export function findTarget(name: ShortcutName): HTMLElement | null {
  const targets = (openWindow() ?? document).querySelectorAll<HTMLElement>(
    `[data-shortcut="${name}"]`,
  );
  return [...targets].find(takesKeys) ?? null;
}

/** Clicks a button. False when it is missing or off. */
export function pressButton(button: HTMLElement | null): boolean {
  if (!button || button.matches(':disabled')) return false;
  button.click();
  return true;
}

/** Where letters belong to what has the focus. A tick box takes no letters. */
const TAKES_LETTERS = [
  'form',
  'input:not([type="checkbox"])',
  'textarea',
  'select',
  '[contenteditable="true"]',
  '[role="combobox"]',
  '[role="listbox"]',
  '[role="option"]',
  POPOVER,
  '[data-shortcuts="off"]',
].join(',');

/** True when letters belong to where the focus is. */
export function isTyping(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(TAKES_LETTERS) !== null;
}
