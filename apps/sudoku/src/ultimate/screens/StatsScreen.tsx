import React from 'react';
import { Image, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { Award, GraduationCap, Medal, Mountain } from 'lucide-react-native';
import type { PlayerProfile } from '@cynnix-studios/game-foundation';

import { MakeButton } from '../../components/make/MakeButton';
import { LIST_GROUP_GAP, MakeListGroup, MakeListRow } from '../../components/make/MakeList';
import { MakeNotice } from '../../components/make/MakeIndicators';
import { MakeScreen, screenGutter } from '../../components/make/MakeScreen';
import { MakeScreenHeader } from '../../components/make/MakeScreenHeader';
import { MakeSegmentedControl } from '../../components/make/MakeSegmentedControl';
import { MakeSwitch } from '../../components/make/MakeSwitch';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { refreshAchievements } from '../../services/achievements';
import { activeAccountId } from '../../services/accountScope';
import { ACHIEVEMENT_DEFS, formatUnlockDate } from '../../services/achievementsModel';
import { recentInsight } from '../../services/insights';
import { CHAPTERS, chapterPassed } from '../../services/journey';
import { progressVersion, subscribeProgress } from '../../services/progression';
import { sceneCollection } from '../../services/progressionModel';
import { boardVersion, subscribeToBoards, unfinishedDailyKeys } from '../../services/boardSlots';
import { personalBestVersion, readPersonalBests, subscribeToPersonalBests, type PersonalBest } from '../../services/personalBests';
import { readFreePlayGames, saveService } from '../../services/saves';
import { loadLocalStats, observeStats, statsVersion } from '../../services/stats';
import { summarizeStats, winRatePct, type StatsDifficultyRow } from '../../services/statsSummary';
import { AwardsScreen } from './progress/AwardsScreen';
import { sceneArt } from '../components/sceneArt';
import { JourneyScreen } from './progress/JourneyScreen';
import { useWeeklyProgress, WeeklyScreen } from './progress/WeeklyScreen';
import { radius, space, type as typeScale } from '../../theme/tokens';
import { formatElapsedSecondsMMSS } from './game/formatTime';
import { variantShortLabel } from './menuModel';

const modes = { all: 'All', free: 'Free Play', daily: 'Daily' } as const;
type Mode = keyof typeof modes;

async function readProgress(profile: PlayerProfile | null) {
  const [stats, records, achievements, free, daily] = await Promise.all([
    loadLocalStats(),
    readPersonalBests(profile),
    refreshAchievements(),
    readFreePlayGames().catch(() => []),
    unfinishedDailyKeys(saveService.local).catch(() => []),
  ]);
  return { profile, stats, records, badges: achievements.state, collection: achievements.progress, saved: achievements.saved, free, daily };
}

function duration(ms: number) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return Math.floor(ms / 1000) + 's';
  if (minutes < 60) return minutes + 'm';
  return Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm';
}

function average({ completedTimeMs, timedCompletedCount }: Pick<StatsDifficultyRow, 'completedTimeMs' | 'timedCompletedCount'>) {
  return timedCompletedCount ? formatElapsedSecondsMMSS(completedTimeMs / timedCompletedCount / 1000) : '—';
}

function difficultyLabel(difficulty: string) {
  return difficulty === 'unknown' ? 'Other' : difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
}

function ModeFilter({ mode, onChange }: { mode: Mode; onChange: (value: Mode) => void }) {
  return (
    <MakeSegmentedControl
      accessibilityLabel="Puzzle type"
      value={mode}
      onChange={onChange}
      options={(Object.keys(modes) as Mode[]).map((key) => ({ value: key, label: modes[key] }))}
    />
  );
}

function Detail({ label, value, subtitle }: { label: string; value: string; subtitle?: string }) {
  const { theme } = useMakeTheme();
  return (
    <View
      accessible
      accessibilityLabel={[label, subtitle, value].filter(Boolean).join(', ')}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[2] }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <MakeText style={[typeScale.body, { color: theme.text.primary }]}>{label}</MakeText>
        {subtitle ? <MakeText style={[typeScale.footnote, { color: theme.text.secondary }]}>{subtitle}</MakeText> : null}
      </View>
      <MakeText style={[typeScale.headline, { color: theme.text.primary, fontVariant: ['tabular-nums'] }]}>{value}</MakeText>
    </View>
  );
}

/** A row that opens in place: its chevron points down (up when open), per the list-row rule. */
function Disclosure({ title, summary, children }: { title: string; summary?: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <MakeListGroup flat>
        <MakeListRow
          title={title}
          value={summary}
          chevron={open ? 'up' : 'down'}
          accessibilityLabel={title}
          accessibilityHint={summary}
          accessibilityState={{ expanded: open }}
          {...(Platform.OS === 'web' ? { 'aria-expanded': open } : null)}
          onPress={() => setOpen(!open)}
        />
      </MakeListGroup>
      {open ? <View style={{ paddingVertical: space[2] }}>{children}</View> : null}
    </>
  );
}

function PersonalBests({ records, account }: { records: PersonalBest[]; account: boolean }) {
  const { theme } = useMakeTheme();
  const [showAll, setShowAll] = React.useState(false);
  return (
    <View style={{ paddingTop: LIST_GROUP_GAP, paddingBottom: space[2], gap: space[2] }}>
      <MakeText accessibilityRole="header" style={[typeScale.title3, { color: theme.text.primary }]}>Personal bests</MakeText>
      <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
        {account ? records.length ? 'Your fastest timed solves, excluding Zen and replays.' : 'Finish a new timed puzzle to set a record.'
          : records.length
          ? 'Fastest times on this device, excluding Zen and replays.'
          : 'Finish a new timed puzzle to set a record on this device.'}
      </MakeText>
      {(showAll ? records : records.slice(0, 2)).map((record) => (
        <Detail
          key={[record.mode, record.variantId, record.difficulty].join(':')}
          label={(record.mode === 'daily' ? 'Daily' : variantShortLabel(record.variantId)) + ' · ' + difficultyLabel(record.difficulty)}
          subtitle={formatUnlockDate(record.completedAtMs)}
          value={formatElapsedSecondsMMSS(record.rawTimeMs / 1000)}
        />
      ))}
      {records.length > 2 ? (
        <MakeButton
          variant="text"
          title={showAll ? 'Show fewer' : 'Show all ' + records.length + ' records'}
          accessibilityState={{ expanded: showAll }}
          {...(Platform.OS === 'web' ? { 'aria-expanded': showAll } : null)}
          onPress={() => setShowAll(!showAll)}
        />
      ) : null}
    </View>
  );
}

export function UltimateStatsScreen({
  profile, onBack, onPractice,
}: {
  profile: PlayerProfile | null;
  onBack: () => void;
  onPractice?: () => void;
}) {
  const { theme } = useMakeTheme();
  const { width, height } = useWindowDimensions();
  const version = React.useSyncExternalStore(subscribeToBoards, boardVersion, boardVersion);
  const collectionVersion = React.useSyncExternalStore(subscribeProgress, progressVersion, progressVersion);
  const bestVersion = React.useSyncExternalStore(subscribeToPersonalBests, personalBestVersion, personalBestVersion);
  const statsRevision = React.useSyncExternalStore(observeStats, statsVersion, statsVersion);
  const [mode, setMode] = React.useState<Mode>('all');
  const [includeZen, setIncludeZen] = React.useState(false);
  const [page, setPage] = React.useState<'home' | 'weekly' | 'journey' | 'awards'>('home');
  const [retry, setRetry] = React.useState(0);
  const [progress, setProgress] = React.useState<Awaited<ReturnType<typeof readProgress>> | null>(null);
  const owner = profile?.mode === 'supabase' ? profile.userId : null;

  React.useEffect(() => {
    if (activeAccountId() !== owner) return;
    let alive = true;
    void readProgress(profile).then((data) => {
      if (alive) setProgress(data);
    });
    return () => { alive = false; };
  }, [profile, version, bestVersion, collectionVersion, retry, owner, statsRevision]);

  const data = progress?.profile === profile && activeAccountId() === owner ? progress : null;
  const stats = data && summarizeStats(data.stats, { includeZen, mode: mode === 'all' ? undefined : mode });
  const records = data?.records.filter((record) => mode === 'all' || record.mode === mode) ?? [];
  const savedFree = mode === 'daily' ? 0 : data?.free.filter((game) => includeZen || !game.zenModeAtStart).length ?? 0;
  const savedDaily = mode === 'free' ? 0 : data?.daily.length ?? 0;
  const earned = ACHIEVEMENT_DEFS.filter((def) => data?.badges.unlocked[def.id]).length;
  const weekly = useWeeklyProgress(data?.collection);
  const chapters = data ? CHAPTERS.filter(item => chapterPassed(item.skills, data.collection.passes)).length : 0;
  const insight = data && recentInsight(data.collection, mode, includeZen);
  const available = data ? sceneCollection(data.collection, Date.now()).available : 0;
  const toggleZen = () => setIncludeZen((current) => !current);
  const goBack = () => setPage('home');
  if (data && page === 'journey') return <JourneyScreen data={data.collection} onBack={goBack} />;
  if (data && page === 'weekly') return <WeeklyScreen data={data.collection} onBack={goBack} />;
  if (data && page === 'awards') return <AwardsScreen data={data.collection} onBack={goBack} />;

  return (
    <MakeScreen scroll={false} style={{ padding: 0 }}>
      <ScrollView contentContainerStyle={{
        paddingHorizontal: screenGutter(width), paddingTop: height < 740 ? space[1] : space[3], paddingBottom: space[10], alignItems: 'center',
      }}>
        <View style={{ width: '100%', maxWidth: 520 }}>
          <MakeScreenHeader title="Progress" centered onBack={onBack} backLabel="Back to Home" />
          <Image source={sceneArt['first-light']} resizeMode="cover" accessible={false}
            style={{ width: '100%', height: Math.max(80, Math.min(170, height * 0.17)), marginTop: space[2], marginBottom: space[3], borderRadius: radius.lg }} />
          <ModeFilter mode={mode} onChange={setMode} />
          {data && stats ? (
            <>
              <View style={{ paddingTop: space[5], paddingBottom: space[3], gap: space[2] }}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: space[3] }}>
                  <MakeText style={[typeScale.numeralXl, { color: theme.accent, fontVariant: ['tabular-nums'] }]}>
                    {stats.completedCount.toLocaleString()}
                  </MakeText>
                  <MakeText style={[typeScale.title3, { color: theme.text.primary }]}>
                    {stats.completedCount === 1 ? 'puzzle solved' : 'puzzles solved'}
                  </MakeText>
                </View>
                {stats.timedCompletedCount || savedFree + savedDaily ? (
                  <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
                    {stats.timedCompletedCount
                      ? 'Average solve ' + average(stats) + '   ·   Play time ' + duration(stats.playTimeMs)
                      : 'You have a saved puzzle to finish.'}
                  </MakeText>
                ) : null}
                {insight ? <View style={{ gap: space[1], paddingVertical: space[2] }}>
                  <MakeText style={[typeScale.callout, { color: theme.text.primary, fontWeight: '600' }]}>{insight.group}</MakeText>
                  <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{insight.text}</MakeText>
                </View> : null}
                {mode !== 'daily' ? (
                  <Pressable
                    accessibilityRole="switch"
                    accessibilityLabel="Include Zen runs"
                    accessibilityState={{ checked: includeZen }}
                    {...(Platform.OS === 'web' ? {
                      'aria-checked': includeZen,
                      onKeyDown: (event: React.KeyboardEvent) => {
                        if (event.key !== ' ') return;
                        event.preventDefault();
                        if (!event.repeat) toggleZen();
                      },
                    } : null)}
                    onPress={toggleZen}
                    style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] }}
                  >
                    <MakeText style={[typeScale.callout, { flex: 1, color: theme.text.secondary }]}>Include Zen games in totals</MakeText>
                    <MakeSwitch decorative value={includeZen} />
                  </Pressable>
                ) : null}
              </View>
              {!data.saved ? <View style={{ paddingBottom: space[3] }}>
                <MakeNotice
                  tone="error"
                  title="Progress wasn’t saved"
                  detail="Retry before closing the game."
                  action={<MakeButton title="Retry save" variant="secondary" onPress={() => setRetry(n => n + 1)} />}
                />
              </View> : null}
              <View style={{ borderTopWidth: 1, borderTopColor: theme.card.border, paddingTop: space[4], gap: LIST_GROUP_GAP }}>
                <MakeListGroup label="Learn and practise" flat>
                  <MakeListRow icon={Mountain} title="Journey" value={chapters + ' of 6'}
                    accessibilityLabel="Journey" accessibilityHint={chapters + ' of 6 chapters complete'}
                    onPress={() => setPage('journey')} />
                  {onPractice ? (
                    <MakeListRow icon={GraduationCap} title="Practice techniques" accessibilityLabel="Practice techniques" onPress={onPractice} />
                  ) : null}
                </MakeListGroup>
                <MakeListGroup label="Goals" flat>
                  <MakeListRow icon={Medal} title="Weekly Challenges" value={weekly.current.medal ?? '0 of 3'}
                    accessibilityLabel="Weekly Challenges" onPress={() => setPage('weekly')} />
                  <MakeListRow icon={Award} title="Achievements" value={earned + ' of ' + ACHIEVEMENT_DEFS.length}
                    accessibilityLabel="Achievements" onPress={() => setPage('awards')} />
                </MakeListGroup>
              </View>
              {available ? <MakeText style={[typeScale.callout, { color: theme.text.secondary, marginTop: space[3] }]}>
                {available === 1 ? 'Choose a Home scene in Settings.' : 'Choose ' + available + ' Home scenes in Settings.'}
              </MakeText> : null}
              <PersonalBests records={records} key={mode} account={profile?.mode === 'supabase'} />
              {stats.byDifficulty.length ? (
                <Disclosure title="By difficulty">
                  {stats.byDifficulty.map((row) => (
                    <Detail
                      key={row.difficulty}
                      label={difficultyLabel(row.difficulty)}
                      subtitle={row.startedCount > 0 && row.startedCount >= row.completedCount
                        ? `${row.completedCount} of ${row.startedCount} solved · ${winRatePct(row)}%`
                        : `${row.completedCount} solved`}
                      value={'Avg. ' + average(row)}
                    />
                  ))}
                </Disclosure>
              ) : null}
              <Disclosure title="Play details">
                <Detail label="Puzzles started" value={stats.startedCount.toLocaleString()} />
                <Detail label="Solved out of starts" value={stats.startedCount && stats.startedCount >= stats.completedCount ? winRatePct(stats) + '%' : '—'} />
                <Detail label="Ended unsolved" value={stats.abandonedCount.toLocaleString()} />
                <Detail label="Saved on this device" value={String(savedFree + savedDaily)} />
                <Detail label="Hints used" value={stats.hintsUsedCount.toLocaleString()} />
                <Detail label="Mistakes" value={stats.mistakesCount.toLocaleString()} />
                {!stats.timedCompletedCount ? <Detail label="Play time" value={stats.playTimeMs ? duration(stats.playTimeMs) : '—'} /> : null}
                <MakeText style={[typeScale.footnote, { color: theme.text.secondary, marginTop: space[2] }]}>
                  Totals sync when you’re signed in. Play time counts finished and abandoned games.
                </MakeText>
              </Disclosure>
            </>
          ) : <MakeText style={[typeScale.body, { color: theme.text.secondary, paddingTop: space[4] }]}>Loading…</MakeText>}
        </View>
      </ScrollView>
    </MakeScreen>
  );
}
