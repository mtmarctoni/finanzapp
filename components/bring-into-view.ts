/**
 * Brings the message of a failed save into view. The browser can still have its
 * own scroll to the cursor to do: Firefox at the start of the next frame, Safari
 * at its end. So this one waits for the frame after it.
 */
export function bringIntoView(message: HTMLElement | null) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => message?.scrollIntoView({ block: 'center' })),
  );
}
