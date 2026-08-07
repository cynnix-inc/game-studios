import React from 'react';
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { BarChart3, LogIn, Settings, Trophy, User } from 'lucide-react-native';

import { theme } from '@cynnix-studios/ui';
import { getRunTimerElapsedMs, nowUtcDateKey, parseGrid } from '@cynnix-studios/sudoku-core';

import { DailyChallengeCard } from '../../components/homeHub/DailyChallengeCard';
import { FreePlayCard } from '../../components/homeHub/FreePlayCard';
import { MakeButton } from '../../components/make/MakeButton';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import type { PlayerProfile } from '@cynnix-studios/game-foundation';
import { readDailyCompletionIndex } from '../../services/dailyCompletion';
import { readLastFreePlaySetup, type LastFreePlaySetup } from '../../services/lastFreePlaySetup';
import { clearLocalInProgressSave, loadLocalSave, readLocalInProgressSave } from '../../services/saves';
import { recordRunAbandoned } from '../../services/stats';
import { useSettingsStore } from '../../state/useSettingsStore';
import { usePlayerStore } from '../../state/usePlayerStore';
import type { UltimateScreen } from '../navigation/UltimateNavState';
import { SudokuLogoMark } from '../components/SudokuLogoMark';
import {
  dailyCardStatus,
  dailyStreakChipValue,
  shouldClearStoreRunStatsFlag,
  shouldShowSignInButton,
  variantShortLabel,
} from './menuModel';
import { formatElapsedSecondsMMSS } from './game/formatTime';
import { getSettingsToggles } from '../../services/settingsModel';

function rgbaFromHex(hex: string, alpha: number): string {
  const h = hex.startsWith('#') ? hex.slice(1) : hex;
  const expanded =
    h.length === 3 ? `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}` : h.length === 6 ? h : null;
  if (!expanded) return `rgba(0,0,0,${alpha})`;
  const r = Number.parseInt(expanded.slice(0, 2), 16);
  const g = Number.parseInt(expanded.slice(2, 4), 16);
  const b = Number.parseInt(expanded.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return `rgba(0,0,0,${alpha})`;
  return `rgba(${r},${g},${b},${alpha})`;
}

function capitalizeDifficulty(d: string): string {
  const lower = d.toLowerCase();
  if (lower === 'novice') return 'Novice';
  if (lower === 'skilled') return 'Skilled';
  if (lower === 'advanced') return 'Advanced';
  if (lower === 'expert') return 'Expert';
  if (lower === 'fiendish') return 'Fiendish';
  if (lower === 'ultimate') return 'Ultimate';
  return d;
}

function TileButton({
  label,
  icon: Icon,
  iconColor,
  onPress,
  disabled,
  isMd,
}: {
  label: string;
  icon: React.ComponentType<{ width?: number; height?: number; color?: string }>;
  iconColor?: string;
  onPress?: () => void;
  disabled?: boolean;
  isMd: boolean;
}) {
  const { theme: makeTheme, reducedMotion } = useMakeTheme();
  const size = isMd ? 56 : 48;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={(state) => {
        const hovered =
          Platform.OS === 'web' && 'hovered' in state ? Boolean((state as unknown as { hovered?: boolean }).hovered) : false;
        const focused =
          Platform.OS === 'web' && 'focused' in state ? Boolean((state as unknown as { focused?: boolean }).focused) : false;
        const showHover = Platform.OS === 'web' && hovered && !disabled && !state.pressed;
        return {
          width: size,
          height: size,
          borderRadius: theme.radius.md,
          borderWidth: 1,
          borderColor: makeTheme.card.border,
          // Make: uses secondary button background + hover background.
          backgroundColor: showHover ? makeTheme.button.secondaryBackgroundHover : makeTheme.button.secondaryBackground,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.5 : state.pressed ? 0.85 : 1,
          ...(Platform.OS === 'web'
            ? ({
                boxShadow: `${hovered ? '0 18px 44px rgba(0,0,0,0.25)' : '0 12px 32px rgba(0,0,0,0.20)'}${
                  focused ? `, 0 0 0 3px ${rgbaFromHex(makeTheme.accent, 0.35)}` : ''
                }`,
                transform: hovered ? 'scale(1.02)' : 'scale(1)',
                transition: reducedMotion
                  ? 'none'
                  : 'transform 300ms ease, box-shadow 300ms ease, opacity 150ms ease, background-color 300ms ease',
              } as unknown as object)
            : null),
        };
      }}
    >
      {(state) => {
        const hovered =
          Platform.OS === 'web' && 'hovered' in state ? Boolean((state as unknown as { hovered?: boolean }).hovered) : false;
        const showHover = Platform.OS === 'web' && hovered && !disabled && !state.pressed;
        return (
          <View
            style={
              Platform.OS === 'web'
                ? ({ transform: showHover ? 'scale(1.1)' : 'scale(1)', transition: reducedMotion ? 'none' : 'transform 200ms ease' } as unknown as object)
                : null
            }
          >
            <Icon width={isMd ? 24 : 22} height={isMd ? 24 : 22} color={iconColor ?? makeTheme.text.primary} />
          </View>
        );
      }}
    </Pressable>
  );
}

function usernameFromProfile(profile: PlayerProfile | null): string {
  if (!profile) return '';
  if (profile.mode !== 'supabase') return '';
  return profile.displayName ?? profile.email ?? 'Account';
}

export function UltimateMenuScreen({
  profile,
  nowMs,
  onNavigate,
  onShowAuth,
  onResumeFreePlay,
  onQuickStartFreePlay,
  onStartDailyToday,
  onResumeDailyFromSave,
}: {
  profile: PlayerProfile | null;
  nowMs: number;
  onNavigate: (screen: UltimateScreen) => void;
  onShowAuth: () => void;
  onResumeFreePlay: () => void;
  /** Start a new free play game immediately with the player's remembered last setup. */
  onQuickStartFreePlay: (setup: LastFreePlaySetup) => void;
  onStartDailyToday: () => Promise<void>;
  onResumeDailyFromSave: () => Promise<void>;
}) {
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const isLg = width >= 1024;
  const { theme: makeTheme } = useMakeTheme();

  const signedIn = profile?.mode === 'supabase';
  const username = usernameFromProfile(profile);

  const profileEnabled = signedIn;
  const statsEnabled = true;
  const dailyEntryEnabled = true;

  const [dailyStatus, setDailyStatus] = React.useState<'play' | 'resume' | 'completed'>('play');
  // null = the local completion index hasn't loaded yet; the card must show no
  // chip rather than a fake "0" while this is null.
  const [dailyStreak, setDailyStreak] = React.useState<number | null>(null);
  const [freeLastDifficulty, setFreeLastDifficulty] = React.useState('Skilled');
  const [freeLastMode, setFreeLastMode] = React.useState('Classic');
  // The remembered "last setup" for quick-start. null = nothing remembered yet
  // (fresh install): the card's primary tap then opens the chooser instead.
  const [freeQuickStart, setFreeQuickStart] = React.useState<LastFreePlaySetup | null>(null);
  const [freeHasInProgress, setFreeHasInProgress] = React.useState(false);
  const [freeProgressPct, setFreeProgressPct] = React.useState(0);
  const [freeMistakes, setFreeMistakes] = React.useState(0);
  const [freeHintsUsedCount, setFreeHintsUsedCount] = React.useState(0);
  const [freeElapsedLabel, setFreeElapsedLabel] = React.useState('0:00');
  const [freeZenAtStart, setFreeZenAtStart] = React.useState(false);
  const [saveCheckNonce, setSaveCheckNonce] = React.useState(0);

  const settings = useSettingsStore((s) => s.settings);
  const toggles = settings ? getSettingsToggles(settings) : null;
  const zenModeEnabled = !!toggles?.zenMode;

  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [saved, completion, lastSetup] = await Promise.all([
          readLocalInProgressSave(),
          readDailyCompletionIndex(),
          readLastFreePlaySetup(),
        ]);
        if (cancelled) return;

        const todayKey = nowUtcDateKey(nowMs);
        const completed = Boolean(completion.byDateKey[todayKey]);

        // A failed daily (out of lives) has nothing to resume — offering "Resume"
        // would drop the player straight onto the Game Over overlay.
        setDailyStatus(dailyCardStatus({ todayKey, completedToday: completed, saved }));
        // Same source of truth as the Daily Challenges screen (the local completion
        // index), routed through the same `computeDailyStreak` — see menuModel.ts.
        setDailyStreak(dailyStreakChipValue({ status: 'ready', todayKey, byDateKey: completion.byDateKey }));

        if (saved && saved.mode === 'free' && saved.runStatus !== 'completed') {
          setFreeHasInProgress(true);
          setFreeLastDifficulty(capitalizeDifficulty(saved.difficulty));
          setFreeLastMode(variantShortLabel(saved.variantId));
          setFreeMistakes(saved.mistakes);
          setFreeHintsUsedCount(saved.hintsUsedCount);
          setFreeZenAtStart(saved.zenModeAtStart ?? false);
          const parsed = parseGrid(saved.serializedPuzzle);
          const filled = parsed.reduce<number>((n, v) => n + (v !== 0 ? 1 : 0), 0);
          setFreeProgressPct(Math.round((filled / 81) * 100));
          const elapsedSeconds = Math.floor(getRunTimerElapsedMs(saved.runTimer, nowMs) / 1000);
          setFreeElapsedLabel(formatElapsedSecondsMMSS(elapsedSeconds));
        } else {
          setFreeHasInProgress(false);
          setFreeLastDifficulty(lastSetup ? capitalizeDifficulty(lastSetup.difficulty) : 'Skilled');
          setFreeLastMode(lastSetup ? variantShortLabel(lastSetup.variantId) : 'Classic');
          setFreeMistakes(0);
          setFreeHintsUsedCount(0);
          setFreeProgressPct(0);
          setFreeElapsedLabel('0:00');
          setFreeZenAtStart(false);
        }
        setFreeQuickStart(lastSetup);
      } catch {
        // Best-effort; never crash home.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [nowMs, saveCheckNonce]);

  // Match Make vertical rhythm:
  // - root: space-y-6 (24) / md:space-y-8 (32), py-8 (32)
  // - logo block: space-y-3 (12)
  const sectionGap = isMd ? 32 : 24;
  const logoGap = 12;
  const titleSize = isLg ? 60 : isMd ? 48 : 30; // Make: text-3xl / md:text-5xl / lg:text-6xl

  return (
    // Padding lives on the scroll container so short viewports can reach the whole stack
    // (the menu is ~620px tall and used to be clipped, with no way to scroll).
    <MakeScreen scroll={false} style={{ paddingHorizontal: 0, paddingVertical: 0 }}>
      {/* Profile button - Top Right (only when authenticated) */}
      {signedIn ? (
        <View style={{ position: 'absolute', top: isMd ? 24 : 16, right: isMd ? 24 : 16, zIndex: 10 }}>
          <MakeButton
            accessibilityLabel={username}
            title={isMd ? username : ''}
            variant="secondary"
            elevation="elevated"
            radius={theme.radius.md}
            disabled={!profileEnabled}
            onPress={profileEnabled ? () => onNavigate('profile') : undefined}
            leftIcon={<User width={18} height={18} color={makeTheme.text.primary} />}
            contentStyle={{ paddingVertical: theme.spacing.sm, paddingHorizontal: theme.spacing.md }}
          />
        </View>
      ) : null}

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          paddingHorizontal: 16,
          paddingVertical: 32,
        }}
      >
        <View style={{ alignSelf: 'center', width: '100%', maxWidth: 896, alignItems: 'center', gap: sectionGap }}>
        {/* Logo/Title */}
        <View style={{ alignItems: 'center', gap: logoGap }}>
          <View style={{ alignItems: 'center' }}>
            <SudokuLogoMark size="md" animated isMd={isMd} />
          </View>

          <MakeText accessibilityRole="header" style={{ fontSize: titleSize }} weight="bold">
            Ultimate Sudoku
          </MakeText>

          <MakeText tone="secondary" style={{ fontSize: isMd ? 16 : 14, color: makeTheme.text.secondary }}>
            Daily puzzles. Endless possibilities.
          </MakeText>
        </View>

        {/* Game Mode Cards - Stacked */}
        <View style={{ width: '100%', maxWidth: 448, gap: 12 }}>
          <DailyChallengeCard
            nowMs={nowMs}
            status={dailyStatus}
            streak={dailyStreak}
            dailyEntryEnabled={dailyEntryEnabled}
            onOpenCalendar={() => onNavigate('dailyChallenges')}
            onPlay={() => {
              if (dailyStatus === 'resume') {
                void onResumeDailyFromSave();
                return;
              }
              void onStartDailyToday();
            }}
          />

          <FreePlayCard
            isMd={isMd}
            lastDifficultyLabel={freeLastDifficulty}
            lastModeLabel={freeLastMode}
            hasGameInProgress={freeHasInProgress}
            hasQuickStart={freeQuickStart != null}
            progressPct={freeProgressPct}
            mistakes={freeMistakes}
            hintsUsedCount={freeHintsUsedCount}
            elapsedLabel={freeElapsedLabel}
            hideRunStats={zenModeEnabled || freeZenAtStart}
            onSetup={() => onNavigate('variantSelect')}
            onAbandonAndSetup={async () => {
              const saved = await readLocalInProgressSave();
              if (saved && saved.statsStartedCounted) {
                const moves = saved.moves ?? [];
                let setCount = 0;
                let clearCount = 0;
                let noteAddCount = 0;
                let noteRemoveCount = 0;
                for (const m of moves) {
                  if (m.kind === 'set') setCount += 1;
                  if (m.kind === 'clear') clearCount += 1;
                  if (m.kind === 'note_add') noteAddCount += 1;
                  if (m.kind === 'note_remove') noteRemoveCount += 1;
                }

                await recordRunAbandoned({
                  mode: saved.mode,
                  variantId: saved.variantId ?? 'classic',
                  subVariantId: saved.subVariantId ?? 'classic:9x9',
                  difficulty: saved.mode === 'daily' ? saved.difficulty ?? 'unknown' : saved.difficulty,
                  zen: saved.zenModeAtStart ?? false,
                  playTimeMs: getRunTimerElapsedMs(saved.runTimer, Date.now()),
                  setCount,
                  clearCount,
                  noteAddCount,
                  noteRemoveCount,
                  mistakesCount: saved.mistakes,
                  hintsUsedCount: saved.hintsUsedCount,
                  hintBreakdown: saved.hintBreakdown ?? {},
                });

                // The player store may still hold this exact run (leaving the game only
                // pauses it). Starting the next puzzle would record the same abandon a
                // second time, so clear the store's "already counted" flag here.
                const store = usePlayerStore.getState();
                if (
                  shouldClearStoreRunStatsFlag({
                    savedRunId: saved.runId,
                    storeRunId: store.runId,
                    storeStatsStartedCounted: store.statsStartedCounted,
                    storeRunStatus: store.runStatus,
                  })
                ) {
                  usePlayerStore.setState({ statsStartedCounted: false });
                }
              }
              await clearLocalInProgressSave();
              setSaveCheckNonce((n) => n + 1);
              onNavigate('variantSelect');
            }}
            onPrimary={() => {
              if (freeHasInProgress) {
                void (async () => {
                  await loadLocalSave();
                  // Resume only if the run isn't in a terminal state (failed/completed).
                  const status = usePlayerStore.getState().runStatus;
                  if (status === 'paused') usePlayerStore.getState().resumeRun();
                  onResumeFreePlay();
                })();
                return;
              }
              // No game going: quick-start with the remembered last setup, or send
              // first-time players to the chooser.
              if (freeQuickStart) {
                onQuickStartFreePlay(freeQuickStart);
                return;
              }
              onNavigate('variantSelect');
            }}
          />

          {/* Sign In Button - Make has mt-2 (8px) after Free Play.
              Hidden entirely when no backend is configured (offline-first guest play). */}
          {shouldShowSignInButton(profile) ? (
            <View style={{ overflow: 'hidden', borderRadius: 12, marginTop: 8 }}>
              <MakeButton
                accessibilityLabel="Sign In"
                title="Sign In to Track Progress"
                variant="secondary"
                elevation="flat"
                radius={12}
                onPress={onShowAuth}
                leftIcon={<LogIn width={isMd ? 18 : 16} height={isMd ? 18 : 16} color={makeTheme.text.primary} />}
                contentStyle={{ height: isMd ? 48 : 40, paddingVertical: 0, paddingHorizontal: 14 }}
                titleStyle={{ fontSize: isMd ? 13 : 12, lineHeight: 16 }}
              />
            </View>
          ) : null}

          {/* Icon-only tiles (Make: pt-2, gap-3) */}
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 12, paddingTop: 8 }}>
            <TileButton
              label="Stats"
              icon={BarChart3}
              iconColor={makeTheme.accent}
              isMd={isMd}
              disabled={!statsEnabled}
              onPress={statsEnabled ? () => onNavigate('stats') : undefined}
            />
            <TileButton label="Leaderboard" icon={Trophy} iconColor={makeTheme.accent} isMd={isMd} onPress={() => onNavigate('leaderboard')} />
            <TileButton label="Settings" icon={Settings} iconColor={makeTheme.accent} isMd={isMd} onPress={() => onNavigate('settings')} />
          </View>
        </View>

        {/* Footer (Make: text-sm) */}
        <View style={{ alignItems: 'center' }}>
          <MakeText tone="muted" style={{ fontSize: 14, fontVariant: ['tabular-nums'] }}>
            Cynnix Studios © {new Date(nowMs).getFullYear()}
          </MakeText>
        </View>
        </View>
      </ScrollView>
    </MakeScreen>
  );
}


