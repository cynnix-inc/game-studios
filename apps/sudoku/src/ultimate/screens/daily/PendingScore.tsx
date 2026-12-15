import React from 'react';
import { CloudOff } from 'lucide-react-native';
import { MakeButton } from '../../../components/make/MakeButton';
import { MakeNotice } from '../../../components/make/MakeIndicators';
import { usePlayerStore } from '../../../state/usePlayerStore';
import { flushPendingDailySubmissions, hasPendingDailyScore } from '../../../services/leaderboard';

/**
 * A result that is saved on this device but not yet posted to Rankings (rule X4: a queued score
 * must look different from a posted one). A missing queue entry alone never proves that the server
 * posted a score.
 */
export function PendingScore({ day, onRefresh }: { day: string; onRefresh?: () => void }) {
  const owner = usePlayerStore(s => s.profile?.mode === 'supabase' ? s.profile.userId : null);
  const [queued, setQueued] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let active = true;
    setQueued(false);
    setFailed(false);
    if (!owner) return;
    const check = () => {
      void hasPendingDailyScore(owner, day).then((pending) => {
        if (active) setQueued(pending);
      }).catch(() => undefined);
    };
    check();
    const timer = setInterval(check, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [owner, day]);
  if (!queued || !owner) return null;
  return (
    <MakeNotice
      icon={CloudOff}
      title={failed ? 'Still waiting to upload. Check your connection.' : 'Your score is waiting to upload from this device.'}
      action={
        <MakeButton
          title={busy ? 'Sending…' : 'Retry upload'}
          variant="secondary"
          disabled={busy}
          onPress={async () => {
            setBusy(true);
            try {
              await flushPendingDailySubmissions();
              const pending = await hasPendingDailyScore(owner, day);
              setQueued(pending);
              setFailed(pending);
              if (!pending) onRefresh?.();
            } catch { setFailed(true); }
            finally { setBusy(false); }
          }}
        />
      }
    />
  );
}
