/** True on a phone or tablet: there, a focused field opens the on-screen keyboard. */
export function isTouchScreen(): boolean {
  // jsdom has no matchMedia.
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  );
}
