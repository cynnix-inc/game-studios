import type { PlayerProfile } from '@cynnix-studios/game-foundation';

import { deriveDefaultLeaderboardName } from './leaderboardName';

export type SessionLike =
  | null
  | {
      user: {
        id: string;
        email?: string | null;
        /** From the sign-in provider (Google). Email sign-ins have none. */
        fullName?: string | null;
        /** The player's name in Rankings, once the server has confirmed it. */
        publicName?: string | null;
      };
    };

export function computeNextProfileFromSession(session: SessionLike): PlayerProfile | null {
  if (!session) return null;
  const { id, email, fullName, publicName } = session.user;
  return {
    mode: 'supabase',
    userId: id,
    email: email ?? null,
    // One name everywhere: the one in Rankings, else the one Rankings would start this player with.
    displayName: publicName ?? deriveDefaultLeaderboardName({ fullName, email }),
  };
}
