import React from 'react';
import { View } from 'react-native';
import { AlertCircle, ArrowLeft, Crown, Medal, Trophy, WifiOff } from 'lucide-react-native';

import { nowUtcDateKey } from '@cynnix-studios/sudoku-core';
import { theme } from '@cynnix-studios/ui';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { getDailyAroundYou, getDailyTop100, type DailyLeaderboardRow } from '../../services/leaderboard';
import { getSettingsToggles } from '../../services/settingsModel';
import { useSettingsStore } from '../../state/useSettingsStore';
import { usePlayerStore } from '../../state/usePlayerStore';

function formatMs(ms: number): string {
  return `${Math.round(ms / 1000)}s`;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]!.slice(0, 1)}${parts[parts.length - 1]!.slice(0, 1)}`.toUpperCase();
}

function isVisualTest(): boolean {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return typeof globalThis !== 'undefined' && (globalThis as any).__VISUAL_TEST__ === true;
}

const MOCK_ROWS: DailyLeaderboardRow[] = [
  {
    utc_date: '2025-01-01',
    rank: 1,
    player_id: 'p1',
    display_name: 'ProGamer2024',
    score_ms: 98_750,
    raw_time_ms: 42_000,
    mistakes_count: 0,
    hints_used_count: 0,
    created_at: '2025-01-01T12:00:00.000Z',
  },
  {
    utc_date: '2025-01-01',
    rank: 2,
    player_id: 'p2',
    display_name: 'ElitePlayer',
    score_ms: 95_230,
    raw_time_ms: 44_000,
    mistakes_count: 1,
    hints_used_count: 0,
    created_at: '2025-01-01T12:00:01.000Z',
  },
  {
    utc_date: '2025-01-01',
    rank: 3,
    player_id: 'p3',
    display_name: 'MasterChief',
    score_ms: 92_100,
    raw_time_ms: 48_000,
    mistakes_count: 2,
    hints_used_count: 1,
    created_at: '2025-01-01T12:00:02.000Z',
  },
] as const;

function StatusCard({ icon, title, body }: { icon: React.ReactNode; title: string; body?: string }) {
  return (
    <MakeCard style={{ borderRadius: 18 }}>
      <View style={{ padding: 24, gap: 8, alignItems: 'center' }}>
        {icon}
        <MakeText weight="semibold" style={{ fontSize: 16 }}>
          {title}
        </MakeText>
        {body ? (
          <MakeText tone="secondary" style={{ fontSize: 13, textAlign: 'center', maxWidth: 420 }}>
            {body}
          </MakeText>
        ) : null}
      </View>
    </MakeCard>
  );
}

export function UltimateLeaderboardScreen({ onBack }: { onBack: () => void }) {
  const { theme: makeTheme } = useMakeTheme();
  const todayKey = nowUtcDateKey(Date.now());
  const settings = useSettingsStore((s) => s.settings);
  const toggles = settings ? getSettingsToggles(settings) : null;
  const zenModeEnabled = !!toggles?.zenMode;
  const signedIn = usePlayerStore((s) => s.profile?.mode === 'supabase');

  const [rows, setRows] = React.useState<DailyLeaderboardRow[]>([]);
  const [status, setStatus] = React.useState<'idle' | 'loading' | 'error' | 'unavailable'>('idle');
  // The leaderboard's player_id is a players-table id (not the auth user id), so the only
  // reliable way to highlight "you" is the same lookup the around-you endpoint performs.
  const [mePlayerId, setMePlayerId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (isVisualTest()) {
      setStatus('idle');
      setRows(MOCK_ROWS);
      return;
    }
    let cancelled = false;
    void (async () => {
      setStatus('loading');
      try {
        const res = await getDailyTop100({ utcDate: todayKey, tab: 'score' });
        if (cancelled) return;
        if (!res.ok) {
          setRows([]);
          setStatus(res.error.code === 'not_configured' ? 'unavailable' : 'error');
          return;
        }
        setRows(res.rows);
        setStatus('idle');
      } catch {
        // Defensive: never leave the screen stuck on Loading.
        if (cancelled) return;
        setRows([]);
        setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [todayKey]);

  // Best-effort "your row" highlight; any failure just skips the teal border.
  React.useEffect(() => {
    if (isVisualTest()) return;
    if (!signedIn) {
      setMePlayerId(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await getDailyAroundYou({ utcDate: todayKey, tab: 'score', window: 0 });
        if (cancelled) return;
        setMePlayerId(res.ok ? res.mePlayerId : null);
      } catch {
        if (cancelled) return;
        setMePlayerId(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [signedIn, todayKey]);

  return (
    <MakeScreen style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
      <View style={{ width: '100%', maxWidth: 896, alignSelf: 'center' }}>
        <MakeButton
          accessibilityLabel="Back"
          title="Back"
          variant="secondary"
          onPress={onBack}
          leftIcon={<ArrowLeft width={18} height={18} color={makeTheme.text.primary} />}
          contentStyle={{ paddingVertical: 10, paddingHorizontal: 14 }}
        />

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, marginBottom: 16 }}>
          <Trophy width={28} height={28} color={makeTheme.accentWarm} />
          <MakeText weight="bold" style={{ fontSize: 32 }}>
            Leaderboard
          </MakeText>
        </View>

        <MakeText tone="secondary" style={{ marginBottom: 12, fontVariant: ['tabular-nums'] }}>
          Today ({todayKey}) • Score ranking
        </MakeText>

        {status === 'loading' ? (
          <StatusCard icon={<Trophy width={24} height={24} color={makeTheme.text.muted} />} title="Loading…" />
        ) : null}
        {status === 'error' ? (
          <StatusCard
            icon={<AlertCircle width={24} height={24} color={makeTheme.text.muted} />}
            title="Couldn’t load the leaderboard"
            body="Check your connection, then come back to this screen."
          />
        ) : null}
        {status === 'unavailable' ? (
          <StatusCard
            icon={<WifiOff width={24} height={24} color={makeTheme.text.muted} />}
            title="Leaderboards aren’t available offline"
          />
        ) : null}
        {status === 'idle' && rows.length === 0 ? (
          <StatusCard
            icon={<Trophy width={24} height={24} color={makeTheme.accentWarm} />}
            title="No scores yet today"
            body="Complete today’s daily challenge to get on the board."
          />
        ) : null}

        <View style={{ gap: 10 }}>
          {status === 'idle'
            ? rows.slice(0, 25).map((r) => {
                const isTop = r.rank <= 3;
                const isMe = mePlayerId != null && r.player_id === mePlayerId;
                const badge =
                  r.rank === 1 ? (
                    <Crown width={18} height={18} color={makeTheme.accentWarm} />
                  ) : r.rank === 2 || r.rank === 3 ? (
                    <Medal width={18} height={18} color={makeTheme.accentWarm} />
                  ) : null;
                const name = r.display_name ?? 'Player';

                return (
                  <MakeCard
                    key={`${r.utc_date}-${r.rank}`}
                    style={isMe ? { borderRadius: 18, borderColor: makeTheme.accent } : { borderRadius: 18 }}
                  >
                    <View style={{ padding: 12 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                          <View style={{ width: 28, alignItems: 'center' }}>
                            {badge ?? (
                              <MakeText weight="bold" style={{ fontSize: 16, fontVariant: ['tabular-nums'] }}>
                                {r.rank}
                              </MakeText>
                            )}
                          </View>
                          <View
                            style={{
                              width: 44,
                              height: 44,
                              borderRadius: 22,
                              borderWidth: 1,
                              borderColor: makeTheme.card.border,
                              backgroundColor: makeTheme.input.background,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <MakeText weight="bold">{initials(name)}</MakeText>
                          </View>
                          <View style={{ flex: 1 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              {isTop ? (
                                <MakeText weight="bold" style={{ fontSize: 13, color: makeTheme.accentWarm, fontVariant: ['tabular-nums'] }}>
                                  #{r.rank}
                                </MakeText>
                              ) : null}
                              <MakeText weight={isTop ? 'bold' : 'semibold'} numberOfLines={1} style={{ flexShrink: 1 }}>
                                {name}
                              </MakeText>
                            </View>
                            <MakeText tone="secondary" numberOfLines={1} style={{ fontSize: 12, fontVariant: ['tabular-nums'] }}>
                              {zenModeEnabled ? `Score ${formatMs(r.score_ms)}` : `Score ${formatMs(r.score_ms)} • Time ${formatMs(r.raw_time_ms)}`}
                            </MakeText>
                          </View>
                        </View>

                        <View style={{ alignItems: 'flex-end' }}>
                          <MakeText weight="semibold" style={{ fontVariant: ['tabular-nums'] }}>
                            {formatMs(r.score_ms)}
                          </MakeText>
                          {zenModeEnabled ? null : (
                            <MakeText tone="muted" style={{ fontSize: 12, fontVariant: ['tabular-nums'] }}>
                              mistakes {r.mistakes_count} • hints {r.hints_used_count}
                            </MakeText>
                          )}
                        </View>
                      </View>
                    </View>
                  </MakeCard>
                );
              })
            : null}
        </View>

        <View style={{ height: theme.spacing.lg }} />
      </View>
    </MakeScreen>
  );
}
