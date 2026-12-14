import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { Database } from './types/database.types';
import { getSupabasePublicEnv, type SupabasePublicEnv } from './env';

export type TypedSupabaseClient = SupabaseClient<Database>;

type AsyncStorageLike = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

function isWebRuntime(): boolean {
  // Expo web / react-native-web provides a DOM; true React Native does not.
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function isReactNativeRuntime(): boolean {
  // RN sets navigator.product = 'ReactNative'. Web/Node do not.
  const nav = (globalThis as unknown as { navigator?: { product?: string } }).navigator;
  // NOTE: On Expo Web, navigator.product may still be 'ReactNative' (react-native-web),
  // but we must treat that as web so OAuth redirect sessions are detected in the URL.
  return nav?.product === 'ReactNative' && !isWebRuntime();
}

/**
 * How long an auth call may wait for the cross-tab session lock before proceeding without it.
 *
 * supabase-js serializes every auth operation (getSession, token refresh, ...) through a
 * navigator.locks Web Lock that is shared by ALL tabs of the site, and it waits for that lock
 * with NO timeout. Found in production 2026-08-10: one wedged tab held the lock for hours, which
 * silently blocked sign-in state, cloud sync, telemetry and daily score submission in every other
 * tab — including fresh ones. The scores sat in the pending queue and the leaderboard stayed
 * empty, with no error anywhere.
 *
 * Waiting briefly is still worthwhile (the lock prevents two tabs refreshing the same token at
 * once), but a bounded wait turns "another tab is stuck" from a permanent, invisible outage into
 * a few seconds' delay. Running without the lock risks at worst a redundant token refresh, which
 * the auth server tolerates (refresh-token reuse window).
 */
export const AUTH_LOCK_ACQUIRE_TIMEOUT_MS = 5_000;

type NavigatorLocksLike = {
  request: (
    name: string,
    options: { mode: 'exclusive'; signal?: AbortSignal },
    callback: () => Promise<unknown>,
  ) => Promise<unknown>;
};

/**
 * Bounded replacement for supabase-js's built-in navigator lock. Exported for tests.
 *
 * The `_acquireTimeout` supabase-js passes is -1 ("wait forever") on every call path; this
 * implementation ignores it and applies its own bound instead.
 */
export async function boundedNavigatorLock<R>(name: string, _acquireTimeout: number, fn: () => Promise<R>): Promise<R> {
  const locks = (globalThis as { navigator?: { locks?: NavigatorLocksLike } }).navigator?.locks;
  // No Web Locks API (React Native, Node/Jest, old browsers): behave like supabase-js's own
  // fallback and run the operation directly.
  if (!locks || typeof locks.request !== 'function') return await fn();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AUTH_LOCK_ACQUIRE_TIMEOUT_MS);
  try {
    return (await locks.request(name, { mode: 'exclusive', signal: controller.signal }, async () => await fn())) as R;
  } catch (e) {
    // Aborting only cancels a request that is still WAITING; once the lock is granted the abort
    // is inert. So reaching here via our own abort means the lock never became available — run
    // without it rather than hanging the app on a lock some other tab will never release.
    if (controller.signal.aborted && e instanceof Error && e.name === 'AbortError') {
      return await fn();
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// Sign-out must also work in a browser that gives this app an in-memory
// session. Use a known adapter for both paths, preserving Supabase's default
// project key so existing installations retain their session after upgrade.
function browserSessionStorage(): AsyncStorageLike {
  if (isWebRuntime()) {
    try {
      const storage = window.localStorage;
      const probe = 'sudoku-auth-probe-' + Math.random().toString(36);
      storage.setItem(probe, '1');
      storage.removeItem(probe);
      return {
        async getItem(key) { return storage.getItem(key); },
        async setItem(key, value) { storage.setItem(key, value); },
        async removeItem(key) { storage.removeItem(key); },
      };
    } catch {
      // Same fallback as supabase-js for browsers with storage disabled.
    }
  }
  const memory = new Map<string, string>();
  return {
    async getItem(key) { return memory.get(key) ?? null; },
    async setItem(key, value) { memory.set(key, value); },
    async removeItem(key) { memory.delete(key); },
  };
}

const sessionStores = new WeakMap<TypedSupabaseClient, { storage: AsyncStorageLike; key: string }>();

/** Last resort for an explicit sign-out while offline. Even the SDK's local
 * scope calls the network first when there is an access token. This forgets
 * just this player's session on this device. It cannot revoke other devices. */
export async function forgetSessionOnDevice(client: TypedSupabaseClient, owner: string) {
  const registration = sessionStores.get(client);
  if (!registration || !owner) throw new Error('Unknown session store.');
  const { storage, key } = registration;
  await boundedNavigatorLock('lock:' + key, -1, async () => {
    const raw = await storage.getItem(key);
    if (!raw) return;
    const session = JSON.parse(raw) as { user?: { id?: unknown } };
    if (session?.user?.id !== owner) throw new Error('Session has changed.');
    await storage.removeItem(key);
    if (await storage.getItem(key)) throw new Error('Could not clear the local session.');
  });
  // With the local token absent the SDK can clear its auxiliary state and
  // notify auth listeners (including other tabs) without a logout request.
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) throw error;
  const checked = await client.auth.getSession();
  if (checked.error || checked.data.session || await storage.getItem(key)) {
    throw new Error('Could not confirm local sign-out.');
  }
}

export function createTypedSupabaseClient(env?: SupabasePublicEnv, options?: { offlineSignOut?: boolean }): TypedSupabaseClient {
  const { url, anonKey } = env ?? getSupabasePublicEnv();
  const shouldUseAsyncStorage = isReactNativeRuntime();

  // supabase-js expects an async storage adapter on React Native, otherwise sessions won't persist.
  // Keep this Node-safe by dynamically importing AsyncStorage only when the adapter is used.
  const storage: AsyncStorageLike | undefined = shouldUseAsyncStorage
    ? {
        async getItem(key) {
          const mod = await import('@react-native-async-storage/async-storage');
          return mod.default.getItem(key);
        },
        async setItem(key, value) {
          const mod = await import('@react-native-async-storage/async-storage');
          await mod.default.setItem(key, value);
        },
        async removeItem(key) {
          const mod = await import('@react-native-async-storage/async-storage');
          await mod.default.removeItem(key);
        },
      }
    : options?.offlineSignOut ? browserSessionStorage() : undefined;

  const key = 'sb-' + new URL(url).hostname.split('.')[0] + '-auth-token';
  const client = createClient<Database>(url, anonKey, {
    auth: {
      storageKey: key,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: !shouldUseAsyncStorage,
      storage,
      // Never wait forever on the cross-tab auth lock — see boundedNavigatorLock above.
      lock: boundedNavigatorLock,
    },
  });
  if (storage) sessionStores.set(client, { storage, key });
  return client;
}



