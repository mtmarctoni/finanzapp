import { act, renderHook, waitFor } from '@testing-library/react';

jest.mock('next/navigation', () => ({ usePathname: () => '/records' }));

import * as hook from '@/hooks/use-pending-captures';

/*
 * The store is module-level and shared by these tests. Each test starts from
 * the same state anyway, so it passes alone or in any order: the clock moves
 * past the navigation throttle, the mount's own read is always made and is
 * answered with 0, and every request a test starts is answered.
 */

/** fetch answers queued by hand, so a request can be held in flight. */
const answers: ((response: { ok: boolean; body?: unknown }) => void)[] = [];
let fetchMock: jest.Mock;

const realNow = Date.now.bind(Date);
let clockOffset = 0;

beforeEach(() => {
  // A minute later than the previous test: past the 5 s throttle.
  clockOffset += 60_000;
  jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clockOffset);
  answers.length = 0;
  fetchMock = jest.fn(
    async () =>
      await new Promise((resolve) => {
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

afterEach(() => {
  jest.restoreAllMocks();
});

/** Render the hook and answer its mount read: nothing waiting. */
async function mount() {
  const rendered = renderHook(() => hook.usePendingCaptures(true));
  await answer(true, { pending: 0 });
  expect(rendered.result.current).toBe(0);
  fetchMock.mockClear();
  return rendered;
}

describe('usePendingCaptures', () => {
  it('follows a forced refresh that arrives while a request is in flight', async () => {
    const { result } = await mount();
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
    const { result } = await mount();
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
    await act(async () => await forced);
    expect(result.current).toBe(1);
  });

  it('keeps the last known count when the count fails', async () => {
    const { result } = await mount();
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
    await act(async () => await forced);
    expect(result.current).toBe(3);
  });
});
