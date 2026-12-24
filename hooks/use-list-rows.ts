'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * The rows of a list. They load again with `reload`, and whenever `load` is
 * another function: a search, another page, another order. The old rows stay on
 * screen until the new ones are there.
 */
export function useListRows<Rows extends { failed?: boolean }>(
  load: () => Promise<Rows>,
  none: Rows,
) {
  const [shown, setShown] = useState<{
    rows: Rows;
    by: (() => Promise<Rows>) | null;
  }>({ rows: none, by: null });
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    // A newer search, page or reload takes over; its late answer is dropped.
    let cancelled = false;
    void load().then((rows) => {
      if (cancelled) return;
      setShown((old) =>
        // The same list did not load again: what is on screen is still right.
        rows.failed && old.by === load ? old : { rows, by: load },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [load, reloads]);

  return {
    rows: shown.rows,
    loaded: shown.by !== null,
    /** True while the rows on screen are those of the search or page before. */
    areOld: shown.by !== load,
    setRows: useCallback(
      (change: (rows: Rows) => Rows) =>
        setShown((old) => ({ ...old, rows: change(old.rows) })),
      [],
    ),
    reload: useCallback(() => setReloads((count) => count + 1), []),
  };
}
