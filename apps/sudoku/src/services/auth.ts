import { createTypedSupabaseClient, forgetSessionOnDevice } from '@cynnix-studios/supabase';
import {
  getSession,
  onAuthStateChange,
  signInWithApple,
  signInWithGoogle,
  signInWithOAuthRedirect,
  signOut,
} from '@cynnix-studios/game-foundation';

let supabaseClient: ReturnType<typeof createTypedSupabaseClient> | null = null;
let supabaseInitError: Error | null = null;

function getSupabase() {
  if (supabaseClient) return supabaseClient;
  if (supabaseInitError) throw supabaseInitError;
  try {
    supabaseClient = createTypedSupabaseClient(undefined, { offlineSignOut: true });
    return supabaseClient;
  } catch (e) {
    supabaseInitError = e instanceof Error ? e : new Error(String(e));
    throw supabaseInitError;
  }
}

export function isSupabaseConfigured(): boolean {
  try {
    getSupabase();
    return true;
  } catch {
    return false;
  }
}

export async function signInApple() {
  return signInWithApple(getSupabase());
}

export async function signInGoogle() {
  return signInWithGoogle(getSupabase());
}

export async function signInGoogleWeb(redirectTo?: string) {
  return signInWithOAuthRedirect(getSupabase(), 'google', redirectTo);
}

export const MAGIC_LINK_TIMEOUT_MS = 15_000;

/**
 * Reading the session is normally instant (local storage), but it runs through supabase-js's
 * cross-tab auth lock; generous enough for a healthy lock handoff plus the bounded lock wait
 * (AUTH_LOCK_ACQUIRE_TIMEOUT_MS), tight enough that callers degrade instead of hanging.
 */
export const GET_SESSION_TIMEOUT_MS = 8_000;

async function withTimeout<T>(work: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Email magic-link sign-in. Sends a one-time sign-in link to `email`.
 * `redirectTo` follows the same pattern as `signInGoogleWeb`: on web the caller
 * passes `window.location.origin` so the link lands back on the app.
 *
 * Bounded by a timeout: supabase-js has no request deadline here, so without one a stalled
 * connection leaves the sign-in UI spinning with no way out.
 */
export async function signInWithMagicLink(email: string, redirectTo?: string) {
  const { error } = await withTimeout(
    getSupabase().auth.signInWithOtp({
      email,
      options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
    }),
    MAGIC_LINK_TIMEOUT_MS,
    'Sending the sign-in link took too long. Check your connection and try again.',
  );
  if (error) throw error;
}

export async function signOutAll(owner: string) {
  const client = getSupabase();
  const current = await getSession(client).catch(() => undefined);
  if (current?.user?.id && current.user.id !== owner) throw new Error('Account changed.');
  try {
    await signOut(client);
    if (!(await getSession(client))) return;
  } catch {
    // Even a local-scope sign-out can fail before the SDK clears its session.
  }
  await forgetSessionOnDevice(client, owner);
}

export type SessionUserInfo = { id: string; email?: string | null; fullName?: string | null };

/** OAuth sign-ins carry a name (Google puts it in user_metadata); magic-link players have just the email. */
function sessionFullName(user: { user_metadata?: unknown }): string | null {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  for (const value of [meta.full_name, meta.name]) {
    if (typeof value === 'string' && value.trim().length > 0) return value;
  }
  return null;
}

export async function getSessionUser(): Promise<SessionUserInfo | null> {
  if (!isSupabaseConfigured()) return null;
  const session = await getSession(getSupabase());
  if (!session?.user?.id) return null;
  return { id: session.user.id, email: session.user.email ?? null, fullName: sessionFullName(session.user) };
}

/**
 * Identity fields for deriving a friendly default leaderboard name.
 * Never throws — a broken session read means "no identity", not a crashed caller.
 */
export async function getSessionIdentity(): Promise<{ userId: string; email: string | null; fullName: string | null } | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const session = await withTimeout(getSession(getSupabase()), GET_SESSION_TIMEOUT_MS, 'Timed out reading the auth session');
    const user = session?.user;
    if (!user?.id) return null;
    return { userId: user.id, email: user.email ?? null, fullName: sessionFullName(user) };
  } catch {
    return null;
  }
}

export function subscribeToAuthEvents(cb: (event: string) => void): () => void {
  if (!isSupabaseConfigured()) return () => {};
  return onAuthStateChange(getSupabase(), cb);
}

export async function getAccessToken(): Promise<string | null> {
  return (await getAccessSession())?.token ?? null;
}

/** Read both values in one bounded operation. A second auth read might see another account. */
export async function getAccessSession(): Promise<{ token: string; userId: string | null } | null> {
  // E2E test override (web export inlines EXPO_PUBLIC_* at build time).
  // A token by itself can never authorize a retry from an account-specific queue.
  const e2e = process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN;
  if (e2e && e2e.length > 0) return { token: e2e, userId: null };
  return getStoredAccessSession();
}

/** Account saves require a persisted user session and never accept a token-only override. */
export async function getStoredAccessSession(): Promise<{ token: string; userId: string | null } | null> {
  if (!isSupabaseConfigured()) return null;
  // "No token" (caller queues/skips and retries later) must be the worst case here: every
  // networked feature awaits this on its way to the wire, so a throw or a hang would take
  // telemetry, sync and score submission down with it. Bounded so even a misbehaving auth
  // internals path (e.g. a lock wait) cannot strand callers.
  try {
    const session = await withTimeout(
      getSession(getSupabase()),
      GET_SESSION_TIMEOUT_MS,
      'Timed out reading the auth session',
    );
    if (!session?.access_token) return null;
    return { token: session.access_token, userId: session.user?.id ?? null };
  } catch {
    return null;
  }
}



