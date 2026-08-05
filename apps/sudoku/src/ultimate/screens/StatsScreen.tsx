import React from 'react';
import { View } from 'react-native';
import { ArrowLeft, BarChart3, CheckCircle2, Clock, Target, Timer, TrendingUp } from 'lucide-react-native';

import { theme } from '@cynnix-studios/ui';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import type { PlayerProfile } from '@cynnix-studios/game-foundation';
import { loadLocalStats } from '../../services/stats';
import { summarizeStats, winRatePct, type StatsSummary } from '../../services/statsSummary';
import { getSettingsToggles } from '../../services/settingsModel';
import { useSettingsStore } from '../../state/useSettingsStore';
import { formatElapsedSecondsMMSS } from './game/formatTime';

function usernameFromProfile(profile: PlayerProfile | null): string {
  if (!profile) return '';
  if (profile.mode === 'supabase') return profile.displayName ?? profile.email ?? 'Account';
  return profile.displayName;
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours <= 0) return `${minutes}m`;
  return `${hours}h ${minutes.toString().padStart(2, '0')}m`;
}

function formatAvgSolve(completedTimeMs: number, completedCount: number): string {
  if (completedCount <= 0) return '—';
  return formatElapsedSecondsMMSS(Math.floor(completedTimeMs / completedCount / 1000));
}

function difficultyLabel(difficulty: string): string {
  if (difficulty === 'unknown') return 'Other';
  return difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
}

const EMPTY_SUMMARY: StatsSummary = {
  startedCount: 0,
  completedCount: 0,
  abandonedCount: 0,
  playTimeMs: 0,
  completedTimeMs: 0,
  mistakesCount: 0,
  hintsUsedCount: 0,
  byDifficulty: [],
};

export function UltimateStatsScreen({ profile, onBack }: { profile: PlayerProfile | null; onBack: () => void }) {
  const { theme: makeTheme } = useMakeTheme();
  const username = usernameFromProfile(profile);
  const settings = useSettingsStore((s) => s.settings);
  const toggles = settings ? getSettingsToggles(settings) : null;
  const zenModeEnabled = !!toggles?.zenMode;

  const [excludeZen, setExcludeZen] = React.useState(true);
  const [loading, setLoading] = React.useState(true);
  const [summary, setSummary] = React.useState<StatsSummary>(EMPTY_SUMMARY);

  React.useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      const stats = await loadLocalStats();
      if (!alive) return;
      setSummary(summarizeStats(stats, { includeZen: !excludeZen }));
      setLoading(false);
    })();

    return () => {
      alive = false;
    };
  }, [excludeZen]);

  const hasAnyStats = summary.startedCount > 0 || summary.completedCount > 0;

  // Zen Mode hides time-pressure numbers (parity with the in-game HUD): keep counts, drop times.
  const tiles = [
    { label: 'Puzzles Solved', value: loading ? '—' : summary.completedCount.toLocaleString(), icon: Target, emphasis: true },
    { label: 'Win Rate', value: loading ? '—' : `${winRatePct(summary)}%`, icon: TrendingUp, emphasis: false },
    ...(zenModeEnabled
      ? []
      : [
          { label: 'Play Time', value: loading ? '—' : formatDuration(summary.playTimeMs), icon: Clock, emphasis: false },
          { label: 'Avg Solve Time', value: loading ? '—' : formatAvgSolve(summary.completedTimeMs, summary.completedCount), icon: Timer, emphasis: false },
        ]),
  ] as const;

  return (
    <MakeScreen style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
      <View style={{ width: '100%', maxWidth: 1024, alignSelf: 'center' }}>
        <MakeButton
          accessibilityLabel="Back"
          title="Back"
          variant="secondary"
          onPress={onBack}
          leftIcon={<ArrowLeft width={18} height={18} color={makeTheme.text.primary} />}
          contentStyle={{ paddingVertical: 10, paddingHorizontal: 14 }}
        />

        <MakeText weight="bold" style={{ fontSize: 32, marginTop: 12, marginBottom: 16 }}>
          {username ? `${username}’s Stats` : 'Your Stats'}
        </MakeText>

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <MakeText tone="muted" style={{ fontSize: 12 }}>
            {excludeZen ? 'Excluding Zen runs' : 'Including Zen runs'}
          </MakeText>
          <MakeButton
            accessibilityLabel={excludeZen ? 'Include Zen runs' : 'Exclude Zen runs'}
            title={excludeZen ? 'Include Zen' : 'Exclude Zen'}
            variant="secondary"
            elevation="flat"
            radius={12}
            onPress={() => setExcludeZen((v) => !v)}
            contentStyle={{ height: 36, paddingVertical: 0, paddingHorizontal: 12 }}
            titleStyle={{ fontSize: 12, lineHeight: 16 }}
          />
        </View>

        {/* Overview tiles */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
          {tiles.map(({ label, value, icon: Icon, emphasis }) => (
            <MakeCard key={label} style={{ borderRadius: 18, width: '48%' as unknown as number }}>
              <View style={{ padding: 16, gap: 10 }}>
                <Icon width={20} height={20} color={makeTheme.text.muted} />
                <MakeText
                  weight="bold"
                  style={{
                    fontSize: 26,
                    fontVariant: ['tabular-nums'],
                    color: emphasis ? makeTheme.accent : makeTheme.text.primary,
                  }}
                >
                  {value}
                </MakeText>
                <MakeText tone="muted" style={{ fontSize: 12 }}>
                  {label}
                </MakeText>
              </View>
            </MakeCard>
          ))}
        </View>

        {/* Per-difficulty results */}
        {!loading && !hasAnyStats ? (
          <MakeCard style={{ borderRadius: 18 }}>
            <View style={{ padding: 20, gap: 8, alignItems: 'center' }}>
              <CheckCircle2 width={24} height={24} color={makeTheme.text.muted} />
              <MakeText weight="semibold" style={{ fontSize: 16 }}>
                No stats yet
              </MakeText>
              <MakeText tone="secondary" style={{ fontSize: 13, textAlign: 'center' }}>
                Finish a puzzle and your results will show up here.
              </MakeText>
            </View>
          </MakeCard>
        ) : (
          <MakeCard style={{ borderRadius: 18 }}>
            <View style={{ padding: 16, gap: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <BarChart3 width={20} height={20} color={makeTheme.accent} />
                <MakeText weight="semibold" style={{ fontSize: 18 }}>
                  By Difficulty
                </MakeText>
              </View>

              {loading ? (
                <MakeText tone="muted" style={{ fontSize: 12 }}>
                  Loading…
                </MakeText>
              ) : (
                summary.byDifficulty.map((row) => {
                  const pct = winRatePct(row);
                  return (
                    <View key={row.difficulty} style={{ gap: 6 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <MakeText weight="semibold">{difficultyLabel(row.difficulty)}</MakeText>
                        <MakeText tone="secondary" style={{ fontSize: 12, fontVariant: ['tabular-nums'] }}>
                          {zenModeEnabled
                            ? `${row.completedCount}/${row.startedCount} solved`
                            : `${row.completedCount}/${row.startedCount} solved • avg ${formatAvgSolve(row.completedTimeMs, row.completedCount)}`}
                        </MakeText>
                      </View>
                      <View
                        accessibilityLabel={`${difficultyLabel(row.difficulty)} win rate ${pct}%`}
                        style={{
                          height: 6,
                          borderRadius: 999,
                          backgroundColor: makeTheme.input.background,
                          borderWidth: 1,
                          borderColor: makeTheme.card.border,
                          overflow: 'hidden',
                        }}
                      >
                        <View style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: '100%', backgroundColor: makeTheme.accent }} />
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          </MakeCard>
        )}

        <MakeText tone="muted" style={{ fontSize: 12, marginTop: 12 }}>
          Stats are stored on this device and sync when you’re signed in.
        </MakeText>

        <View style={{ height: theme.spacing.lg }} />
      </View>
    </MakeScreen>
  );
}
