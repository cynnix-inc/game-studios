import React from 'react';

import { boardVersion, subscribeToBoards, unfinishedDailyKeys } from '../../services/boardSlots';
import { addMonths, buildDailyCalendarMonth, monthFromUtcDateKey } from '../../services/dailyCalendarModel';
import { readDailyCompletionIndex, type DailyCompletionIndexV1 } from '../../services/dailyCompletion';
import { saveService } from '../../services/saves';
import { DailyCalendar } from '../components/daily/DailyCalendar';
import { PeriodControl } from '../components/daily/PeriodControl';
import { DailyFrame, useDailySelection } from './daily/DailyFrame';
import { SelectedDay } from './daily/SelectedDay';
import { latestDayInMonth } from './daily/competitionModel';
import { MONTH_NAMES } from './daily/daySelectionModel';
import { computeDailyStreak } from './daily/streakModel';
import { useDailyDifficulties } from './daily/useDailyDifficulties';

type DailyProps = {
  username: string;
  initialDateKey?: string | null;
  onBack: () => void;
  /** Spoken label for the header's back arrow, naming where it goes ("Back to Home", "Back to Rankings"). */
  backLabel?: string;
  onPlayDaily: (dateKey: string) => void | Promise<void>;
  onOpenRankings?: (dateKey: string) => void;
  /** Guests only: opens Sign in and comes back to this same date afterwards (D5). Undefined when signed in. */
  onSignIn?: (dateKey: string) => void;
};

export function UltimateDailyChallengesScreen({
  onBack,
  backLabel = 'Back to Home',
  onPlayDaily,
  onOpenRankings,
  onSignIn,
  initialDateKey,
}: DailyProps) {
  const { now, selectedDateKey, todayKey, availableDateKeys, selectDate } = useDailySelection(initialDateKey);
  const difficultyByDateKey = useDailyDifficulties(todayKey, selectedDateKey);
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
    // Levels are shown once, for the chosen day, below the calendar (D4).
    difficultyByDateKey: {},
  });
  const cells = calendar.cells.slice();
  while (cells.length && cells.slice(-7).every((cell) => cell.kind === 'empty')) cells.splice(-7);
  const playable = cells.filter((cell) => cell.kind === 'day' && cell.selectable);
  const completed = playable.filter((cell) => cell.kind === 'day' && cell.completion === 'completed').length;
  const streak = computeDailyStreak({ todayKey, byDateKey: history });

  function changeMonth(delta: number) {
    const date = latestDayInMonth(addMonths(month, delta), availableDateKeys);
    if (date) selectDate(date);
  }

  return (
    <DailyFrame title="Daily Challenge" onBack={onBack} backLabel={backLabel}>
      <PeriodControl
        title={MONTH_NAMES[month.month - 1] + ' ' + month.year}
        subtitle={`${completed} of ${playable.length} solved${streak ? ` · ${streak}-day streak` : ''}`}
        action={selectedDateKey === todayKey ? undefined : {
          label: 'Back to today',
          accessibilityLabel: 'Jump back to today',
          onPress: () => selectDate(null),
        }}
        previousLabel="Previous month"
        nextLabel="Next month"
        onPrevious={calendar.canGoPrev ? () => changeMonth(-1) : undefined}
        onNext={calendar.canGoNext ? () => changeMonth(1) : undefined}
      />
      <DailyCalendar
        cells={cells}
        selectedDateKey={selectedDateKey}
        todayKey={todayKey}
        unfinished={unfinished}
        onSelect={selectDate}
      />
      <SelectedDay
        key={selectedDateKey}
        dateKey={selectedDateKey}
        todayKey={todayKey}
        now={now}
        savesVersion={savesVersion}
        difficulty={difficultyByDateKey[selectedDateKey]}
        result={history[selectedDateKey]}
        onPlayDaily={onPlayDaily}
        onOpenRankings={onOpenRankings}
        onSignIn={onSignIn}
      />
    </DailyFrame>
  );
}
