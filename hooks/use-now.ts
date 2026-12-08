'use client';

import { useState } from 'react';

/**
 * The current time, read once when the component mounts.
 *
 * Calling `new Date()` during render gives a different value on every render,
 * which the React Compiler's purity rule rejects: memoized values and children
 * could each see a different "now". Reading it once keeps one render
 * consistent. A screen left open past midnight keeps the old day until it
 * remounts, which is acceptable for the labels and defaults that use it.
 */
export function useNow(): Date {
  const [now] = useState(() => new Date());
  return now;
}
