import type { GuestProfile } from '@cynnix-studios/game-foundation';
import { createSaveService } from '@cynnix-studios/game-foundation';

const GAME_KEY = 'sudoku';
const SLOT = 'player_profile_v1';

const profileSaveService = createSaveService();

function isGuestProfile(v: unknown): v is GuestProfile {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return o.mode === 'guest' && typeof o.guestId === 'string' && typeof o.displayName === 'string';
}

/** Never throws: a corrupt or unreadable profile must not stop guest restore at boot. */
export async function readStoredGuestProfile(): Promise<GuestProfile | null> {
  let saved: Awaited<ReturnType<typeof profileSaveService.local.read<Record<string, unknown>>>> = null;
  try {
    saved = await profileSaveService.local.read<Record<string, unknown>>(GAME_KEY, SLOT);
  } catch {
    return null;
  }
  if (!saved) return null;
  const data = saved.data;
  if (!isGuestProfile(data)) return null;
  return data;
}

export async function writeStoredGuestProfile(profile: GuestProfile): Promise<void> {
  await profileSaveService.local.write({
    gameKey: GAME_KEY,
    slot: SLOT,
    data: profile,
  });
}

export async function clearStoredProfile(): Promise<void> {
  await profileSaveService.local.clear(GAME_KEY, SLOT);
}


