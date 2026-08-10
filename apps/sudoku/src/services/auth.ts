import { createTypedSupabaseClient } from '@cynnix-studios/supabase';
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
    supabaseClient = createTypedSupabaseClient();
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

export async function signOutAll() {
  return signOut(getSupabase());
}

export type SessionUserInfo = { id: string; email?: string | null };

export async function getSessionUser(): Promise<SessionUserInfo | null> {
  if (!isSupabaseConfigured()) return null;
  const session = await getSession(getSupabase());
  if (!session?.user?.id) return null;
  return { id: session.user.id, email: session.user.email ?? null };
}

/**
 * Identity fields for deriving a friendly default leaderboard name. `fullName` is only present
 * for OAuth sign-ins (Google puts it in user_metadata); magic-link users have just the email.
 * Never throws — a broken session read means "no identity", not a crashed caller.
 */
export async function getSessionIdentity(): Promise<{ email: string | null; fullName: string | null } | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const session = await withTimeout(getSession(getSupabase()), GET_SESSION_TIMEOUT_MS, 'Timed out reading the auth session');
    const user = session?.user;
    if (!user) return null;
    const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
    const fullName =
      typeof meta.full_name === 'string' && meta.full_name.trim().length > 0
        ? meta.full_name
        : typeof meta.name === 'string' && meta.name.trim().length > 0
          ? meta.name
          : null;
    return { email: user.email ?? null, fullName };
  } catch {
    return null;
  }
}

export function subscribeToAuthEvents(cb: (event: string) => void): () => void {
  if (!isSupabaseConfigured()) return () => {};
  return onAuthStateChange(getSupabase(), cb);
}

export async function getAccessToken(): Promise<string | null> {
  // E2E test override (web export inlines EXPO_PUBLIC_* at build time).
  // This allows deterministic Playwright smoke tests without real OAuth.
  const e2e = process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN;
  if (e2e && e2e.length > 0) return e2e;

  if (!isSupabaseConfigured()) return null;
  // "No token" (caller queues/skips and retries later) must be the worst case here: every
  // networked feature awaits this on its way to the wire, so a throw or a hang would take
  // telemetry, sync and score submission down with it. Bounded so even a misbehaving auth
  // internals path (e.g. a lock wait) cannot strand callers.
  try {
    const supabase = getSupabase();
    const { data } = await withTimeout(
      supabase.auth.getSession(),
      GET_SESSION_TIMEOUT_MS,
      'Timed out reading the auth session',
    );
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}



