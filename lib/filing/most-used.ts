/**
 * The value used most, given latest first, and how many times it was used.
 * On a tie the one used latest wins. `null` for an empty list.
 *
 * Values with the same key count as one, and the latest is returned, so the
 * owner's most recent spelling is the one that is kept.
 */
export function mostUsed<T>(
  latestFirst: readonly T[],
  keyOf: (item: T) => string,
): { item: T; count: number } | null {
  const groups = new Map<string, { item: T; count: number }>();
  for (const item of latestFirst) {
    const group = groups.get(keyOf(item));
    if (group) group.count += 1;
    else groups.set(keyOf(item), { item, count: 1 });
  }
  let best: { item: T; count: number } | null = null;
  // Groups are in order of their latest use, so only a larger count wins.
  for (const group of groups.values()) {
    if (best === null || group.count > best.count) best = group;
  }
  return best;
}
