type ShortcutName =
  | 'save'
  | 'search'
  | 'edit'
  | 'duplicate'
  | 'delete'
  | 'page-prev'
  | 'page-next'
  | 'undo';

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

/** False for what no key may press: a page or a list that is about to change. */
export function takesKeys(el: Element): boolean {
  return !el.closest('[aria-busy="true"]');
}

/** The marked button: in the window on top if there is one, else on the page. */
export function findTarget(name: ShortcutName): HTMLElement | null {
  const targets = (openWindow() ?? document).querySelectorAll<HTMLElement>(
    `[data-shortcut="${name}"]`,
  );
  return [...targets].find(takesKeys) ?? null;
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
