import { getSupabasePublicEnv } from '@cynnix-studios/supabase';

// Neutral home for "does this build have a backend?" checks so UI code can
// branch without importing service modules (leaderboard re-exports for its callers).
export function isSupabaseConfigured(): boolean {
  // getSupabasePublicEnv throws when the public env vars are absent (offline/unconfigured builds).
  // Services must not propagate that throw; callers use this to branch instead.
  try {
    getSupabasePublicEnv();
    return true;
  } catch {
    return false;
  }
}
