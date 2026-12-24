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

/** The marked button: in the window on top if there is one, else on the page. */
export function findTarget(name: ShortcutName): HTMLElement | null {
  return (openWindow() ?? document).querySelector<HTMLElement>(
    `[data-shortcut="${name}"]`,
  );
}
