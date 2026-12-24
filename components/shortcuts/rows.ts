import { reachedWithKeys } from './reached-with-keys';
import { findTarget, openWindow, pressButton, ROW, takesKeys } from './targets';

/** Where the marked row stood, and in which list. Another address has no place. */
let place: { href: string; index: number } | null = null;

const rowsOnScreen = () =>
  [...document.querySelectorAll<HTMLElement>(ROW)].filter(takesKeys);

/** The row with the focus. The arrows go on from it, also after a click. */
function focusedRow(): HTMLElement | null {
  const row = document.activeElement?.closest<HTMLElement>(ROW) ?? null;
  return row && takesKeys(row) ? row : null;
}

/** Called on every key press: notes the place of the focused row for this address. */
export function rememberPlace(): void {
  const row = focusedRow();
  if (row) {
    place = { href: window.location.href, index: rowsOnScreen().indexOf(row) };
  }
}

function nextIndex(rows: HTMLElement[], step: 1 | -1): number {
  const current = focusedRow();
  if (current) return rows.indexOf(current) + step;
  if (place?.href === window.location.href) {
    // The row is gone, and the one below it has moved up into its place.
    return Math.min(place.index + (step === 1 ? 0 : -1), rows.length - 1);
  }
  return step === 1 ? 0 : -1;
}

/** Moves the focus to a row. False when it did not move. */
export function moveRow(step: 1 | -1, fromTop = false): boolean {
  const rows = rowsOnScreen();
  const index = fromTop ? 0 : nextIndex(rows, step);
  if (index < 0 || index >= rows.length) return false;
  const row = rows[index];
  const button = row.querySelector<HTMLElement>(
    'button:not(:disabled):not([role="checkbox"]), a[href]',
  );
  if (!button) return false;

  button.focus({ preventScroll: true });
  if (document.activeElement !== button) return false;
  // The browser would leave a row that is half in view where it is.
  row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  rememberPlace();
  return true;
}

/** Edits, duplicates or deletes the marked row, or the record in the open window. */
export function pressRowAction(name: 'edit' | 'duplicate' | 'delete'): boolean {
  if (openWindow()) return pressButton(findTarget(name));

  // Never on a row that was clicked: there the key may be a mistake.
  const row = focusedRow();
  if (!row || !reachedWithKeys(row)) return false;
  const mark = `[data-shortcut="${name}"]`;
  const own = row.querySelector<HTMLElement>(mark);
  if (own) return pressButton(own);
  // In Recurrentes the buttons are in the panel beside the list.
  const beside = [...document.querySelectorAll<HTMLElement>(mark)].find(
    (el) => !el.closest(ROW) && takesKeys(el),
  );
  return pressButton(beside ?? null);
}
