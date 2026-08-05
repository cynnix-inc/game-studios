import type { TypedSupabaseClient } from '@cynnix-studios/supabase';

export type OAuthProvider = 'google' | 'apple';

/**
 * Sign out, and make sure the LOCAL session is gone even when the server cannot be reached.
 *
 * supabase-js only removes the persisted session when the /logout call succeeds (or fails with
 * 401/403/404). Offline, it returns a retryable error and leaves the session on disk — the user
 * taps "Sign out", sees the signed-out UI, and is silently signed back in on the next load.
 * On a shared computer that is a real problem, so we fall back to a local-only sign-out.
 */
export async function signOut(supabase: TypedSupabaseClient) {
  let failed = false;
  try {
    const { error } = await supabase.auth.signOut();
    failed = Boolean(error);
  } catch {
    failed = true;
  }
  if (!failed) return;
  // Local scope clears persisted storage without a network round-trip.
  await supabase.auth.signOut({ scope: 'local' });
}

export async function getSession(supabase: TypedSupabaseClient) {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export function onAuthStateChange(
  supabase: TypedSupabaseClient,
  cb: (event: string) => void,
) {
  const { data } = supabase.auth.onAuthStateChange((event) => cb(event));
  return () => data.subscription.unsubscribe();
}

/**
 * Web OAuth flow. On native, prefer `signInWithApple()` / `signInWithGoogle()`.
 */
export async function signInWithOAuthRedirect(
  supabase: TypedSupabaseClient,
  provider: OAuthProvider,
  redirectTo?: string,
) {
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: redirectTo ? { redirectTo } : undefined,
  });
  if (error) throw error;
}



