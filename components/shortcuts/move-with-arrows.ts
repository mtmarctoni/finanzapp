const STEP: Record<string, number> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/** onKeyDown of a row of buttons. `pick` also clicks the button it moves to. */
export function moveWithArrows(
  event: React.KeyboardEvent<HTMLElement>,
  { pick = false }: { pick?: boolean } = {},
): void {
  const step = STEP[event.key] ?? 0;
  if (
    step === 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey
  ) {
    return;
  }

  const buttons = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
      'button:not(:disabled)',
    ),
  ];
  const from = buttons.findIndex((button) =>
    button.contains(event.target as Node),
  );
  if (from === -1) return;

  event.preventDefault();
  const next = buttons[(from + step + buttons.length) % buttons.length];
  next.focus();
  if (pick) next.click();
}
