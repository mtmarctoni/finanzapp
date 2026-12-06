'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useSyncExternalStore } from 'react';

/**
 * How many screenshot captures wait for review, for the navigation badge.
 *
 * One module-level store, so the sidebar and the mobile tab bar (both mounted,
 * one hidden by CSS) share a single request. Refreshed on navigation and when
 * the installed app comes back to the foreground, which is exactly when a
 * capture sent from the share sheet has had time to land.
 *
 * Also mirrored onto the home-screen icon through the Badging API where the
 * platform allows it (iOS shows it only once notifications are permitted for
 * the installed app); silently skipped elsewhere.
 */

let pending = 0;
let lastFetch = 0;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Navigation churn should not turn into a request per click. */
const MIN_INTERVAL_MS = 5_000;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function mirrorOnAppIcon(count: number) {
  if (!('setAppBadge' in navigator)) return;
  const call =
    count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge();
  call.catch(() => {
    // Not permitted or not supported: the in-app badge still shows.
  });
}

async function load(): Promise<void> {
  try {
    const response = await fetch('/api/captures/pending', {
      cache: 'no-store',
    });
    if (!response.ok) return;
    const data = (await response.json()) as { pending?: unknown };
    if (typeof data.pending === 'number' && data.pending !== pending) {
      pending = data.pending;
      listeners.forEach((listener) => listener());
    }
    mirrorOnAppIcon(pending);
  } catch {
    // Offline or signed out: keep the last known count.
  } finally {
    lastFetch = Date.now();
  }
}

async function refresh(force: boolean): Promise<void> {
  if (inflight) return inflight;
  if (!force && Date.now() - lastFetch < MIN_INTERVAL_MS) return;
  inflight = load();
  try {
    await inflight;
  } finally {
    inflight = null;
  }
}

/** Call after confirming or deleting a capture so the badge follows at once. */
export function refreshPendingCaptures() {
  void refresh(true);
}

export function usePendingCaptures(enabled: boolean): number {
  const pathname = usePathname();
  const count = useSyncExternalStore(
    subscribe,
    () => pending,
    () => 0,
  );

  useEffect(() => {
    if (!enabled) return;
    void refresh(false);
  }, [enabled, pathname]);

  useEffect(() => {
    if (!enabled) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [enabled]);

  return enabled ? count : 0;
}
