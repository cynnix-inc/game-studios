import React from 'react';
import { Image, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BookOpen, Folder, Play, Plus } from 'lucide-react-native';
import type { PlayerProfile } from '@cynnix-studios/game-foundation';
import { nowUtcDateKey } from '@cynnix-studios/sudoku-core';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeListGroup, MakeListRow, LIST_GROUP_GAP } from '../../components/make/MakeList';
import { MakeNotice, MakeProgressBar } from '../../components/make/MakeIndicators';
import { MakeScreen, screenGutter } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { boardVersion, subscribeToBoards } from '../../services/boardSlots';
import { readDailyCompletionIndex } from '../../services/dailyCompletion';
import { readLastFreePlaySetup, type LastFreePlaySetup } from '../../services/lastFreePlaySetup';
import { readFreePlayGames, readLocalInProgressSave } from '../../services/saves';
import { SCENES, useSceneCollection } from '../../services/useSceneCollection';
import { size, space, type as typeScale } from '../../theme/tokens';
import { HomeScenes } from '../components/HomeScenes';
import { AccountButton, DailyButton, FooterNav, SceneChip } from '../components/home/HomeParts';
import { sceneArt } from '../components/sceneArt';
import { Sheet } from '../components/Sheet';
import { RecoveryList } from '../components/SaveRecovery';
import type { UltimateScreen } from '../navigation/UltimateNavState';
import { FeedbackButton, useHasFeedback } from '../sendFeedback/FeedbackButton';
import {
  dailyButtonContent, dailyCardStatus, dailyStreakChipValue, freePlayPreview, shouldShowSignInButton, variantHomeTitle, variantShortLabel,
} from './menuModel';
import { nextDailyCountdown } from './daily/competitionModel';
import { useDailyDifficulties } from './daily/useDailyDifficulties';
import { UltimateFreePlaySetupScreen } from './FreePlaySetupScreen';
import { normalizePlayVariant } from './game/variantRules';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
async function readHome(todayKey: string) {
  // A damaged Daily index must not hide unrelated Free Play saves. Keep the
  // underlying reads strict so an unreadable record is never replaced.
  const [games, daily, completion, lastSetup] = await Promise.all([
    readFreePlayGames().catch(() => null),
    readLocalInProgressSave('daily', todayKey).catch(() => undefined),
    readDailyCompletionIndex().then(({ byDateKey }) => ({
      completedToday: Boolean(byDateKey[todayKey]),
      streak: dailyStreakChipValue({ status: 'ready', todayKey, byDateKey }),
    })).catch(() => null),
    readLastFreePlaySetup().catch(() => null),
  ]);
  const latest = games?.[0];
  return {
    games: games ?? [], lastSetup,
    warning: !games || daily === undefined ? 'Couldn’t read saved puzzles.'
      : !completion ? 'Couldn’t read Daily results.' : null,
    preview: latest ? freePlayPreview(latest.serializedPuzzle, latest.givensMask) : null,
    daily: {
      todayKey,
      status: dailyCardStatus({ todayKey, completedToday: completion?.completedToday ?? false, saved: daily ?? null }),
      difficulty: daily?.difficulty,
      streak: completion?.streak,
    },
  };
}

export function UltimateMenuScreen({
  profile, nowMs, onNavigate, onShowAuth, onGuide, onResumeFreePlay, onQuickStartFreePlay, onStartDailyToday, setupOpen, setupError,
}: {
  profile: PlayerProfile | null;
  nowMs: number;
  onNavigate: (screen: UltimateScreen) => void;
  onShowAuth: () => void;
  /** Opens How to play (the guide) over Home. */
  onGuide?: () => void;
  onResumeFreePlay: (variantId: string) => void;
  onQuickStartFreePlay: (setup: LastFreePlaySetup) => void;
  onStartDailyToday: () => Promise<void>;
  setupOpen: boolean;
  setupError: string | null;
}) {
  const { width, height } = useWindowDimensions();
  const wide = width >= 900 || width > height * 1.25;
  const compact = height < 740;
  const gutter = wide ? space[8] : screenGutter(width);
  const { theme } = useMakeTheme();
  const ground = theme.bgScene;
  const { active } = useSceneCollection();
  const signedIn = profile?.mode === 'supabase';
  const todayKey = nowUtcDateKey(nowMs);
  const dailyLevels = useDailyDifficulties(todayKey);
  const savesVersion = React.useSyncExternalStore(subscribeToBoards, boardVersion, boardVersion);
  const [home, setHome] = React.useState<Awaited<ReturnType<typeof readHome>> | null>(null);
  const [ready, setReady] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const [scenesOpen, setScenesOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [retry, setRetry] = React.useState(0);
  React.useEffect(() => {
    let cancelled = false;
    void readHome(todayKey).then((state) => {
      if (!cancelled) setHome(state);
    }).catch(() => { if (!cancelled) setHome(null); }).finally(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, [todayKey, profile, savesVersion, retry]);

  const latest = home?.games[0];
  const setup = latest ?? home?.lastSetup;
  // At UTC rollover the previous result must not open the Archive for the new day.
  const today = home?.daily.todayKey === todayKey ? home.daily : null;
  const status = today?.status ?? 'play';
  const daily = dailyButtonContent({
    status, pending, dateKey: todayKey, difficulty: today?.difficulty ?? dailyLevels[todayKey],
    streak: today?.streak, countdown: nextDailyCountdown(nowMs),
  });
  const preview = home?.preview;
  const first = !setup;
  const openDaily = () => {
    if (status === 'completed') return onNavigate('dailyChallenges');
    setPending(true);
    void onStartDailyToday().finally(() => setPending(false));
  };
  const hasSaves = (home?.games.length ?? 0) > 1 || signedIn;
  // For the players who can send feedback, its button stands beside the account, on a phone with
  // its disc on the line of their initials.
  const hasFeedback = useHasFeedback();
  const corner = {
    stacked: !wide,
    beside: hasFeedback ? <FeedbackButton place="Home" overArt={!wide} ring={ground} style={wide ? undefined : { marginTop: -5 }} /> : null,
  };
  const account = signedIn
    ? <AccountButton {...corner} name={profile.displayName} title="Profile" hint="Open profile"
        label={profile.displayName ? 'Profile, ' + profile.displayName : 'Profile'} onPress={() => onNavigate('profile')} />
    : shouldShowSignInButton(profile)
      ? <AccountButton {...corner} title="Sign in" label="Sign in" hint="Sync progress across devices" onPress={onShowAuth} />
      : null;
  const gameName = (
    <MakeText accessibilityRole="header" style={[typeScale.title2, { flexShrink: 1, color: wide ? theme.text.primary : theme.scene.ink }]}>
      Ultimate Sudoku
    </MakeText>
  );
  const artFill = wide
    ? { flex: 1.15, height }
    : { width: '100%' as const, flexGrow: 1, flexShrink: 0, minHeight: Math.round(height * (compact ? 0.3 : 0.38)) };
  const art = (
    <View testID="home-art" style={[{ overflow: 'hidden' }, artFill]}>
      <Image source={sceneArt[active]} resizeMode="cover" accessible={false} style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} />
      {/* The fade: scrim at the top (phone), the page's own ground at the bottom (phone) or right edge (wide). */}
      <LinearGradient
        colors={wide ? ['transparent', 'transparent', ground] : [theme.scene.scrim, 'transparent', 'transparent', ground]}
        locations={wide ? [0, 0.6, 1] : [0, 0.34, 0.62, 1]}
        start={{ x: 0, y: 0 }} end={{ x: wide ? 1 : 0, y: wide ? 0 : 1 }} style={StyleSheet.absoluteFill} />
      {wide ? (
        <LinearGradient colors={[theme.scene.scrim, 'transparent']} locations={[0, 0.23]}
          start={{ x: 0, y: 1 }} end={{ x: 0, y: 0 }} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', paddingLeft: gutter, paddingRight: gutter - space[2],
          paddingTop: compact ? space[2] : gutter, width: '100%', maxWidth: size.sheet + 2 * gutter, alignSelf: 'center' }}>
          {gameName}
          {account}
        </View>
      )}
      <View style={{ position: 'absolute', left: wide ? space[10] : gutter, bottom: wide ? space[10] : compact ? space[2] : space[5] }}>
        <SceneChip name={SCENES[active]} onPress={() => setScenesOpen(true)} />
      </View>
    </View>
  );

  const heroGap = wide ? space[8] : compact ? space[3] : space[6];
  const title = setup ? variantHomeTitle(setup.variantId) : 'Welcome';
  const level = setup ? capitalize(setup.difficulty) + (latest?.zenModeAtStart ? ' · Zen' : '') : '';
  const progress = !setup ? '' : preview ? preview.filled + ' of ' + preview.blankCount + ' filled' : latest ? 'In progress' : 'Last played';
  const column = { width: '100%' as const, maxWidth: size.sheet + 2 * gutter, paddingHorizontal: gutter, alignSelf: 'center' as const };
  return (
    <MakeScreen scroll={false} style={{ padding: 0, backgroundColor: ground, flexDirection: 'row' }}>
      {wide ? art : null}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, alignItems: 'center' }}>
        {wide ? (
          <View style={[column, { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[8], paddingRight: gutter - space[2] }]}>
            {gameName}
            {account}
          </View>
        ) : art}
        <View style={[column, { flexGrow: wide ? 1 : 0, justifyContent: 'center', gap: heroGap, paddingTop: space[3], paddingBottom: wide ? space[6] : compact ? space[2] : space[6] }]}>
          <View testID="free-play-summary" style={{ gap: space[2] }}>
            <MakeText accessibilityRole="header" style={[compact ? typeScale.title1 : typeScale.display, { color: theme.text.primary }]}>{title}</MakeText>
            {setup ? (
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[3] }}>
                  <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>{level}</MakeText>
                  <MakeText style={[typeScale.body, { color: theme.text.secondary, fontVariant: ['tabular-nums'] }]}>{progress}</MakeText>
                </View>
                {preview ? <View style={{ marginTop: space[1] }}><MakeProgressBar value={preview.filled} max={preview.blankCount} /></View> : null}
              </>
            ) : (
              <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>Choose a level or play today’s puzzle.</MakeText>
            )}
          </View>
          <View style={{ gap: space[3] }}>
            {setup ? (
              <MakeButton title={latest ? 'Continue' : 'Play again'} size="lg" disabled={pending} accessibilityLabel={latest ? 'Continue' : 'Play again'}
                leftIcon={<Play size={size.icon} color={theme.button.textOnPrimary} />}
                onPress={() => latest ? onResumeFreePlay(latest.variantId ?? 'classic') : onQuickStartFreePlay({ variantId: setup.variantId ?? 'classic', difficulty: setup.difficulty })} />
            ) : null}
            <MakeButton title="New Game" size="lg" variant={first ? 'primary' : 'secondary'} accessibilityLabel="New Game"
              leftIcon={<Plus size={size.icon} color={first ? theme.button.textOnPrimary : theme.text.primary} />}
              onPress={() => onNavigate('variantSelect')} />
            <DailyButton title={daily.title} detail={daily.detail} date={daily.date} spoken={daily.spoken} disabled={pending} onPress={openDaily} />
            {first && onGuide ? (
              <MakeButton title="How to play" variant="text" compact accessibilityLabel="How to play" onPress={onGuide}
                leftIcon={<BookOpen size={size.icon} color={theme.accent} />} style={{ alignSelf: 'center' }} />
            ) : null}
            {hasSaves ? (
              <MakeButton title={'Saved games' + (home?.games.length ? ' · ' + home.games.length : '')} variant="text" compact accessibilityLabel="Saved games"
                leftIcon={<Folder size={size.icon} color={theme.accent} />} style={{ alignSelf: 'center' }} onPress={() => setExpanded(true)} />
            ) : null}
            {home?.warning ? (
              <MakeNotice tone="error" title={home.warning}
                action={<MakeButton title="Retry" variant="text" onPress={() => setRetry((attempt) => attempt + 1)} />} />
            ) : null}
          </View>
        </View>
        <View style={[column, { paddingBottom: wide ? space[8] : compact ? space[2] : space[4] }]}>
          <FooterNav onNavigate={onNavigate} />
        </View>
      </ScrollView>
      {setupOpen && ready ? (
        <UltimateFreePlaySetupScreen error={setupError} selectedVariant={normalizePlayVariant(home?.lastSetup?.variantId)}
          selectedDifficulty={home?.lastSetup?.difficulty} onBack={() => onNavigate('menu')} onStart={onQuickStartFreePlay} />
      ) : null}
      {scenesOpen ? (
        <Sheet title="Home scenes" onClose={() => setScenesOpen(false)}>
          <HomeScenes />
        </Sheet>
      ) : null}
      {expanded ? (
        <Sheet title="Saved games" onClose={() => setExpanded(false)}>
          <View style={{ gap: LIST_GROUP_GAP }}>
            {home?.games.length ? (
              <MakeListGroup>
                {home.games.map((game) => {
                  const id = game.variantId ?? 'classic';
                  const label = variantShortLabel(id) + ' · ' + capitalize(game.difficulty);
                  const saved = freePlayPreview(game.serializedPuzzle, game.givensMask);
                  return (
                    <MakeListRow key={id} title={label} accessibilityLabel={'Continue ' + label}
                      subtitle={(game.zenModeAtStart ? 'Zen · ' : '') + (saved ? saved.filled + ' of ' + saved.blankCount + ' filled' : 'In progress')}
                      onPress={() => { setExpanded(false); onResumeFreePlay(id); }} />
                  );
                })}
              </MakeListGroup>
            ) : <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>No unfinished puzzles.</MakeText>}
            <RecoveryList />
          </View>
        </Sheet>
      ) : null}
    </MakeScreen>
  );
}
