import { ROW, takesKeys } from './targets';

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
export function moveRow(step: 1 | -1): boolean {
  const rows = rowsOnScreen();
  const index = nextIndex(rows, step);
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
