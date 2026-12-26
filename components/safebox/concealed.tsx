/** Dots for a hidden value, and "Importe oculto" for a screen reader. */
export function Concealed({ dots }: { dots: number }): React.JSX.Element {
  return (
    <span className="tracking-[0.04em] text-faint">
      <span aria-hidden>{'•'.repeat(dots)}</span>
      <span className="sr-only">Importe oculto</span>
    </span>
  );
}
