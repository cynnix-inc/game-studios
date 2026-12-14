import React from 'react';
import { View } from 'react-native';
import { LogOut } from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { activeAccountId } from '../../services/accountScope';
import { hasUnsavedProgress } from '../../services/progression';
import { accountSyncState, observeAccountSync, syncSignedInSaveSlotsOnce } from '../../services/cloudSaveSync';
import { flushPendingDailySubmissions, pendingScoreCount } from '../../services/leaderboard';
import { getSessionUser, signOutAll } from '../../services/auth';
import { clearLastSignedInUser } from '../../bootstrap/lastSignedInUser';
import { readStoredGuestProfile } from '../../services/profileStorage';
import { usePlayerStore } from '../../state/usePlayerStore';
import { useUnsavedRecords } from './RecordSaveWarning';

const labels = {
  local: 'On this device',
  saving: 'Saving to account…',
  pending: 'Changes waiting to sync',
  confirmed: 'Saved to account',
  unavailable: 'Account save unavailable',
};

export function AccountSavePanel({ owner }: { owner: string }) {
  const { theme } = useMakeTheme();
  const unsaved = useUnsavedRecords();
  const observed = React.useSyncExternalStore(observeAccountSync, accountSyncState, accountSyncState);
  const status = observed === 'confirmed' && hasUnsavedProgress(owner) ? 'pending' : observed;
  const [scores, setScores] = React.useState<number | null>(null);
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    void pendingScoreCount(owner).then((count) => { if (live) setScores(count); }, () => { if (live) setScores(null); });
    return () => { live = false; };
  }, [owner, status]);

  async function retry() {
    setBusy(true);
    try {
      await Promise.all([syncSignedInSaveSlotsOnce(owner, { force: true }), flushPendingDailySubmissions()]);
      const count = await pendingScoreCount(owner);
      setScores(count);
      if (count === 0 && accountSyncState() === 'confirmed' && !hasUnsavedProgress(owner)) setConfirm(false);
    } catch {
      setScores(null);
    } finally {
      setBusy(false);
    }
  }

  async function leave(anyway: boolean) {
    setBusy(true);
    setError(false);
    try {
      if (!anyway) {
        const count = await pendingScoreCount(owner).catch(() => null);
        setScores(count);
        if (accountSyncState() !== 'confirmed' || count !== 0 || hasUnsavedProgress(owner)) {
          setConfirm(true);
          return;
        }
      }
      if (activeAccountId() !== owner) return;
      await signOutAll(owner);
      if (await getSessionUser()) throw new Error('Session remains active.');
      // Keep isolated, owner-bound offline changes for this player only.
      if (activeAccountId() === owner) {
        await clearLastSignedInUser();
        const guest = await readStoredGuestProfile();
        if (activeAccountId() === owner) usePlayerStore.getState().setProfile(guest);
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <MakeCard>
        <View style={{ padding: 18, gap: 10 }}>
          <MakeText weight="semibold" accessibilityLiveRegion="polite">{labels[status]}</MakeText>
          <MakeText tone="secondary" style={{ lineHeight: 20 }}>
            {scores ? 'A Daily score is waiting to post from this device. Only today and yesterday are eligible in UTC.'
              : 'Your five Free Play games, today’s Daily and progress follow your account. Unfinished archive puzzles stay here.'}
          </MakeText>
          {confirm ? (
            <MakeText weight="medium" accessibilityRole="alert">
              {unsaved ? 'Your records are still unsaved. Retry before signing out. Closing the game could erase them.'
                : 'Some changes are unconfirmed. Sign back in to this account on this device to retry. Clearing device storage could erase them.'}
            </MakeText>
          ) : null}
          {confirm || status === 'pending' || status === 'unavailable' || !!scores ? (
            <MakeButton title={busy ? 'Please wait…' : 'Retry'} disabled={busy} onPress={() => void retry()} />
          ) : null}
          {confirm ? (
            <MakeButton title="Cancel" variant="secondary" disabled={busy} onPress={() => setConfirm(false)} />
          ) : null}
          {error ? <MakeText accessibilityRole="alert">Sign-out could not be confirmed. Try again.</MakeText> : null}
        </View>
      </MakeCard>
      <MakeButton
        title={confirm ? 'Sign out anyway' : 'Sign Out'}
        variant="secondary" disabled={busy} onPress={() => void leave(confirm)}
        leftIcon={<LogOut width={18} height={18} color={theme.text.primary} />}
      />
    </View>
  );
}
