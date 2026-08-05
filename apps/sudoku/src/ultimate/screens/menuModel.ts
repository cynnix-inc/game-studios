import type { PlayerProfile } from '@cynnix-studios/game-foundation';

import { isSupabaseConfigured } from '../../services/backendConfig';

// v1 web ships offline-first (guest play). When no backend is configured,
// sign-in simply is not available: hide the CTA entirely instead of dead-ending.
export function shouldShowSignInButton(profile: PlayerProfile | null): boolean {
  if (profile?.mode === 'supabase') return false;
  return isSupabaseConfigured();
}
