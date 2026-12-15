import React from 'react';
import { Platform, View } from 'react-native';
import { Play, Share2, Trophy } from 'lucide-react-native';
import { DIFFICULTIES, type Difficulty } from '@cynnix-studios/sudoku-core';

import { MakeButton } from '../../../components/make/MakeButton';
import { MakeDifficultyMeter, MakeProgressBar, levelSpoken } from '../../../components/make/MakeIndicators';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { isSupabaseConfigured } from '../../../services/backendConfig';
import type { DailyCompletionIndexV1 } from '../../../services/dailyCompletion';
import { isRankableUtcDate } from '../../../services/leaderboard';
import { readLocalInProgressSave, type InProgressSaveV1 } from '../../../services/saves';
import { usePlayerStore } from '../../../state/usePlayerStore';
import { size, space, type as typeScale } from '../../../theme/tokens';
import { browserClipboardEnv, copyTextToClipboard } from '../game/clipboard';
import { DAILY_SHARE_URL } from '../game/dailyShareText';
import { freePlayPreview } from '../menuModel';
import { PendingScore } from './PendingScore';
import { formatRunTime, nextDailyCountdown, penaltyLabel, runDetails } from './competitionModel';
import { shortDateLabel } from './dateLabels';
import { derivePlayButton } from './daySelectionModel';

type Completion = DailyCompletionIndexV1['byDateKey'][string];

function levelName(level: Difficulty) {
  return level.charAt(0).toUpperCase() + level.slice(1);
}

/** The first solve of a day: raw time, penalty and score, each with its own heading. */
function FirstResult({ result }: { result: Completion }) {
  const { theme } = useMakeTheme();
  const details = runDetails(result.mistakesCount, result.hintsUsedCount);
  const raw = formatRunTime(result.rawTimeMs);
  const score = formatRunTime(result.scoreMs);
  const metrics = [
    { title: 'Raw time', value: raw },
    { title: 'Penalty', value: penaltyLabel(result.rawTimeMs, result.scoreMs) },
    { title: 'Score', value: score },
  ];
  return (
    <View style={{ gap: space[3] }}>
      <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
        {details ? 'First solve · ' + details : 'Completed'}
      </MakeText>
      {raw !== '—' || score !== '—' ? (
        <View style={{ flexDirection: 'row' }}>
          {metrics.map(({ title, value }) => (
            <View key={title} style={{ flex: 1, gap: 2 }}>
              <MakeText style={[typeScale.footnote, { color: theme.text.secondary }]}>{title}</MakeText>
              <MakeText
                accessibilityLabel={title + ' ' + value}
                style={[typeScale.headline, { color: theme.text.primary, fontVariant: ['tabular-nums'] }]}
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

/** What the main button says: today's puzzle by name, any other day by its date. */
function playTitle(isToday: boolean, dateLabel: string, saved: boolean, solved: boolean) {
  const what = isToday ? 'today’s puzzle' : dateLabel;
  if (saved) return `Resume ${what}`;
  return solved ? `Play ${what} again` : `Play ${what}`;
}

/**
 * Everything about the chosen day, under the calendar: its name, level and countdown, how it counts
 * toward Rankings, then Play with Rankings and Share beside each other beneath it (rule X2).
 */
export function SelectedDay({
  dateKey,
  todayKey,
  now,
  result,
  savesVersion,
  difficulty,
  onPlayDaily,
  onOpenRankings,
  onSignIn,
}: {
  dateKey: string;
  todayKey: string;
  now: number;
  result?: Completion;
  savesVersion: number;
  difficulty?: Difficulty;
  onPlayDaily: (dateKey: string) => void | Promise<void>;
  onOpenRankings?: (dateKey: string) => void;
  onSignIn?: (dateKey: string) => void;
}) {
  const { theme } = useMakeTheme();
  const [saved, setSaved] = React.useState<InProgressSaveV1 | null>(null);
  const [share, setShare] = React.useState<'copied' | 'manual' | null>(null);
  const [launching, setLaunching] = React.useState(false);
  const signedIn = usePlayerStore(s => s.profile?.mode === 'supabase');
  const url = DAILY_SHARE_URL + '/?daily=' + dateKey;

  React.useEffect(() => {
    let active = true;
    void readLocalInProgressSave('daily', dateKey).then((board) => {
      if (active) setSaved(board?.mode === 'daily' && board.dailyDateKey === dateKey ? board : null);
    }, () => { if (active) setSaved(null); });
    return () => { active = false; };
  }, [dateKey, savesVersion]);

  const level = saved?.difficulty ?? difficulty;
  const progress = saved && freePlayPreview(saved.serializedPuzzle, saved.givensMask);
  const play = derivePlayButton({ selectedDateKey: dateKey, todayKey, completed: !!result, inProgress: !!saved });
  const rankable = isRankableUtcDate(dateKey, now);
  const configured = isSupabaseConfigured();

  // One plain line on how this day counts. A guest is offered sign-in here, before the first move (D5).
  let standing: string;
  let askToSignIn = false;
  if (result) standing = 'Replays keep your first result and streak.';
  else if (!rankable) standing = 'Practice only · No rank or streak change';
  else if (signedIn) standing = play.isToday ? 'This puzzle counts for Rankings.' : 'Counts for Rankings · No streak change';
  else if (configured) {
    standing = 'Sign in before playing to rank.';
    askToSignIn = true;
  } else standing = 'Local play only';

  const title = playTitle(play.isToday, play.dateLabel, !!saved, !!result);
  const actionText = { ...typeScale.callout, fontWeight: '600' as const };

  return (
    <View style={{ gap: space[3], borderTopWidth: 1, borderTopColor: theme.card.border, paddingTop: space[5] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: space[2] }}>
        <MakeText accessibilityRole="header" style={[typeScale.title3, { color: theme.text.primary }]}>
          {play.isToday ? 'Today, ' + shortDateLabel(dateKey) : shortDateLabel(dateKey)}
        </MakeText>
        {level ? (
          <View
            testID="daily-selected-level"
            accessible
            accessibilityLabel={levelSpoken(DIFFICULTIES.indexOf(level) + 1)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}
          >
            <MakeDifficultyMeter level={DIFFICULTIES.indexOf(level) + 1} />
            <MakeText style={[typeScale.callout, { color: theme.text.primary }]}>{levelName(level)}</MakeText>
          </View>
        ) : null}
      </View>
      {play.showCountdown ? (
        <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
          Next puzzle in {nextDailyCountdown(now)} · Midnight UTC
        </MakeText>
      ) : null}
      {result ? <FirstResult result={result} /> : null}
      {result ? <PendingScore day={dateKey} /> : null}
      {saved ? (
        <View style={{ gap: space[2] }}>
          <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
            {result ? 'Replay in progress' : 'In progress'}
            {progress ? ` · ${progress.filled} of ${progress.blankCount} filled` : ''}
          </MakeText>
          {progress ? <MakeProgressBar value={progress.filled} max={progress.blankCount} /> : null}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] }}>
        <MakeText style={[typeScale.callout, { color: theme.text.primary, flex: 1, minWidth: 0 }]}>{standing}</MakeText>
        {askToSignIn && onSignIn ? (
          <MakeButton
            title="Sign in"
            variant="text"
            compact
            accessibilityLabel="Sign in to rank"
            onPress={() => onSignIn(dateKey)}
          />
        ) : null}
      </View>
      <MakeButton
        title={launching ? 'Opening…' : title}
        accessibilityLabel={title}
        size="lg"
        disabled={launching}
        leftIcon={<Play size={size.icon} color={theme.button.textOnPrimary} />}
        onPress={async () => {
          if (launching) return;
          setLaunching(true);
          try { await onPlayDaily(dateKey); }
          finally { setLaunching(false); }
        }}
      />
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        {onOpenRankings ? (
          <MakeButton
            title="View rankings"
            variant="text"
            leftIcon={<Trophy size={size.icon} color={theme.accent} />}
            onPress={() => onOpenRankings(dateKey)}
            style={{ flex: 1 }}
            contentStyle={{ paddingHorizontal: space[1] }}
            titleStyle={actionText}
          />
        ) : null}
        <MakeButton
          title={share === 'copied' ? 'Link copied' : 'Share puzzle'}
          variant="text"
          leftIcon={<Share2 size={size.icon} color={theme.accent} />}
          onPress={async () => {
            const copied = Platform.OS === 'web' && await copyTextToClipboard(url, browserClipboardEnv());
            setShare(copied ? 'copied' : 'manual');
          }}
          style={{ flex: 1 }}
          contentStyle={{ paddingHorizontal: space[1] }}
          titleStyle={actionText}
        />
      </View>
      {share === 'manual' ? (
        <MakeText selectable style={[typeScale.callout, { color: theme.text.primary, textAlign: 'center' }]}>{url}</MakeText>
      ) : null}
    </View>
  );
}
