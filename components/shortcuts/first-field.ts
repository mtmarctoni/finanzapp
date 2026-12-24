/** True on a phone or tablet: there, a focused field opens the on-screen keyboard. */
export function isTouchScreen(): boolean {
  // jsdom has no matchMedia.
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  );
}

/**
 * For the `onOpenAutoFocus` of a window. The cursor starts in the field marked
 * `data-first-field`, with its text selected. On a phone, or without such a
 * field, the window itself gets the focus.
 */
export function focusFirstField(event: Event): void {
  event.preventDefault();
  const opened = event.currentTarget as HTMLElement;
  const field = isTouchScreen()
    ? null
    : opened.querySelector<HTMLElement>('[data-first-field]');
  (field ?? opened).focus();
  if (field instanceof HTMLInputElement) field.select();
}
