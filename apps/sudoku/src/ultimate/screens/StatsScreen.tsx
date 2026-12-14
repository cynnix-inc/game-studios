import React from 'react';
import { Image, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { Award, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Medal, Mountain } from 'lucide-react-native';
import type { PlayerProfile } from '@cynnix-studios/game-foundation';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeScreen } from '../../components/make/MakeScreen';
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
import { FreePlayRow } from './VariantSelectScreen';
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
  const { theme } = useMakeTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 4, marginVertical: 12 }}>
      {(Object.keys(modes) as Mode[]).map((key) => {
        const selected = key === mode;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            {...(Platform.OS === 'web' ? { 'aria-pressed': selected } : null)}
            onPress={() => onChange(key)}
            style={({ pressed }) => ({
              flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center',
              borderBottomWidth: selected ? 2 : 1, borderColor: selected ? theme.accent : theme.card.border,
              backgroundColor: pressed ? theme.card.hoverBackground : 'transparent',
            })}
          >
            <MakeText weight={selected ? 'bold' : 'medium'} tone={selected ? 'primary' : 'secondary'} style={{ fontSize: 15 }}>
              {modes[key]}
            </MakeText>
          </Pressable>
        );
      })}
    </View>
  );
}

function Detail({ label, value, subtitle }: { label: string; value: string; subtitle?: string }) {
  return (
    <View
      accessible
      accessibilityLabel={[label, subtitle, value].filter(Boolean).join(', ')}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <MakeText style={{ fontSize: 15 }}>{label}</MakeText>
        {subtitle ? <MakeText tone="secondary" style={{ fontSize: 13 }}>{subtitle}</MakeText> : null}
      </View>
      <MakeText weight="semibold" style={{ fontSize: 16, fontVariant: ['tabular-nums'] }}>{value}</MakeText>
    </View>
  );
}

function Disclosure({ title, summary, children }: { title: string; summary?: string; children: React.ReactNode }) {
  const { theme } = useMakeTheme();
  const [open, setOpen] = React.useState(false);
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <>
      <FreePlayRow
        minHeight={54}
        accessibilityLabel={title}
        accessibilityHint={summary}
        accessibilityState={{ expanded: open }}
        {...(Platform.OS === 'web' ? { 'aria-expanded': open } : null)}
        onPress={() => setOpen(!open)}
      >
        <MakeText weight="semibold" style={{ flex: 1, fontSize: 16 }}>{title}</MakeText>
        {summary ? <MakeText tone="secondary" style={{ fontSize: 14 }}>{summary}</MakeText> : null}
        <Icon size={18} color={theme.text.secondary} />
      </FreePlayRow>
      {open ? <View style={{ paddingBottom: 14 }}>{children}</View> : null}
    </>
  );
}

function PersonalBests({ records, account }: { records: PersonalBest[]; account: boolean }) {
  const { theme } = useMakeTheme();
  const [showAll, setShowAll] = React.useState(false);
  return (
    <View style={{ paddingTop: 20, paddingBottom: 16, borderTopWidth: 1, borderColor: theme.card.border }}>
      <MakeText accessibilityRole="header" weight="bold" style={{ fontSize: 20 }}>Personal bests</MakeText>
      <MakeText tone="secondary" style={{ fontSize: 14, lineHeight: 20, marginVertical: 6 }}>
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
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showAll }}
          {...(Platform.OS === 'web' ? { 'aria-expanded': showAll } : null)}
          onPress={() => setShowAll(!showAll)}
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <MakeText weight="semibold" style={{ fontSize: 15, color: theme.accent }}>
            {showAll ? 'Show fewer' : 'Show all ' + records.length + ' records'}
          </MakeText>
        </Pressable>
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
        paddingHorizontal: width < 375 ? 16 : 24, paddingVertical: height < 740 ? 12 : 24, alignItems: 'center',
      }}>
        <View style={{ width: '100%', maxWidth: 520 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <MakeButton
              title="" variant="ghost" elevation="flat" accessibilityLabel="Back"
              leftIcon={<ChevronLeft size={22} color={theme.text.primary} />}
              contentStyle={{ minHeight: 46, minWidth: 46 }}
              onPress={onBack}
            />
            <MakeText accessibilityRole="header" weight="semibold" style={{ flex: 1, fontSize: 18, textAlign: 'center' }}>
              Your Stats
            </MakeText>
            <View style={{ width: 46 }} />
          </View>
          <Image source={sceneArt['first-light']} resizeMode="cover" accessible={false}
            style={{ width: '100%', height: Math.max(80, Math.min(170, height * 0.17)), marginTop: 8, borderRadius: 18 }} />
          <ModeFilter mode={mode} onChange={setMode} />
          {data && stats ? (
            <>
              <View style={{ paddingTop: 6, paddingBottom: 14, gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 10 }}>
                  <MakeText weight="bold" style={{ fontSize: 40, letterSpacing: -1, color: theme.accent }}>
                    {stats.completedCount.toLocaleString()}
                  </MakeText>
                  <MakeText weight="semibold" style={{ fontSize: 20 }}>
                    {stats.completedCount === 1 ? 'puzzle solved' : 'puzzles solved'}
                  </MakeText>
                </View>
                {stats.timedCompletedCount || savedFree + savedDaily ? (
                  <MakeText tone="secondary" style={{ fontSize: 15, lineHeight: 21 }}>
                    {stats.timedCompletedCount
                      ? 'Average solve ' + average(stats) + '   ·   Play time ' + duration(stats.playTimeMs)
                      : 'You have a saved puzzle to finish.'}
                  </MakeText>
                ) : null}
                {insight ? <View style={{ gap: 4, paddingVertical: 6 }}>
                  <MakeText weight="semibold" style={{ fontSize: 14 }}>{insight.group}</MakeText>
                  <MakeText tone="secondary" style={{ fontSize: 15, lineHeight: 21 }}>{insight.text}</MakeText>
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
                    style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
                  >
                    <MakeText tone="secondary" style={{ flex: 1, fontSize: 15 }}>Include Zen games in totals</MakeText>
                    <MakeSwitch decorative value={includeZen} />
                  </Pressable>
                ) : null}
              </View>
              {!data.saved ? <View style={{ gap: 6, paddingBottom: 12 }}>
                <MakeText accessibilityLiveRegion="polite">Progress wasn’t saved. Retry before closing the game.</MakeText>
                <MakeButton title="Retry save" variant="secondary" onPress={() => setRetry(n => n + 1)} />
              </View> : null}
              <FreePlayRow minHeight={58} accessibilityLabel="Journey" accessibilityHint={chapters + ' of 6 chapters complete'}
                onPress={() => setPage('journey')}>
                <Mountain size={20} color={theme.accent} />
                <MakeText weight="semibold" style={{ flex: 1, fontSize: 16 }}>Journey</MakeText>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>{chapters} of 6</MakeText>
                <ChevronRight size={18} color={theme.text.secondary} />
              </FreePlayRow>
              {onPractice ? (
                <FreePlayRow minHeight={56} accessibilityLabel="Practice techniques" onPress={onPractice}>
                  <BookOpen size={20} color={theme.accent} />
                  <MakeText weight="semibold" style={{ flex: 1, fontSize: 16 }}>Practice techniques</MakeText>
                  <ChevronRight size={18} color={theme.text.secondary} />
                </FreePlayRow>
              ) : null}
              <FreePlayRow minHeight={58} accessibilityLabel="Weekly Challenges" onPress={() => setPage('weekly')}>
                <Medal size={20} color={theme.accent} />
                <MakeText weight="semibold" style={{ flex: 1, fontSize: 16 }}>Weekly Challenges</MakeText>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>{weekly.current.medal ?? '0 of 3'}</MakeText>
                <ChevronRight size={18} color={theme.text.secondary} />
              </FreePlayRow>
              <FreePlayRow minHeight={58} accessibilityLabel="Achievements" onPress={() => setPage('awards')}>
                <Award size={20} color={theme.accent} />
                <MakeText weight="semibold" style={{ flex: 1, fontSize: 16 }}>Achievements</MakeText>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>{earned} of {ACHIEVEMENT_DEFS.length}</MakeText>
                <ChevronRight size={18} color={theme.text.secondary} />
              </FreePlayRow>
              {available ? <MakeText tone="secondary" style={{ marginBottom: 14, fontSize: 14, lineHeight: 20 }}>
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
                <MakeText tone="secondary" style={{ fontSize: 13, lineHeight: 18, marginTop: 8 }}>
                  Totals sync when you’re signed in. Play time counts finished and abandoned games.
                </MakeText>
              </Disclosure>
            </>
          ) : <MakeText tone="secondary">Loading…</MakeText>}
        </View>
      </ScrollView>
    </MakeScreen>
  );
}
