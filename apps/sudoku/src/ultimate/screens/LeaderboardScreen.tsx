import React from 'react';
import { Pressable, View } from 'react-native';
import { AlertCircle, ArrowLeft, ChevronLeft, ChevronRight, Crown, Medal, Trophy, WifiOff } from 'lucide-react-native';

import { nowUtcDateKey } from '@cynnix-studios/sudoku-core';
import { theme } from '@cynnix-studios/ui';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { buildDailyDateNav } from '../../services/dailyCalendarModel';
import { getDailyAroundYou, getDailyTop100, type DailyLeaderboardRow, type LeaderboardTab } from '../../services/leaderboard';
import { getSettingsToggles } from '../../services/settingsModel';
import { trackEvent } from '../../services/telemetry';
import { useSettingsStore } from '../../state/useSettingsStore';
import { usePlayerStore } from '../../state/usePlayerStore';
import { formatElapsedSecondsMMSS } from './game/formatTime';

/** Same m:ss format the in-game timer uses, so a run reads identically on every screen. */
function formatMs(ms: number): string {
  return formatElapsedSecondsMMSS(Math.floor(ms / 1000));
}

/** How many top rows the board renders before the pinned "your rank" card. */
const VISIBLE_ROW_COUNT = 25;

/** Both ranking tabs map to real server views (see `viewNameForTab` in the leaderboard service). */
const RANKING_TABS: ReadonlyArray<{ key: LeaderboardTab; label: string; caption: string }> = [
  { key: 'score', label: 'Score', caption: 'Score ranking' },
  { key: 'raw_time', label: 'Raw Time', caption: 'Raw time ranking' },
];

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

function LeaderboardRowCard({
  row,
  isMe,
  zenModeEnabled,
}: {
  row: DailyLeaderboardRow;
  isMe: boolean;
  zenModeEnabled: boolean;
}) {
  const { theme: makeTheme } = useMakeTheme();
  const isTop = row.rank <= 3;
  const badge =
    row.rank === 1 ? (
      <Crown width={18} height={18} color={makeTheme.accentWarm} />
    ) : row.rank === 2 || row.rank === 3 ? (
      <Medal width={18} height={18} color={makeTheme.accentWarm} />
    ) : null;
  const name = row.display_name ?? 'Player';

  return (
    <MakeCard style={isMe ? { borderRadius: 18, borderColor: makeTheme.accent } : { borderRadius: 18 }}>
      <View style={{ padding: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            <View style={{ width: 28, alignItems: 'center' }}>
              {badge ?? (
                <MakeText weight="bold" style={{ fontSize: 16, fontVariant: ['tabular-nums'] }}>
                  {row.rank}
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
                    #{row.rank}
                  </MakeText>
                ) : null}
                <MakeText weight={isTop ? 'bold' : 'semibold'} numberOfLines={1} style={{ flexShrink: 1 }}>
                  {name}
                </MakeText>
              </View>
              <MakeText tone="secondary" numberOfLines={1} style={{ fontSize: 12, fontVariant: ['tabular-nums'] }}>
                {zenModeEnabled
                  ? `Score ${formatMs(row.score_ms)}`
                  : `Score ${formatMs(row.score_ms)} • Time ${formatMs(row.raw_time_ms)}`}
              </MakeText>
            </View>
          </View>

          <View style={{ alignItems: 'flex-end' }}>
            <MakeText weight="semibold" style={{ fontVariant: ['tabular-nums'] }}>
              {formatMs(row.score_ms)}
            </MakeText>
            {zenModeEnabled ? null : (
              <MakeText tone="muted" style={{ fontSize: 12, fontVariant: ['tabular-nums'] }}>
                mistakes {row.mistakes_count} • hints {row.hints_used_count}
              </MakeText>
            )}
          </View>
        </View>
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

  const [tab, setTab] = React.useState<LeaderboardTab>('score');
  // Past-day boards are view-only. Nothing here submits; ranked submission rules
  // (today/yesterday only) live in the leaderboard service and are untouched.
  const [selectedDateKey, setSelectedDateKey] = React.useState<string>(todayKey);
  const dateNav = buildDailyDateNav({ dateKey: selectedDateKey, todayKey });
  const boardDateKey = dateNav.dateKey;
  const prevDateKey = dateNav.prevDateKey;
  const nextDateKey = dateNav.nextDateKey;

  const [rows, setRows] = React.useState<DailyLeaderboardRow[]>([]);
  // Starts at 'loading': the fetch effect runs after the first paint, and an 'idle'
  // start briefly rendered the "No scores yet today" card before loading even began.
  const [status, setStatus] = React.useState<'idle' | 'loading' | 'error' | 'unavailable'>('loading');
  // The leaderboard's player_id is a players-table id (not the auth user id), so the only
  // reliable way to highlight "you" is the same lookup the around-you endpoint performs.
  const [mePlayerId, setMePlayerId] = React.useState<string | null>(null);
  // The around-you lookup already returns the player's own ranked row; keep it so players
  // outside the visible top rows can still see where they stand.
  const [meRow, setMeRow] = React.useState<DailyLeaderboardRow | null>(null);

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
        const res = await getDailyTop100({ utcDate: boardDateKey, tab });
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
  }, [boardDateKey, tab]);

  // Owner ruling (2026-08-05): leaderboard_view fires once per screen visit (not per
  // tab/date change). Fail-soft: trackEvent never throws and no-ops without telemetry env.
  const viewTracked = React.useRef(false);
  React.useEffect(() => {
    if (viewTracked.current) return;
    viewTracked.current = true;
    if (isVisualTest()) return;
    void trackEvent({ name: 'leaderboard_view', props: { tab, utc_date: boardDateKey } });
  }, [tab, boardDateKey]);

  // Best-effort "your row" highlight; any failure just skips the teal border.
  React.useEffect(() => {
    if (isVisualTest()) return;
    if (!signedIn) {
      setMePlayerId(null);
      setMeRow(null);
      return;
    }
    // Reset first so a board switch never shows the previous board's "your rank" row.
    setMePlayerId(null);
    setMeRow(null);
    let cancelled = false;
    void (async () => {
      try {
        const res = await getDailyAroundYou({ utcDate: boardDateKey, tab, window: 0 });
        if (cancelled) return;
        if (!res.ok) {
          setMePlayerId(null);
          setMeRow(null);
          return;
        }
        setMePlayerId(res.mePlayerId);
        // window: 0 returns exactly the player's own ranked row (empty if they didn't rank that day).
        setMeRow(res.rows.find((r) => r.player_id === res.mePlayerId) ?? null);
      } catch {
        if (cancelled) return;
        setMePlayerId(null);
        setMeRow(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [signedIn, boardDateKey, tab]);

  const visibleRows = rows.slice(0, VISIBLE_ROW_COUNT);
  const pinnedMeRow =
    meRow != null && !visibleRows.some((r) => r.player_id === meRow.player_id) ? meRow : null;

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

        {/* Ranking tabs — same selected-card pattern as the Mode picker on Free Play setup. */}
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
          {RANKING_TABS.map((t) => {
            const selected = tab === t.key;
            return (
              <Pressable
                key={t.key}
                accessibilityRole="button"
                accessibilityLabel={t.caption}
                accessibilityState={{ selected }}
                onPress={() => setTab(t.key)}
                style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.96 : 1 })}
              >
                <MakeCard
                  style={{
                    borderRadius: 12,
                    borderColor: selected ? makeTheme.accent : makeTheme.card.border,
                    borderWidth: selected ? 2 : 1,
                  }}
                >
                  <View style={{ paddingVertical: 10, alignItems: 'center' }}>
                    <MakeText weight="semibold" tone={selected ? 'primary' : 'secondary'} style={{ fontSize: 14 }}>
                      {t.label}
                    </MakeText>
                  </View>
                </MakeCard>
              </Pressable>
            );
          })}
        </View>

        {/* Day navigation — archive boards back to the first daily ever published (view-only). */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <MakeButton
            title=""
            accessibilityLabel="Previous day"
            variant="secondary"
            elevation="flat"
            disabled={!dateNav.canGoPrev}
            onPress={prevDateKey ? () => setSelectedDateKey(prevDateKey) : undefined}
            leftIcon={<ChevronLeft width={16} height={16} color={makeTheme.text.primary} />}
            contentStyle={{ width: 36, height: 36, paddingVertical: 0, paddingHorizontal: 0 }}
          />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <MakeText weight="semibold" style={{ fontVariant: ['tabular-nums'] }}>
              {dateNav.isToday ? `Today (${boardDateKey})` : boardDateKey}
            </MakeText>
            <MakeText tone="secondary" style={{ fontSize: 12 }}>
              {RANKING_TABS.find((t) => t.key === tab)?.caption ?? 'Score ranking'}
            </MakeText>
          </View>
          <MakeButton
            title=""
            accessibilityLabel="Next day"
            variant="secondary"
            elevation="flat"
            disabled={!dateNav.canGoNext}
            onPress={nextDateKey ? () => setSelectedDateKey(nextDateKey) : undefined}
            leftIcon={<ChevronRight width={16} height={16} color={makeTheme.text.primary} />}
            contentStyle={{ width: 36, height: 36, paddingVertical: 0, paddingHorizontal: 0 }}
          />
        </View>
        {dateNav.isToday ? null : (
          <View style={{ alignItems: 'center', marginBottom: 12 }}>
            <MakeButton
              title="Today"
              accessibilityLabel="Jump back to today"
              variant="secondary"
              elevation="flat"
              radius={12}
              onPress={() => setSelectedDateKey(todayKey)}
              contentStyle={{ paddingVertical: 8, paddingHorizontal: 16 }}
            />
          </View>
        )}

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
        {status === 'idle' && rows.length === 0 && pinnedMeRow == null ? (
          dateNav.isToday ? (
            <StatusCard
              icon={<Trophy width={24} height={24} color={makeTheme.accentWarm} />}
              title="No scores yet today"
              body="Complete today’s daily challenge to get on the board."
            />
          ) : (
            <StatusCard
              icon={<Trophy width={24} height={24} color={makeTheme.accentWarm} />}
              title="No scores for this day"
              body="Nobody posted a ranked run on this daily."
            />
          )
        ) : null}

        <View style={{ gap: 10 }}>
          {status === 'idle'
            ? visibleRows.map((r) => (
                <LeaderboardRowCard
                  key={`${r.utc_date}-${r.rank}`}
                  row={r}
                  isMe={mePlayerId != null && r.player_id === mePlayerId}
                  zenModeEnabled={zenModeEnabled}
                />
              ))
            : null}
        </View>

        {/* Ranked outside the visible rows: show the player their own standing rather than
            nothing at all (the data is already fetched by the around-you lookup). */}
        {status === 'idle' && pinnedMeRow ? (
          <View style={{ gap: 6, marginTop: 12 }}>
            <MakeText tone="muted" style={{ fontSize: 12 }}>
              Your rank
            </MakeText>
            <LeaderboardRowCard row={pinnedMeRow} isMe zenModeEnabled={zenModeEnabled} />
          </View>
        ) : null}

        <View style={{ height: theme.spacing.lg }} />
      </View>
    </MakeScreen>
  );
}
