/** Lets any control open the list of keys without sharing React state. */
export const OPEN_SHORTCUTS_EVENT = 'finanzapp:open-shortcuts';

export function openShortcuts(): void {
  window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT));
}
