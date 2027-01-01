import React from 'react';
import { AppState, View } from 'react-native';

import { MakeButton } from '../components/make/MakeButton';
import { MakeText } from '../components/make/MakeText';
import { useMakeTheme } from '../components/make/MakeThemeProvider';
import { radius, space, type as typeScale } from '../theme/tokens';
import { usePlayerStore } from '../state/usePlayerStore';
import { computeNextProfileFromSession } from '../services/authBootstrapLogic';
import { getSessionUser, subscribeToAuthEvents } from '../services/auth';
import { listenForAccountWrites, syncSignedInSaveSlotsOnce } from '../services/cloudSaveSync';
import { setAccountOwner } from '../services/accountScope';
import { flushPendingDailySubmissions } from '../services/leaderboard';
import { getMyLeaderboardName, isAutoAssignedName } from '../services/leaderboardName';
import { readStoredGuestProfile, writeStoredGuestProfile } from '../services/profileStorage';
import { syncSettingsOnce } from '../services/settings';
import { trackEvent } from '../services/telemetry';
import { authRedirectErrorMessage, consumeAuthRedirectErrorFromUrl } from './authRedirectError';
import { clearLastSignedInUser, readLastSignedInUser, writeLastSignedInUser } from './lastSignedInUser';
import { recallPublicName, rememberPublicName } from './publicName';

type SignedInUser = { id: string; email: string | null; fullName: string | null };

type SessionRead =
  | { status: 'signed_in'; user: SignedInUser }
  | { status: 'signed_out' }
  /** The session could not be read at all (offline, refresh failed). NOT the same as signed out. */
  | { status: 'unknown' };

async function readSession(): Promise<SessionRead> {
  try {
    const user = await getSessionUser();
    if (!user) return { status: 'signed_out' };
    return { status: 'signed_in', user: { id: user.id, email: user.email ?? null, fullName: user.fullName ?? null } };
  } catch {
    return { status: 'unknown' };
  }
}

export function AuthBootstrap() {
  // This component sits outside the theme provider, so it reads the default theme. The inverse
  // (toast) colours are the same in every theme, so that is the right look either way.
  const { theme } = useMakeTheme();
  const [signInNotice, setSignInNotice] = React.useState<string | null>(null);

  // Magic-link failures (expired link, second click, mail scanner consumed the token) come back
  // in the URL. Read it once, on mount, before anything else strips it.
  React.useEffect(() => {
    const redirectError = consumeAuthRedirectErrorFromUrl();
    if (!redirectError) return;
    setSignInNotice(authRedirectErrorMessage(redirectError));
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    let generation = 0;
    /** The account whose Rankings name this session already has. */
    let namedAccount: string | null = null;

    // Persist guest profile so “Continue as Guest” survives reload.
    let lastProfile = usePlayerStore.getState().profile;
    setAccountOwner(lastProfile?.mode === 'supabase' ? lastProfile.userId : null);
    const stopSync = listenForAccountWrites();
    const unsubscribeProfile = usePlayerStore.subscribe((state) => {
      const profile = state.profile;
      if (profile === lastProfile) return;
      lastProfile = profile;
      setAccountOwner(profile?.mode === 'supabase' ? profile.userId : null);

      // The local guest ID also identifies that guest's personal bests.
      // Signing into an unrelated account must not orphan those records.
      if (profile?.mode === 'guest') void writeStoredGuestProfile(profile).catch(() => undefined);
    });

    /** Signed-out (or never signed in): restore the stored guest profile, if any. */
    const restoreGuest = async (request: number) => {
      const guest = await readStoredGuestProfile();
      if (cancelled || generation !== request) return;
      usePlayerStore.getState().setProfile(guest);
    };

    /**
     * The session read failed, so we do not know whether the player is signed in. Keep whatever
     * we already show, or fall back to the last account that was signed in on this device —
     * anything but silently presenting a signed-in player as signed out.
     */
    const keepLastKnownProfile = async (request: number) => {
      const current = usePlayerStore.getState().profile;
      if (current?.mode === 'supabase') return;
      const last = await readLastSignedInUser();
      if (cancelled || generation !== request) return;
      if (!last) {
        await restoreGuest(request);
        return;
      }
      usePlayerStore.getState().setProfile(
        computeNextProfileFromSession({ user: { ...last, id: last.userId } }),
      );
    };

    /** Read once per account: a name changed on another device shows here at the next start. */
    const refreshPublicName = async (userId: string) => {
      if (namedAccount === userId) return;
      namedAccount = userId;
      const current = await getMyLeaderboardName(userId);
      if (cancelled) return;
      if (!current.ok) {
        // Offline or refused: the next reconnect or return to the app tries again.
        if (namedAccount === userId) namedAccount = null;
        return;
      }
      if (current.name && !isAutoAssignedName(current.name)) await rememberPublicName(userId, current.name);
    };

    const applySignedIn = async (user: SignedInUser & { publicName: string | null }) => {
      const prev = usePlayerStore.getState().profile;
      usePlayerStore.getState().setProfile(computeNextProfileFromSession({ user }));
      void writeLastSignedInUser({ userId: user.id, email: user.email, fullName: user.fullName, publicName: user.publicName });
      void refreshPublicName(user.id);

      // Signed-in sync (best-effort).
      void syncSignedInSaveSlotsOnce(user.id);
      void syncSettingsOnce();
      // Only retries tied to this account and this device may be sent.
      void flushPendingDailySubmissions().catch(() => {});

      if (prev?.mode === 'guest') void trackEvent({ name: 'convert_guest_to_account' });
    };

    const reconcile = async () => {
      const request = ++generation;
      const session = await readSession();
      if (cancelled || request !== generation) return;

      if (session.status === 'signed_in') {
        const publicName = await recallPublicName(session.user.id);
        if (cancelled || request !== generation) return;
        // A working session means the sign-in landed; drop any stale link-failure notice.
        setSignInNotice(null);
        await applySignedIn({ ...session.user, publicName });
        return;
      }

      if (session.status === 'unknown') {
        await keepLastKnownProfile(request);
        return;
      }

      // Clean "no session": really signed out.
      void clearLastSignedInUser();
      await restoreGuest(request);
    };

    void reconcile();

    const unsubscribeAuth = subscribeToAuthEvents(() => {
      // Keep it simple: on any auth event, re-read session user and update profile.
      void reconcile();
    });

    // Revalidate the session on reconnect and when returning from another
    // device, even when no local writes are pending.
    const onOnline = () => {
      void reconcile();
    };
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') onOnline();
    });
    const canListenOnline = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
    if (canListenOnline) window.addEventListener('online', onOnline);

    return () => {
      cancelled = true;
      unsubscribeAuth();
      unsubscribeProfile();
      stopSync();
      appState.remove();
      if (canListenOnline) window.removeEventListener('online', onOnline);
    };
  }, []);

  if (!signInNotice) return null;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: space[4],
        right: space[4],
        top: space[6],
        alignItems: 'center',
        zIndex: 300,
      }}
    >
      <View
        accessibilityRole="alert"
        style={{
          backgroundColor: theme.inverse.surface,
          borderWidth: 1,
          borderColor: theme.inverse.border,
          borderRadius: radius.md,
          paddingHorizontal: space[4],
          paddingVertical: space[3],
          maxWidth: 480,
          gap: space[2],
        }}
      >
        <MakeText style={[typeScale.callout, { color: theme.inverse.text }]}>{signInNotice}</MakeText>
        <View style={{ alignSelf: 'flex-end' }}>
          <MakeButton
            accessibilityLabel="Dismiss sign-in message"
            title="Dismiss"
            variant="plain"
            onPress={() => setSignInNotice(null)}
            titleStyle={{ color: theme.inverse.text }}
          />
        </View>
      </View>
    </View>
  );
}
