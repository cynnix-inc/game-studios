import { createSaveService } from '@cynnix-studios/game-foundation';

/**
 * Remembers who was signed in last, so that an app start with no working network does not
 * misreport a signed-in player as signed out.
 *
 * Supabase cannot confirm a session offline once the access token has expired (the refresh call
 * fails), and the app used to collapse that into "signed out" — the menu then offered
 * "Sign In to Track Progress" to someone who was already signed in.
 *
 * This record is only ever used when the session read *failed*. A clean "no session" answer
 * (real sign-out, or a session the server rejected) clears it.
 */

const GAME_KEY = 'sudoku';
const SLOT = 'last_signed_in_user_v1';

const lastSignedInSaveService = createSaveService();

export type LastSignedInUser = {
  userId: string;
  email: string | null;
  /** Both feed the name on Home, so it reads the same with no network. */
  fullName: string | null;
  publicName: string | null;
};

const textOrNull = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

/** Records written before the names were added have only the first two fields. */
function isLastSignedInUser(v: unknown): v is Pick<LastSignedInUser, 'userId' | 'email'> & Record<string, unknown> {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  if (typeof o.userId !== 'string' || o.userId.length === 0) return false;
  return o.email === null || typeof o.email === 'string';
}

export async function readLastSignedInUser(): Promise<LastSignedInUser | null> {
  try {
    const saved = await lastSignedInSaveService.local.read<Record<string, unknown>>(GAME_KEY, SLOT);
    if (!saved) return null;
    const data = saved.data;
    if (!isLastSignedInUser(data)) return null;
    return {
      userId: data.userId, email: data.email ?? null,
      fullName: textOrNull(data.fullName), publicName: textOrNull(data.publicName),
    };
  } catch {
    return null;
  }
}

export async function writeLastSignedInUser(user: LastSignedInUser): Promise<void> {
  try {
    await lastSignedInSaveService.local.write({
      gameKey: GAME_KEY,
      slot: SLOT,
      data: { userId: user.userId, email: user.email ?? null, fullName: user.fullName, publicName: user.publicName },
    });
  } catch {
    // Best-effort: this only improves the offline experience.
  }
}

export async function clearLastSignedInUser(): Promise<void> {
  try {
    await lastSignedInSaveService.local.clear(GAME_KEY, SLOT);
  } catch {
    // Best-effort.
  }
}
