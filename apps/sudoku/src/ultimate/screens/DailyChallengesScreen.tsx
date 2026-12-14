import React from 'react';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { Check, Share2 } from 'lucide-react-native';
import type { Difficulty } from '@cynnix-studios/sudoku-core';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { boardVersion, subscribeToBoards, unfinishedDailyKeys } from '../../services/boardSlots';
import { loadDailyByDateKey } from '../../services/daily';
import { addMonths, buildDailyCalendarMonth, monthFromUtcDateKey } from '../../services/dailyCalendarModel';
import { readDailyCompletionIndex, type DailyCompletionIndexV1 } from '../../services/dailyCompletion';
import { isRankableUtcDate } from '../../services/leaderboard';
import { readLocalInProgressSave, saveService, type InProgressSaveV1 } from '../../services/saves';
import { PendingScore } from './daily/PendingScore';
import { browserClipboardEnv, copyTextToClipboard } from './game/clipboard';
import { DAILY_SHARE_URL } from './game/dailyShareText';
import { DailyFrame, useDailySelection } from './daily/DailyFrame';
import { formatRunTime, latestDayInMonth, nextDailyCountdown, penaltyLabel, runDetails } from './daily/competitionModel';
import { derivePlayButton, MONTH_NAMES } from './daily/daySelectionModel';
import { computeDailyStreak } from './daily/streakModel';
import { freePlayPreview } from './menuModel';

type DailyProps = {
  username: string;
  initialDateKey?: string | null;
  onBack: () => void;
  onPlayDaily: (dateKey: string) => void | Promise<void>;
  onOpenRankings?: (dateKey: string) => void;
};

type Completion = DailyCompletionIndexV1['byDateKey'][string];

function FirstResult({ result }: { result: Completion }) {
  const details = runDetails(result.mistakesCount, result.hintsUsedCount);
  const raw = formatRunTime(result.rawTimeMs);
  const score = formatRunTime(result.scoreMs);
  const metrics = [
    { title: 'Raw time', value: raw },
    { title: 'Penalty', value: penaltyLabel(result.rawTimeMs, result.scoreMs) },
    { title: 'Score', value: score },
  ];
  return (
    <View style={{ gap: 12 }}>
      <MakeText tone="secondary" style={{ fontSize: 14 }}>
        {details ? 'First solve · ' + details : 'Completed'}
      </MakeText>
      {raw !== '—' || score !== '—' ? (
        <View style={{ flexDirection: 'row' }}>
          {metrics.map(({ title, value }) => (
            <View key={title} style={{ flex: 1, gap: 2 }}>
              <MakeText tone="secondary" style={{ fontSize: 13 }}>{title}</MakeText>
              <MakeText
                weight="semibold"
                accessibilityLabel={title + ' ' + value}
                style={{ fontSize: 19, fontVariant: ['tabular-nums'] }}
              >
                {value}
              </MakeText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function SelectedDay({ dateKey, todayKey, now, result, savesVersion, onPlayDaily, onOpenRankings }:
  Pick<DailyProps, 'onPlayDaily' | 'onOpenRankings'> & {
    dateKey: string;
    todayKey: string;
    now: number;
    result?: Completion;
    savesVersion: number;
  }) {
  const { theme } = useMakeTheme();
  const [saved, setSaved] = React.useState<InProgressSaveV1 | null>(null);
  const [difficulty, setDifficulty] = React.useState<Difficulty | null>(null);
  const [share, setShare] = React.useState<'copied' | 'manual' | null>(null);
  const url = DAILY_SHARE_URL + '/?daily=' + dateKey;
  const [launching, setLaunching] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    void readLocalInProgressSave('daily', dateKey).then((board) => {
      if (active) setSaved(board?.mode === 'daily' && board.dailyDateKey === dateKey ? board : null);
    }, () => { if (active) setSaved(null); });
    return () => { active = false; };
  }, [dateKey, savesVersion]);

  React.useEffect(() => {
    // Check just the selected puzzle. Reading every date in view used to download a month of games.
    if ((globalThis as { __VISUAL_TEST__?: boolean }).__VISUAL_TEST__) return;
    let active = true;
    void loadDailyByDateKey(dateKey).then((daily) => {
      if (active && daily.ok) setDifficulty(daily.payload.difficulty);
    }).catch(() => {
      // Local results and saved puzzles are still useful offline.
    });
    return () => { active = false; };
  }, [dateKey]);

  const level = saved?.difficulty ?? difficulty;
  const progress = saved && freePlayPreview(saved.serializedPuzzle, saved.givensMask);
  const play = derivePlayButton({ selectedDateKey: dateKey, todayKey, completed: !!result, inProgress: !!saved });
  const note = play.showCountdown
    ? (result ? 'Practice replay' : 'Ranked') + ' · Next puzzle in ' + nextDailyCountdown(now)
    : result
      ? 'Replays keep your first result and streak.'
      : isRankableUtcDate(dateKey, now)
        ? 'Eligible for rankings · No streak change'
        : 'Practice only · No rank or streak change';

  const showRankingsFirst = !!result && !saved && !!onOpenRankings;
  const playAction = (
    <MakeButton
      title={launching ? 'Opening…' : play.title}
      accessibilityLabel={play.accessibilityLabel}
      variant={showRankingsFirst ? 'ghost' : 'primary'}
      elevation="flat"
      disabled={launching}
      contentStyle={{ minHeight: showRankingsFirst ? 44 : 52 }}
      titleStyle={{ fontSize: showRankingsFirst ? 15 : 17 }}
      onPress={async () => {
        if (launching) return;
        setLaunching(true);
        try { await onPlayDaily(dateKey); }
        finally { setLaunching(false); }
      }}
    />
  );
  const rankingsAction = onOpenRankings ? (
    <MakeButton
      title="View rankings"
      variant={showRankingsFirst ? 'primary' : 'ghost'}
      elevation="flat"
      contentStyle={{ minHeight: showRankingsFirst ? 52 : 44 }}
      titleStyle={showRankingsFirst ? { fontSize: 17 } : { fontSize: 15, color: theme.accent }}
      onPress={() => onOpenRankings(dateKey)}
    />
  ) : null;

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
        <MakeText weight="bold" style={{ fontSize: 21, letterSpacing: -0.5 }}>
          {play.isToday ? 'Today, ' + play.dateLabel : play.dateLabel}
        </MakeText>
        {level ? (
          <MakeText tone="secondary" weight="medium" style={{ fontSize: 15 }}>
            {level.charAt(0).toUpperCase() + level.slice(1)}
          </MakeText>
        ) : null}
      </View>
      {result ? <><FirstResult result={result} /><PendingScore day={dateKey} /></> : null}
      {saved ? (
        <View style={{ gap: 8 }}>
          <MakeText tone="secondary" style={{ fontSize: 14 }}>
            {result ? 'Replay in progress' : 'In progress'}
            {progress ? ` · ${progress.filled} of ${progress.blankCount} filled` : ''}
          </MakeText>
          {progress ? (
            <View style={{ height: 4, borderRadius: 2, backgroundColor: theme.card.border }}>
              <View style={{ height: 4, borderRadius: 2, width: `${progress.percent}%`, backgroundColor: theme.accent }} />
            </View>
          ) : null}
        </View>
      ) : null}
      <MakeText tone="secondary" style={{ fontSize: 14, lineHeight: 20 }}>{note}</MakeText>
      <View style={{ gap: 4, marginTop: 6 }}>
        {showRankingsFirst ? rankingsAction : playAction}
        {showRankingsFirst ? playAction : rankingsAction}
        <MakeButton title={share === 'copied' ? 'Link copied' : 'Share puzzle'} variant="ghost"
          titleStyle={{ fontSize: 14, color: theme.text.secondary }} contentStyle={{ minHeight: 44 }}
          leftIcon={<Share2 size={16} color={theme.text.secondary} />}
          onPress={async () => {
            const copied = Platform.OS === 'web' && await copyTextToClipboard(url, browserClipboardEnv());
            setShare(copied ? 'copied' : 'manual');
          }} />
        {share === 'manual' ? <MakeText selectable style={{ textAlign: 'center' }}>{url}</MakeText> : null}
      </View>
    </View>
  );
}

export function UltimateDailyChallengesScreen({ onBack, onPlayDaily, onOpenRankings, initialDateKey }: DailyProps) {
  const { width, height } = useWindowDimensions();
  const { theme } = useMakeTheme();
  const { now, selectedDateKey, todayKey, availableDateKeys, selectDate } = useDailySelection(initialDateKey);
  const savesVersion = React.useSyncExternalStore(subscribeToBoards, boardVersion, boardVersion);
  const [history, setHistory] = React.useState<DailyCompletionIndexV1['byDateKey']>({});
  const [unfinished, setUnfinished] = React.useState<readonly string[]>([]);
  React.useEffect(() => {
    let active = true;
    void readDailyCompletionIndex().then((index) => {
      if (active) setHistory(index.byDateKey);
    }).catch(() => {
      // Keep any last known results if refreshing the device’s save slots fails.
    });
    void unfinishedDailyKeys(saveService.local).then((keys) => {
      if (active) setUnfinished(keys);
    }).catch(() => {
      // The selected puzzle still checks its own save independently.
    });
    return () => { active = false; };
  }, [savesVersion]);

  const month = monthFromUtcDateKey(selectedDateKey);
  const calendar = buildDailyCalendarMonth({
    month,
    todayKey,
    availableDateKeys,
    completedDateKeys: new Set(Object.keys(history)),
    difficultyByDateKey: {},
  });
  const cells = calendar.cells.slice();
  while (cells.length && cells.slice(-7).every((cell) => cell.kind === 'empty')) cells.splice(-7);
  const playable = cells.filter((cell) => cell.kind === 'day' && cell.selectable);
  const completed = playable.filter((cell) => cell.kind === 'day' && cell.completion === 'completed').length;
  const streak = computeDailyStreak({ todayKey, byDateKey: history });
  const compact = height < 740;
  const cellSize = width < 350 ? 35 : compact ? 38 : 42;

  function changeMonth(delta: number) {
    const date = latestDayInMonth(addMonths(month, delta), availableDateKeys);
    if (date) selectDate(date);
  }

  return (
    <DailyFrame
      title="Daily Challenge"
      onBack={onBack}
      onToday={selectedDateKey === todayKey ? undefined : () => selectDate(null)}
      period="month"
      heading={MONTH_NAMES[month.month - 1] + ' ' + month.year}
      onPrevious={calendar.canGoPrev ? () => changeMonth(-1) : undefined}
      onNext={calendar.canGoNext ? () => changeMonth(1) : undefined}
    >
      <MakeText tone="secondary" style={{ textAlign: 'center', fontSize: 14, marginBottom: compact ? 14 : 22 }}>
        {completed} of {playable.length} solved{streak ? ` · ${streak}-day streak` : ''}
      </MakeText>
      <View style={{ flexDirection: 'row', marginBottom: 6 }}>
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((label) => (
          <MakeText key={label} tone="secondary" weight="medium" style={{ flex: 1, fontSize: 13, textAlign: 'center' }}>
            {label}
          </MakeText>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {cells.map((cell, index) => {
          if (cell.kind === 'empty') return <View key={index} style={{ width: '14.28%' }} />;
          const selected = selectedDateKey === cell.dateKey;
          const today = cell.dateKey === todayKey;
          const solved = cell.completion === 'completed';
          const paused = unfinished.includes(cell.dateKey);
          const markColor = selected ? theme.button.textOnPrimary : theme.accent;
          const label = `Day ${cell.day}${today ? ', today' : ''}${solved ? ', completed' : ''}${cell.selectable ? '' : ', locked'}`;
          return (
            <Pressable
              key={cell.dateKey}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected, disabled: !cell.selectable }}
              accessibilityHint={paused ? 'In progress' : undefined}
              {...(Platform.OS === 'web' ? { 'aria-pressed': selected } : null)}
              disabled={!cell.selectable}
              onPress={() => selectDate(cell.dateKey)}
              style={{ width: '14.28%', minHeight: compact ? 44 : 50, alignItems: 'center', justifyContent: 'center' }}
            >
              {(state) => (
                <View style={{
                  minHeight: cellSize,
                  minWidth: cellSize,
                  borderRadius: cellSize / 2,
                  justifyContent: 'center',
                  alignItems: 'center',
                  borderWidth: 1,
                  borderColor: today || selected ? theme.accent : 'transparent',
                  backgroundColor: selected
                    ? theme.accent
                    : cell.selectable && (state.pressed || ('hovered' in state && state.hovered))
                      ? theme.card.hoverBackground
                      : 'transparent',
                }}>
                  <MakeText
                    weight={selected || today ? 'bold' : 'medium'}
                    style={{
                      fontSize: 16,
                      color: selected ? theme.button.textOnPrimary : cell.selectable ? theme.text.primary : theme.text.muted,
                      opacity: cell.selectable ? 1 : 0.55,
                    }}
                  >
                    {cell.day}
                  </MakeText>
                  {solved ? (
                    <Check size={10} strokeWidth={3} color={markColor} style={{ position: 'absolute', bottom: 0 }} />
                  ) : paused ? (
                    <View style={{ position: 'absolute', bottom: 3, height: 4, width: 4, borderRadius: 2, backgroundColor: markColor }} />
                  ) : null}
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 16, paddingVertical: compact ? 8 : 14 }}>
        <View style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
          <Check color={theme.accent} size={14} />
          <MakeText tone="secondary" style={{ fontSize: 13 }}>Solved</MakeText>
        </View>
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: theme.accent }} />
          <MakeText tone="secondary" style={{ fontSize: 13 }}>In progress</MakeText>
        </View>
      </View>
      <View style={{ marginBottom: compact ? 12 : 20, height: 1, backgroundColor: theme.card.border }} />
      <SelectedDay
        key={selectedDateKey}
        dateKey={selectedDateKey}
        todayKey={todayKey}
        now={now}
        savesVersion={savesVersion}
        result={history[selectedDateKey]}
        onPlayDaily={onPlayDaily}
        onOpenRankings={onOpenRankings}
      />
    </DailyFrame>
  );
}
