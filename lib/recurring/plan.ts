/** What the open due dates of a plan still cost, in order. The last one takes the rest. */
export function planPayments(
  open: readonly string[],
  whole: number,
  left: number,
): { due_date: string; importe: number }[] {
  // In cents: 0.3 - 0.1 - 0.1 is not 0.1.
  const part = Math.round(whole * 100);
  let rest = Math.round(left * 100);
  const payments: { due_date: string; importe: number }[] = [];
  for (const due_date of open) {
    if (rest <= 0) break;
    const cents = Math.min(part, rest);
    payments.push({ due_date, importe: cents / 100 });
    rest -= cents;
  }
  return payments;
}
