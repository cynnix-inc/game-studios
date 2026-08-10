/**
 * Regression tests for the wedged-tab outage (found in production 2026-08-10).
 *
 * supabase-js serializes every auth operation through a navigator.locks Web Lock shared by all
 * tabs of the site and waits for it with no timeout. One stuck tab held the lock for hours and
 * silently disabled sign-in state, cloud sync, telemetry and daily score submission in every
 * other tab. boundedNavigatorLock caps the wait and then runs the operation without the lock.
 */

import { AUTH_LOCK_ACQUIRE_TIMEOUT_MS, boundedNavigatorLock } from '@cynnix-studios/supabase';

type LocksApi = { locks?: unknown };

function setNavigatorLocks(locks: unknown): () => void {
  const g = globalThis as unknown as { navigator?: LocksApi };
  const hadNavigator = 'navigator' in g;
  const prevNavigator = g.navigator;
  const prevLocks = prevNavigator?.locks;
  if (prevNavigator) {
    Object.defineProperty(prevNavigator, 'locks', { value: locks, configurable: true, writable: true });
  } else {
    g.navigator = { locks } as LocksApi;
  }
  return () => {
    if (!hadNavigator) {
      delete (g as { navigator?: unknown }).navigator;
      return;
    }
    Object.defineProperty(g.navigator as object, 'locks', { value: prevLocks, configurable: true, writable: true });
  };
}

afterEach(() => {
  jest.useRealTimers();
});

test('without a Web Locks API the operation just runs', async () => {
  const restore = setNavigatorLocks(undefined);
  try {
    await expect(boundedNavigatorLock('lock-name', -1, async () => 'ran')).resolves.toBe('ran');
  } finally {
    restore();
  }
});

test('an available lock is used and the result passed through', async () => {
  const seen: string[] = [];
  const restore = setNavigatorLocks({
    request: async (name: string, _opts: unknown, cb: () => Promise<unknown>) => {
      seen.push(name);
      return await cb();
    },
  });
  try {
    await expect(boundedNavigatorLock('sb-auth-lock', -1, async () => 42)).resolves.toBe(42);
    expect(seen).toEqual(['sb-auth-lock']);
  } finally {
    restore();
  }
});

test('a lock another tab never releases only delays the operation, not forever', async () => {
  jest.useFakeTimers();
  // Simulates the browser: the request never grants, and aborting the signal rejects it.
  const restore = setNavigatorLocks({
    request: (_name: string, opts: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        opts.signal?.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }),
  });
  try {
    let ran = false;
    const p = boundedNavigatorLock('sb-auth-lock', -1, async () => {
      ran = true;
      return 'fallback';
    });
    // Nothing may run while we are still politely waiting for the lock.
    await Promise.resolve();
    expect(ran).toBe(false);

    jest.advanceTimersByTime(AUTH_LOCK_ACQUIRE_TIMEOUT_MS + 1);
    await expect(p).resolves.toBe('fallback');
    expect(ran).toBe(true);
  } finally {
    restore();
  }
});

test('a real error from the lock callback is not swallowed', async () => {
  const restore = setNavigatorLocks({
    request: async (_name: string, _opts: unknown, cb: () => Promise<unknown>) => await cb(),
  });
  try {
    await expect(
      boundedNavigatorLock('sb-auth-lock', -1, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
  } finally {
    restore();
  }
});
