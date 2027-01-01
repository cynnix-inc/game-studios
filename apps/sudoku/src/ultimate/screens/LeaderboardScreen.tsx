import React from 'react';
import { View } from 'react-native';
import { CalendarDays } from 'lucide-react-native';
import { computeScoreMs } from '@cynnix-studios/sudoku-core';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeNotice } from '../../components/make/MakeIndicators';
import { MakeSegmentedControl } from '../../components/make/MakeSegmentedControl';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { buildDailyDateNav } from '../../services/dailyCalendarModel';
import { getDailyAroundYou, getDailyTop100, type DailyLeaderboardRow, type LeaderboardTab } from '../../services/leaderboard';
import { trackEvent } from '../../services/telemetry';
import { usePlayerStore } from '../../state/usePlayerStore';
import { size, space, type as typeScale } from '../../theme/tokens';
import { PeriodControl } from '../components/daily/PeriodControl';
import { RankLabels, RankRow } from '../components/daily/RankRow';
import { PendingScore } from './daily/PendingScore';
import { DailyFrame, useDailySelection } from './daily/DailyFrame';
import { visibleStandings } from './daily/competitionModel';
import { longDateWithYear, shortDateWithYear, weekdayName } from './daily/dateLabels';

const PAGE_SIZE = 25;

const TABS = [
  { value: 'score', label: 'Score', accessibilityLabel: 'Score ranking' },
  { value: 'raw_time', label: 'Raw time', accessibilityLabel: 'Raw time ranking' },
] as const satisfies ReadonlyArray<{ value: LeaderboardTab; label: string; accessibilityLabel: string }>;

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
    if (board.status === 'error') {
      return (
        <MakeNotice
          tone="error"
          title="Couldn’t load rankings. Check your connection."
          action={
            <MakeButton
              title="Try again"
              variant="secondary"
              onPress={() => {
                setBoard({ status: 'loading' });
                setViewer(null);
                setAttempt((value) => value + 1);
              }}
            />
          }
        />
      );
    }
    const message = {
      loading: 'Loading rankings…',
      unavailable: 'Rankings are unavailable.',
      ready: 'No scores recorded for this day.',
    }[board.status];
    return (
      <View style={{ paddingVertical: space[10], alignItems: 'center' }}>
        <MakeText accessibilityLiveRegion="polite" style={[typeScale.body, { color: theme.text.secondary, textAlign: 'center' }]}>
          {message}
        </MakeText>
      </View>
    );
  }

  const { visible, pinned } = visibleStandings(board.rows, count, viewer);
  return (
    <View>
      <RankLabels />
      {pinned ? <RankRow row={pinned} isMe tab={tab} /> : null}
      {visible.map((row) => (
        <RankRow key={row.player_id} row={row} isMe={viewer?.id === row.player_id} tab={tab} />
      ))}
      {count < board.rows.length ? (
        <View style={{ paddingTop: space[2] }}>
          <MakeButton title="Show more" variant="text" onPress={() => setCount((value) => value + PAGE_SIZE)} />
        </View>
      ) : null}
    </View>
  );
}

export function UltimateLeaderboardScreen({ onBack, backLabel = 'Back to Home', initialDateKey, onOpenArchive }: {
  onBack: () => void;
  /** Spoken label for the header's back arrow, naming where it goes ("Back to Home", "Back to Daily Challenge"). */
  backLabel?: string;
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
      title="Rankings"
      onBack={onBack}
      backLabel={backLabel}
      trailing={onOpenArchive ? (
        <MakeButton
          variant="text"
          compact
          title="Calendar"
          accessibilityLabel="Open calendar"
          leftIcon={<CalendarDays size={size.icon} color={theme.accent} />}
          style={{ marginRight: -space[2] }}
          onPress={() => onOpenArchive(dateKey)}
        />
      ) : undefined}
    >
      <PeriodControl
        title={shortDateWithYear(dateKey)}
        titleSpoken={longDateWithYear(dateKey)}
        subtitle={isToday ? `Today · ${weekdayName(dateKey)}` : weekdayName(dateKey)}
        action={isToday ? undefined : {
          label: 'Back to today',
          accessibilityLabel: 'Jump back to today',
          onPress: () => selectDate(null),
        }}
        previousLabel="Previous day"
        nextLabel="Next day"
        onPrevious={prevDateKey ? () => selectDate(prevDateKey) : undefined}
        onNext={nextDateKey ? () => selectDate(nextDateKey) : undefined}
      />
      <View style={{ gap: space[3] }}>
        <MakeSegmentedControl
          accessibilityLabel="Ranking"
          options={TABS}
          value={tab}
          onChange={setTab}
        />
        <MakeText style={[typeScale.callout, { color: theme.text.secondary, textAlign: 'center' }]}>
          {tab === 'score' ? 'Lowest score wins. Mistakes and hints add time.' : 'Fastest solve wins. Penalties are excluded.'}
        </MakeText>
      </View>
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
