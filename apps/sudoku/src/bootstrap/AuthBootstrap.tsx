import React from 'react';
import { Pressable, View } from 'react-native';

import { theme } from '@cynnix-studios/ui';

import { MakeText } from '../components/make/MakeText';
import { usePlayerStore } from '../state/usePlayerStore';
import { computeNextProfileFromSession } from '../services/authBootstrapLogic';
import { getAccessToken, getSessionUser, subscribeToAuthEvents } from '../services/auth';
import { migrateGuestLocalSavesToCloud, syncSignedInSaveSlotsOnce } from '../services/cloudSaveSync';
import { flushPendingDailySubmissions } from '../services/leaderboard';
import { clearStoredProfile, readStoredGuestProfile, writeStoredGuestProfile } from '../services/profileStorage';
import { syncSettingsOnce } from '../services/settings';
import { syncStatsOnce } from '../services/stats';
import { trackEvent } from '../services/telemetry';
import { authRedirectErrorMessage, consumeAuthRedirectErrorFromUrl } from './authRedirectError';
import { clearLastSignedInUser, readLastSignedInUser, writeLastSignedInUser } from './lastSignedInUser';

type SessionRead =
  | { status: 'signed_in'; user: { id: string; email: string | null } }
  | { status: 'signed_out' }
  /** The session could not be read at all (offline, refresh failed). NOT the same as signed out. */
  | { status: 'unknown' };

async function readSession(): Promise<SessionRead> {
  try {
    const user = await getSessionUser();
    if (!user) return { status: 'signed_out' };
    return { status: 'signed_in', user: { id: user.id, email: user.email ?? null } };
  } catch {
    return { status: 'unknown' };
  }
}

export function AuthBootstrap() {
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

    // Persist guest profile so “Continue as Guest” survives reload.
    let lastProfile = usePlayerStore.getState().profile;
    const unsubscribeProfile = usePlayerStore.subscribe((state) => {
      const profile = state.profile;
      if (profile === lastProfile) return;
      lastProfile = profile;

      if (profile?.mode === 'guest') {
        void writeStoredGuestProfile(profile);
        return;
      }
      // When switching away from guest (signed-in or null), clear stored guest profile.
      void clearStoredProfile();
    });

    /** Signed-out (or never signed in): restore the stored guest profile, if any. */
    const restoreGuest = async () => {
      const guest = await readStoredGuestProfile();
      if (cancelled) return;
      usePlayerStore.getState().setProfile(guest);
    };

    /**
     * The session read failed, so we do not know whether the player is signed in. Keep whatever
     * we already show, or fall back to the last account that was signed in on this device —
     * anything but silently presenting a signed-in player as signed out.
     */
    const keepLastKnownProfile = async () => {
      const current = usePlayerStore.getState().profile;
      if (current?.mode === 'supabase') return;
      const last = await readLastSignedInUser();
      if (cancelled) return;
      if (!last) {
        await restoreGuest();
        return;
      }
      usePlayerStore.getState().setProfile(
        computeNextProfileFromSession({ user: { id: last.userId, email: last.email } }),
      );
    };

    const applySignedIn = async (user: { id: string; email: string | null }) => {
      const prev = usePlayerStore.getState().profile;
      usePlayerStore.getState().setProfile(computeNextProfileFromSession({ user }));
      void writeLastSignedInUser({ userId: user.id, email: user.email });

      // Signed-in sync (best-effort).
      void syncSignedInSaveSlotsOnce(user.id);
      void syncSettingsOnce();
      void syncStatsOnce();
      // Retry any daily score submissions queued while offline/signed-out.
      void flushPendingDailySubmissions().catch(() => {});

      // If the previous profile was guest, migrate local saves into the account.
      if (prev?.mode === 'guest') {
        void trackEvent({ name: 'convert_guest_to_account' });
        const token = await getAccessToken();
        if (token) void migrateGuestLocalSavesToCloud({ token });
      }
    };

    const reconcile = async () => {
      const session = await readSession();
      if (cancelled) return;

      if (session.status === 'signed_in') {
        // A working session means the sign-in landed; drop any stale link-failure notice.
        setSignInNotice(null);
        await applySignedIn(session.user);
        return;
      }

      if (session.status === 'unknown') {
        await keepLastKnownProfile();
        return;
      }

      // Clean "no session": really signed out.
      void clearLastSignedInUser();
      await restoreGuest();
    };

    void reconcile();

    const unsubscribeAuth = subscribeToAuthEvents(() => {
      // Keep it simple: on any auth event, re-read session user and update profile.
      void reconcile();
    });

    // Web: retry queued daily submissions when connectivity returns.
    const onOnline = () => {
      void flushPendingDailySubmissions().catch(() => {});
    };
    const canListenOnline = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
    if (canListenOnline) window.addEventListener('online', onOnline);

    return () => {
      cancelled = true;
      unsubscribeAuth();
      unsubscribeProfile();
      if (canListenOnline) window.removeEventListener('online', onOnline);
    };
  }, []);

  if (!signInNotice) return null;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: theme.spacing.md,
        right: theme.spacing.md,
        top: theme.spacing.lg,
        alignItems: 'center',
        zIndex: 300,
      }}
    >
      <View
        style={{
          backgroundColor: 'rgba(15,23,42,0.92)',
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.15)',
          borderRadius: 12,
          paddingHorizontal: 16,
          paddingVertical: 10,
          maxWidth: 480,
        }}
      >
        <MakeText style={{ color: '#ffffff' }}>{signInNotice}</MakeText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss sign-in message"
          onPress={() => setSignInNotice(null)}
          style={{ alignSelf: 'flex-end', marginTop: 8, paddingHorizontal: 8, paddingVertical: 4 }}
        >
          <MakeText weight="semibold" style={{ color: '#ffffff' }}>
            Dismiss
          </MakeText>
        </Pressable>
      </View>
    </View>
  );
}
