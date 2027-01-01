import { usePlayerStore } from '../state/usePlayerStore';
import { readLastSignedInUser, writeLastSignedInUser } from './lastSignedInUser';

/** This session's copy. It is ahead of the saved one during a rename, and all there is when storage is blocked. */
let known: { userId: string; name: string } | null = null;

/** The name this device already knows for an account, or null before the first answer from the server. */
export async function recallPublicName(userId: string): Promise<string | null> {
  if (known?.userId === userId) return known.name;
  const last = await readLastSignedInUser();
  return last?.userId === userId ? last.publicName : null;
}

/**
 * The server confirmed the name this player has in Rankings: show it everywhere at once, and keep
 * it on this device so the next start shows it without waiting for the network.
 */
export async function rememberPublicName(userId: string, name: string): Promise<void> {
  known = { userId, name };
  const { profile, setProfile } = usePlayerStore.getState();
  // Another account may have signed in while the name was on its way.
  if (profile?.mode !== 'supabase' || profile.userId !== userId) return;
  if (profile.displayName !== name) setProfile({ ...profile, displayName: name });
  const last = await readLastSignedInUser();
  if (last?.userId === userId && last.publicName !== name) await writeLastSignedInUser({ ...last, publicName: name });
}
