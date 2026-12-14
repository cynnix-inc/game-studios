import React from 'react';
import { Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BarChart3, CalendarDays, ChevronRight, Folder, Plus, Settings2, Trophy, User } from 'lucide-react-native';
import type { PlayerProfile } from '@cynnix-studios/game-foundation';
import { nowUtcDateKey } from '@cynnix-studios/sudoku-core';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { boardVersion, subscribeToBoards } from '../../services/boardSlots';
import { readDailyCompletionIndex } from '../../services/dailyCompletion';
import { readLastFreePlaySetup, type LastFreePlaySetup } from '../../services/lastFreePlaySetup';
import { readFreePlayGames, readLocalInProgressSave } from '../../services/saves';
import { useSceneCollection } from '../../services/useSceneCollection';
import { sceneArt } from '../components/sceneArt';
import { Sheet } from '../components/Sheet';
import { RecoveryList } from '../components/SaveRecovery';
import type { UltimateScreen } from '../navigation/UltimateNavState';
import { dailyCardStatus, dailyStreakChipValue, freePlayPreview, shouldShowSignInButton, variantShortLabel } from './menuModel';
import { nextDailyCountdown } from './daily/competitionModel';
import { useDailyDifficulties } from './daily/useDailyDifficulties';
import { UltimateFreePlaySetupScreen } from './FreePlaySetupScreen';
import { normalizePlayVariant } from './game/variantRules';

const footer = [
  { title: 'Progress', screen: 'stats', icon: BarChart3 },
  { title: 'Archive', screen: 'dailyChallenges', icon: CalendarDays },
  { title: 'Rankings', screen: 'leaderboard', icon: Trophy },
] as const;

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
  profile, nowMs, onNavigate, onShowAuth, onResumeFreePlay, onQuickStartFreePlay, onStartDailyToday, setupOpen, setupError,
}: {
  profile: PlayerProfile | null;
  nowMs: number;
  onNavigate: (screen: UltimateScreen) => void;
  onShowAuth: () => void;
  onResumeFreePlay: (variantId: string) => void;
  onQuickStartFreePlay: (setup: LastFreePlaySetup) => void;
  onStartDailyToday: () => Promise<void>;
  setupOpen: boolean;
  setupError: string | null;
}) {
  const { width, height, fontScale } = useWindowDimensions();
  const wide = width >= 900 || width > height * 1.25;
  const compact = height < 740;
  const narrow = (wide ? width / 2 : width) / fontScale < 370;
  const { theme, resolvedThemeType } = useMakeTheme();
  const ground = resolvedThemeType === 'default' ? '#081B21' : theme.backgroundGradient[0];
  const { active } = useSceneCollection();
  const signedIn = profile?.mode === 'supabase';
  const todayKey = nowUtcDateKey(nowMs);
  const dailyLevels = useDailyDifficulties(todayKey);
  const savesVersion = React.useSyncExternalStore(subscribeToBoards, boardVersion, boardVersion);
  const [home, setHome] = React.useState<Awaited<ReturnType<typeof readHome>> | null>(null);
  const [ready, setReady] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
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
  const difficulty = today?.difficulty ?? dailyLevels[todayKey];
  const dailySummary = [
    'Daily', difficulty && capitalize(difficulty),
    today?.streak && today.streak + '-day streak', 'Next in ' + nextDailyCountdown(nowMs),
  ].filter(Boolean).join(' · ');
  const preview = home?.preview;
  const subtitle = !setup ? 'Choose a puzzle to begin.' : [
    capitalize(setup.difficulty), latest?.zenModeAtStart ? 'Zen' : '',
    preview ? preview.filled + ' of ' + preview.blankCount + ' filled' : latest ? '' : 'Last played',
  ].filter(Boolean).join(' · ');
  const artHeight = wide ? height : Math.round(Math.min(width * 1.08, height * (height < 600 ? 0.34 : compact ? 0.4 : 0.47)));
  const actionSize = narrow ? 14 : 16;
  const headerColor = wide ? theme.text.primary : '#F6FAF9';
  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: narrow ? 18 : 26, paddingRight: 12,
      paddingTop: compact ? 8 : 20, width: '100%', maxWidth: 512, alignSelf: 'center' }}>
      <MakeText accessibilityRole="header" weight="bold" style={{ flex: 1, fontSize: narrow ? 19 : 22, letterSpacing: -0.8, color: headerColor }}>
        Ultimate Sudoku
      </MakeText>
      {signedIn || shouldShowSignInButton(profile) ? (
        <Pressable accessibilityRole="button" accessibilityLabel={signedIn ? profile.displayName ?? profile.email ?? 'Account' : 'Sign In'}
          accessibilityHint={signedIn ? 'Open profile' : 'Sync progress across devices'}
          onPress={signedIn ? () => onNavigate('profile') : onShowAuth} style={styles.icon}>
          <User size={22} color={headerColor} strokeWidth={1.7} />
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => onNavigate('settings')} style={styles.icon}>
        <Settings2 size={23} color={headerColor} strokeWidth={1.7} />
      </Pressable>
    </View>
  );
  const art = (
    <View testID="home-art" style={{ height: artHeight, width: wide ? '50%' : '100%', overflow: 'hidden' }}>
      <Image source={sceneArt[active]} resizeMode="cover" accessible={false} style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} />
      <LinearGradient colors={wide ? ['transparent', 'transparent', ground] : ['#03171DAB', 'transparent', 'transparent', ground]}
        locations={wide ? [0, 0.65, 1] : [0, 0.27, 0.7, 1]}
        start={{ x: 0, y: 0 }} end={{ x: wide ? 1 : 0, y: wide ? 0 : 1 }} style={StyleSheet.absoluteFill} />
      {wide ? null : header}
    </View>
  );
  const openDaily = () => {
    if (status === 'completed') return onNavigate('dailyChallenges');
    setPending(true);
    void onStartDailyToday().finally(() => setPending(false));
  };
  const hasSaves = (home?.games.length ?? 0) > 1 || signedIn;
  const first = !setup;
  return (
    <MakeScreen scroll={false} style={{ padding: 0, backgroundColor: ground, flexDirection: 'row' }}>
      {wide ? art : null}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, alignItems: 'center' }}>
        {wide ? header : art}
        <View style={{ width: '100%', flexGrow: 1, justifyContent: 'center', maxWidth: 512,
          paddingHorizontal: narrow ? 16 : 26, paddingVertical: compact ? 8 : 20 }}>
          <View testID="free-play-summary" style={{ marginBottom: compact ? 17 : 30, gap: 6 }}>
            <MakeText weight="bold" style={{ fontSize: compact ? 33 : 40, letterSpacing: -1.5 }}>
              {setup ? variantShortLabel(setup.variantId) : 'Welcome'}
            </MakeText>
            <MakeText tone="secondary" style={{ fontSize: narrow ? 15 : 17, lineHeight: 23 }}>{subtitle}</MakeText>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: narrow ? 8 : 12 }}>
            {[
              { name: 'New Game', icon: Plus, press: () => onNavigate('variantSelect') },
              { name: pending ? 'Opening…' : status === 'resume' ? 'Resume Daily' : status === 'completed' ? 'Daily solved' : 'Daily Challenge',
                icon: CalendarDays, press: openDaily },
            ].map(({ name, icon: Icon, press }, i) => {
              const primary = i === 0 && first;
              const color = primary ? theme.button.textOnPrimary : theme.text.primary;
              return (
                <Pressable key={i} accessibilityRole="button" accessibilityLabel={name} disabled={pending} onPress={press}
                  style={({ pressed }) => ({ flex: 1, minHeight: compact ? 50 : 56, justifyContent: 'center', alignItems: 'center',
                    paddingHorizontal: 4, flexDirection: 'row', gap: 7, borderRadius: 28, opacity: pressed ? 0.75 : 1,
                    borderWidth: 1, borderColor: primary ? theme.accent : theme.button.border,
                    backgroundColor: primary ? theme.button.primaryGradient[0] : theme.card.background })}>
                  {narrow ? null : <Icon size={18} color={color} strokeWidth={1.8} />}
                  <MakeText weight="semibold" style={{ fontSize: actionSize, color, flexShrink: 1, textAlign: 'center' }}>{name}</MakeText>
                </Pressable>
              );
            })}
          </View>
          {setup ? (
            <MakeButton title={latest ? 'Continue' : 'Play again'} radius={30} elevation="flat" disabled={pending}
              accessibilityLabel={latest ? 'Continue' : 'Play again'} style={{ marginTop: 12 }}
              titleStyle={{ fontSize: 18 }} contentStyle={{ minHeight: compact ? 52 : 58 }}
              onPress={() => latest ? onResumeFreePlay(latest.variantId ?? 'classic') : onQuickStartFreePlay({ variantId: setup.variantId ?? 'classic', difficulty: setup.difficulty })} />
          ) : null}
          {hasSaves ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Saved games" onPress={() => setExpanded(true)}
              style={{ flexDirection: 'row', minHeight: 46, gap: 7, alignItems: 'center', justifyContent: 'center', marginTop: 4 }}>
              <Folder size={16} color={theme.text.secondary} />
              <MakeText tone="secondary" weight="medium">Saved games{home?.games.length ? ' · ' + home.games.length : ''}</MakeText>
              <ChevronRight size={15} color={theme.text.secondary} />
            </Pressable>
          ) : null}
          <MakeText testID="home-daily-summary" tone="secondary" style={{
            marginTop: hasSaves ? 4 : compact ? 12 : 18, textAlign: 'center',
            fontSize: narrow ? 13 : 14, lineHeight: 20, fontVariant: ['tabular-nums'],
          }}>{dailySummary}</MakeText>
          {home?.warning ? (
            <View style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <MakeText accessibilityRole="alert" style={{ flex: 1, fontSize: 14 }}>{home.warning}</MakeText>
              <MakeButton title="Retry" variant="ghost" contentStyle={{ minHeight: 44 }}
                onPress={() => setRetry((attempt) => attempt + 1)} />
            </View>
          ) : null}
        </View>
        <View style={{ maxWidth: 500, width: '100%', flexDirection: 'row', paddingTop: 8, paddingBottom: compact ? 12 : 26 }}>
          {footer.map(({ title, screen, icon: Icon }) => (
            <Pressable key={screen} accessibilityRole="button" accessibilityLabel={title} onPress={() => onNavigate(screen)}
              style={({ pressed }) => ({ flex: 1, gap: 7, alignItems: 'center', justifyContent: 'center', minHeight: 56, opacity: pressed ? 0.6 : 1 })}>
              <Icon color={theme.text.secondary} size={22} strokeWidth={1.6} />
              <MakeText tone="secondary" weight="medium" style={{ fontSize: 14 }}>{title}</MakeText>
            </Pressable>
          ))}
        </View>
      </ScrollView>
      {setupOpen && ready ? (
        <UltimateFreePlaySetupScreen error={setupError} selectedVariant={normalizePlayVariant(home?.lastSetup?.variantId)}
          selectedDifficulty={home?.lastSetup?.difficulty} onBack={() => onNavigate('menu')} onStart={onQuickStartFreePlay} />
      ) : null}
      {expanded ? (
        <Sheet title="Saved games" onClose={() => setExpanded(false)}>
          {home?.games.length ? home.games.map((game) => {
            const id = game.variantId ?? 'classic';
            const title = variantShortLabel(id) + ' · ' + capitalize(game.difficulty);
            const progress = freePlayPreview(game.serializedPuzzle, game.givensMask);
            return (
              <Pressable key={id} accessibilityRole="button" accessibilityLabel={'Continue ' + title}
                onPress={() => { setExpanded(false); onResumeFreePlay(id); }}
                style={{ borderTopWidth: 1, borderColor: theme.card.border, minHeight: 77, flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1, gap: 6 }}>
                  <MakeText weight="semibold" style={{ fontSize: 17 }}>{title}</MakeText>
                  <MakeText tone="secondary">{game.zenModeAtStart ? 'Zen · ' : ''}{progress ? progress.filled + ' of ' + progress.blankCount + ' filled' : 'In progress'}</MakeText>
                </View>
                <ChevronRight color={theme.accent} size={18} />
              </Pressable>
            );
          }) : <MakeText tone="secondary">No unfinished puzzles.</MakeText>}
          <RecoveryList />
        </Sheet>
      ) : null}
    </MakeScreen>
  );
}

const styles = StyleSheet.create({
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
