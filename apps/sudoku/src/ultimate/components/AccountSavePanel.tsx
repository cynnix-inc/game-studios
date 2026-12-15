import React from 'react';
import { View } from 'react-native';
import { Cloud, LogOut, Smartphone } from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeNotice } from '../../components/make/MakeIndicators';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { size, space, type as typeScale } from '../../theme/tokens';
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

  // What follows the account. Never claims more than the sync state confirms.
  const accountDetail =
    status === 'confirmed'
      ? 'Your five Free Play games, today’s Daily and your progress follow you across devices.'
      : status === 'saving'
        ? 'Saving your Free Play games, today’s Daily and your progress to your account.'
        : status === 'pending'
          ? 'Some changes have not reached your account yet. They are kept on this device until they do.'
          : 'Your progress is kept on this device until it can be saved to your account.';
  // What stays on this device (and could be lost if the device storage is cleared).
  const deviceDetail = scores
    ? 'A Daily score is waiting to post from this device. Only today and yesterday are eligible in UTC.'
    : 'Unfinished Archive puzzles stay here.';
  const needsRetry = confirm || status === 'pending' || status === 'unavailable' || !!scores;

  return (
    <View style={{ gap: space[5] }}>
      <MakeCard>
        <View style={{ padding: space[4], gap: space[4] }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[3] }}>
            <View style={{ marginTop: 1 }}>
              <Cloud size={size.icon} color={theme.accent} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: space[1] }}>
              <MakeText accessibilityLiveRegion="polite" style={[typeScale.headline, { color: theme.text.primary }]}>
                {labels[status]}
              </MakeText>
              <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{accountDetail}</MakeText>
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[3] }}>
            <View style={{ marginTop: 1 }}>
              <Smartphone size={size.icon} color={theme.accent} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: space[1] }}>
              <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>Only on this device</MakeText>
              <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{deviceDetail}</MakeText>
            </View>
          </View>

          {/* Risk sits beside the thing it affects, with the recovery next to it. */}
          {confirm ? (
            <MakeNotice
              tone="error"
              title="Not everything is saved"
              detail={
                unsaved
                  ? 'Your records are still unsaved. Retry before signing out. Closing the game could erase them.'
                  : 'Some changes are unconfirmed. Sign back in to this account on this device to retry. Clearing device storage could erase them.'
              }
            />
          ) : null}
          {needsRetry ? (
            <MakeButton
              title={busy ? 'Please wait…' : 'Retry'}
              variant={confirm ? 'primary' : 'secondary'}
              disabled={busy}
              onPress={() => void retry()}
            />
          ) : null}
          {confirm ? (
            <MakeButton title="Cancel" variant="secondary" disabled={busy} onPress={() => setConfirm(false)} />
          ) : null}
          {error ? (
            <MakeNotice tone="error" title="Sign-out could not be confirmed" detail="Try again." />
          ) : null}
        </View>
      </MakeCard>
      <MakeButton
        title={confirm ? 'Sign out anyway' : 'Sign out'}
        variant={confirm ? 'danger' : 'secondary'}
        disabled={busy}
        onPress={() => void leave(confirm)}
        leftIcon={<LogOut size={size.icon} color={confirm ? theme.danger.text : theme.text.primary} />}
      />
    </View>
  );
}
