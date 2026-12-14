import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { CalendarDays, ChevronDown, ChevronUp } from 'lucide-react-native';
import { computeScoreMs } from '@cynnix-studios/sudoku-core';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { buildDailyDateNav } from '../../services/dailyCalendarModel';
import { getDailyAroundYou, getDailyTop100, type DailyLeaderboardRow, type LeaderboardTab } from '../../services/leaderboard';
import { trackEvent } from '../../services/telemetry';
import { usePlayerStore } from '../../state/usePlayerStore';
import { PendingScore } from './daily/PendingScore';
import { DailyFrame, useDailySelection } from './daily/DailyFrame';
import { formatRunTime, penaltyLabel, runDetails, visibleStandings } from './daily/competitionModel';
import { formatUtcDateLabel } from './daily/daySelectionModel';

const PAGE_SIZE = 25;

const TABS = [
  { key: 'score', label: 'Score', caption: 'Score ranking' },
  { key: 'raw_time', label: 'Raw time', caption: 'Raw time ranking' },
] as const;

// Only the visual harness uses local examples. Its two views deliberately have different winners.
function visualRows(dateKey: string, tab: LeaderboardTab): DailyLeaderboardRow[] {
  const examples = [
    { display_name: 'ProGamer2024', raw_time_ms: 42_000, mistakes_count: 2 },
    { display_name: 'ElitePlayer', raw_time_ms: 48_000, mistakes_count: 0 },
    { display_name: 'MasterChief', raw_time_ms: 56_000, mistakes_count: 1 },
  ];
  const metric = tab === 'score' ? 'score_ms' : 'raw_time_ms';
  return examples
    .map((row) => ({
      ...row,
      utc_date: dateKey,
      player_id: row.display_name,
      created_at: dateKey + 'T12:00:00.000Z',
      hints_used_count: 0,
      score_ms: computeScoreMs(row),
    }))
    .sort((a, b) => a[metric] - b[metric])
    .map((row, i) => ({ ...row, rank: i + 1 }));
}

function RankingRow({ row, isMe, tab }: { row: DailyLeaderboardRow; isMe: boolean; tab: LeaderboardTab }) {
  const { theme } = useMakeTheme();
  const [expanded, setExpanded] = React.useState(false);
  const byTime = tab === 'raw_time';
  const name = row.display_name?.trim() || 'Player';
  const primary = formatRunTime(byTime ? row.raw_time_ms : row.score_ms);
  const secondary = byTime ? `Score ${formatRunTime(row.score_ms)}` : `Raw time ${formatRunTime(row.raw_time_ms)}`;
  const label = `${byTime ? 'Raw time' : 'Score'} ${primary}`;
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: theme.card.border }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Rank ${row.rank}, ${name}${isMe ? ', you' : ''}, ${label}, ${secondary}`}
        accessibilityHint="Show or hide mistakes, hints and time penalties"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        style={(state) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: 8,
          paddingVertical: 12,
          backgroundColor: isMe || state.pressed || ('hovered' in state && state.hovered)
            ? theme.card.hoverBackground
            : 'transparent',
        })}
      >
        <MakeText
          weight="semibold"
          style={{ minWidth: 26, color: isMe ? theme.accent : row.rank === 1 ? theme.accentWarm : theme.text.secondary, fontVariant: ['tabular-nums'] }}
        >
          {row.rank}
        </MakeText>
        <View style={{ flex: 1, gap: 3 }}>
          <MakeText weight="semibold" numberOfLines={expanded ? undefined : 1}>
            {name}
          </MakeText>
          {isMe ? <MakeText weight="semibold" style={{ color: theme.accent, fontSize: 13 }}>You</MakeText> : null}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 3 }}>
          <MakeText accessibilityLabel={label} weight="bold" style={{ fontSize: 18, fontVariant: ['tabular-nums'] }}>
            {primary}
          </MakeText>
          <MakeText tone="secondary" style={{ fontSize: 13, fontVariant: ['tabular-nums'] }}>
            {secondary}
          </MakeText>
        </View>
        <Chevron color={theme.text.secondary} size={15} />
      </Pressable>
      {expanded ? (
        <MakeText tone="secondary" style={{ fontSize: 14, paddingHorizontal: 8, paddingBottom: 14 }}>
          {runDetails(row.mistakes_count, row.hints_used_count)} · Penalty {penaltyLabel(row.raw_time_ms, row.score_ms)}
        </MakeText>
      ) : null}
    </View>
  );
}

type Board = { status: 'loading' | 'unavailable' | 'error' } | { status: 'ready'; rows: DailyLeaderboardRow[] };

function Standings({ dateKey, tab, signedIn, visual }: {
  dateKey: string;
  tab: LeaderboardTab;
  signedIn: boolean;
  visual: boolean;
}) {
  const { theme } = useMakeTheme();
  const [board, setBoard] = React.useState<Board>({ status: 'loading' });
  const [viewer, setViewer] = React.useState<{ id: string; row: DailyLeaderboardRow | null } | null>(null);
  const [count, setCount] = React.useState(PAGE_SIZE);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (visual) {
      setBoard({ status: 'ready', rows: visualRows(dateKey, tab) });
      return;
    }
    let active = true;
    const query = { utcDate: dateKey, tab };
    void getDailyTop100(query).then((result) => {
      if (!active) return;
      if (result.ok) setBoard({ status: 'ready', rows: result.rows });
      else setBoard({ status: result.error.code === 'not_configured' ? 'unavailable' : 'error' });
    }).catch(() => {
      if (active) setBoard({ status: 'error' });
    });

    // The player table has its own IDs. An auth ID cannot identify a leaderboard row.
    if (signedIn) {
      void getDailyAroundYou({ ...query, window: 0 }).then((result) => {
        if (!active || !result.ok || !result.mePlayerId) return;
        setViewer({
          id: result.mePlayerId,
          row: result.rows.find((row) => row.player_id === result.mePlayerId) ?? null,
        });
      }).catch(() => {
        // A missing personal rank must not block the public board.
      });
    }
    return () => { active = false; };
  }, [dateKey, tab, signedIn, visual, attempt]);

  // A newly posted result can appear in the personal lookup before the public list refreshes.
  if (board.status !== 'ready' || (!board.rows.length && !viewer?.row)) {
    const message = {
      loading: 'Loading rankings…',
      unavailable: 'Rankings are unavailable.',
      error: 'Couldn’t load rankings. Check your connection.',
      ready: 'No scores recorded for this day.',
    }[board.status];
    return (
      <View style={{ paddingVertical: 42, alignItems: 'center', gap: 16 }}>
        <MakeText accessibilityLiveRegion="polite" tone="secondary" style={{ textAlign: 'center' }}>
          {message}
        </MakeText>
        {board.status === 'error' ? (
          <MakeButton
            title="Try again"
            variant="secondary"
            elevation="flat"
            onPress={() => {
              setBoard({ status: 'loading' });
              setViewer(null);
              setAttempt((value) => value + 1);
            }}
          />
        ) : null}
      </View>
    );
  }

  const { visible, pinned } = visibleStandings(board.rows, count, viewer);
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: theme.card.border }}>
      {pinned ? <RankingRow row={pinned} isMe tab={tab} /> : null}
      {visible.map((row) => (
        <RankingRow key={row.player_id} row={row} isMe={viewer?.id === row.player_id} tab={tab} />
      ))}
      {count < board.rows.length ? (
        <MakeButton title="Show more" variant="ghost" onPress={() => setCount((value) => value + PAGE_SIZE)} />
      ) : null}
    </View>
  );
}

export function UltimateLeaderboardScreen({ onBack, initialDateKey, onOpenArchive }: {
  onBack: () => void;
  initialDateKey?: string | null;
  onOpenArchive?: (dateKey: string) => void;
}) {
  const { theme } = useMakeTheme();
  const { todayKey, selectedDateKey, selectDate } = useDailySelection(initialDateKey);
  const { dateKey, isToday, prevDateKey, nextDateKey } = buildDailyDateNav({ dateKey: selectedDateKey, todayKey });
  const [refresh, setRefresh] = React.useState(0);
  const [tab, setTab] = React.useState<LeaderboardTab>('score');
  const accountId = usePlayerStore((s) => s.profile?.mode === 'supabase' ? s.profile.userId : null);
  const visual = (globalThis as { __VISUAL_TEST__?: boolean }).__VISUAL_TEST__ === true;
  const tracked = React.useRef(false);
  React.useEffect(() => {
    if (visual || tracked.current) return;
    tracked.current = true;
    void trackEvent({ name: 'leaderboard_view', props: { tab, utc_date: dateKey } });
  }, [dateKey, tab, visual]);

  return (
    <DailyFrame
      title="Leaderboard"
      onBack={onBack}
      onToday={isToday ? undefined : () => selectDate(null)}
      period="day"
      heading={`${formatUtcDateLabel(dateKey)}, ${dateKey.slice(0, 4)}`}
      onPrevious={prevDateKey ? () => selectDate(prevDateKey) : undefined}
      onNext={nextDateKey ? () => selectDate(nextDateKey) : undefined}
    >
      {onOpenArchive ? (
        <MakeButton
          variant="ghost"
          title="Open calendar"
          leftIcon={<CalendarDays size={16} color={theme.accent} />}
          contentStyle={{ minHeight: 44 }}
          titleStyle={{ fontSize: 14, color: theme.accent }}
          onPress={() => onOpenArchive(dateKey)}
        />
      ) : null}
      <View style={{ flexDirection: 'row', padding: 4, marginTop: 10, backgroundColor: theme.input.background, borderRadius: 16 }}>
        {TABS.map((item) => {
          const selected = item.key === tab;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityLabel={item.caption}
              accessibilityState={{ selected }}
              {...(Platform.OS === 'web' ? { 'aria-pressed': selected } : null)}
              onPress={() => setTab(item.key)}
              style={(state) => ({
                flex: 1,
                minHeight: 44,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 12,
                backgroundColor: selected ? theme.accent : state.pressed ? theme.card.hoverBackground : 'transparent',
              })}
            >
              <MakeText weight="semibold" style={{ color: selected ? theme.button.textOnPrimary : theme.text.secondary }}>
                {item.label}
              </MakeText>
            </Pressable>
          );
        })}
      </View>
      <MakeText tone="secondary" style={{ fontSize: 14, lineHeight: 20, marginVertical: 16, textAlign: 'center' }}>
        {tab === 'score' ? 'Lowest score wins. Mistakes and hints add time.' : 'Fastest solve wins. Penalties are excluded.'}
      </MakeText>
      <PendingScore key={dateKey} day={dateKey} onRefresh={() => setRefresh(value => value + 1)} />
      <Standings
        key={`${dateKey}/${tab}/${accountId ?? 'guest'}/${refresh}`}
        dateKey={dateKey}
        tab={tab}
        signedIn={!!accountId}
        visual={visual}
      />
    </DailyFrame>
  );
}
