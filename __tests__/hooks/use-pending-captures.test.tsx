import { act, renderHook, waitFor } from '@testing-library/react';

jest.mock('next/navigation', () => ({ usePathname: () => '/records' }));

import * as hook from '@/hooks/use-pending-captures';

/*
 * The store is module-level and shared by these tests, so each one drives it
 * with forced refreshes (never throttled) and answers every request it
 * starts. The mount's own throttled read is answered when there is one.
 */

/** fetch answers queued by hand, so a request can be held in flight. */
const answers: ((response: { ok: boolean; body?: unknown }) => void)[] = [];
let fetchMock: jest.Mock;

beforeEach(() => {
  answers.length = 0;
  fetchMock = jest.fn(
    async () =>
      new Promise((resolve) => {
        answers.push(({ ok, body }) => resolve({ ok, json: async () => body }));
      }),
  );
  global.fetch = fetchMock as never;
});

async function answer(ok: boolean, body?: unknown) {
  await waitFor(() => expect(answers.length).toBeGreaterThan(0));
  await act(async () => {
    answers.shift()?.({ ok, body });
    await Promise.resolve();
  });
}

describe('usePendingCaptures', () => {
  it('follows a forced refresh that arrives while a request is in flight', async () => {
    const { result } = renderHook(() => hook.usePendingCaptures(true));
    let first!: Promise<void>;
    act(() => {
      first = hook.refreshPendingCaptures();
    });
    await waitFor(() => expect(answers.length).toBe(1));
    // A request is in flight; the owner confirms a capture now, twice over.
    let forced!: Promise<void>;
    act(() => {
      forced = hook.refreshPendingCaptures();
      void hook.refreshPendingCaptures();
    });
    await answer(true, { pending: 1 }); // started before the confirmation
    await answer(true, { pending: 0 }); // the one fresh request after it
    await act(async () => {
      await first;
      await forced;
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current).toBe(0);
  });

  it('refreshes at once when forced, even inside the navigation throttle', async () => {
    const { result } = renderHook(() => hook.usePendingCaptures(true));
    await act(async () => {
      const done = hook.refreshPendingCaptures();
      await answer(true, { pending: 2 });
      await done;
    });
    expect(result.current).toBe(2);
    // Within the 5 s navigation throttle.
    let forced!: Promise<void>;
    act(() => {
      forced = hook.refreshPendingCaptures();
    });
    await answer(true, { pending: 1 });
    await act(async () => forced);
    expect(result.current).toBe(1);
  });

  it('keeps the last known count when the count fails', async () => {
    const { result } = renderHook(() => hook.usePendingCaptures(true));
    await act(async () => {
      const done = hook.refreshPendingCaptures();
      await answer(true, { pending: 3 });
      await done;
    });
    let forced!: Promise<void>;
    act(() => {
      forced = hook.refreshPendingCaptures();
    });
    await answer(false, { error: 'x' });
    await act(async () => forced);
    expect(result.current).toBe(3);
  });
});
