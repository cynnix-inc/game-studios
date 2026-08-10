import React from 'react';
import { AppState, Platform, View } from 'react-native';

import { theme } from '@cynnix-studios/ui';

import { MakeScreen } from '../components/make/MakeScreen';
import { MakeText } from '../components/make/MakeText';
import { initialUltimateNavState, ultimateNavReducer, type UltimateNavState } from './navigation/UltimateNavState';
import { usePlayerStore } from '../state/usePlayerStore';
import { UltimateAuthModal } from './components/UltimateAuthModal';
import { UltimateFreePlaySetupScreen } from './screens/FreePlaySetupScreen';
import { UltimateVariantSelectScreen } from './screens/VariantSelectScreen';
import { UltimateDailyChallengesScreen } from './screens/DailyChallengesScreen';
import { UltimateGameScreen } from './screens/GameScreen';
import { UltimateLeaderboardScreen } from './screens/LeaderboardScreen';
import { UltimateProfileScreen } from './screens/ProfileScreen';
import { UltimateSettingsScreen } from './screens/SettingsScreen';
import { UltimateStatsScreen } from './screens/StatsScreen';
import { UltimateMenuScreen } from './screens/MenuScreen';
import { readLocalInProgressSave, writeLocalSave } from '../services/saves';
import { syncSignedInSaveSlotsOnce } from '../services/cloudSaveSync';
import { useDevModeStore } from '../state/useDevModeStore';
import { isDevToolsAllowed } from '../services/runtimeEnv';
import { UltimateDeveloperMenuOverlay } from './components/UltimateDeveloperMenuOverlay';
import { PwaInstallHint } from './components/pwa/PwaInstallHint';
import { OnboardingIntroScreen } from './screens/onboarding/OnboardingIntroScreen';
import { readOnboardingEnv, shouldShowIntro } from './screens/onboarding/introGate';
import { readOnboardingFlags, readOnboardingFlagsWebSync, writeOnboardingFlags } from './screens/onboarding/onboardingFlags';

/**
 * Design-faithful container for the Figma Make UI.
 *
 * This is intentionally a single-screen state machine (matching Make `App.tsx`),
 * not tab navigation. Individual screens will be ported into `src/ultimate/**`.
 */
export function UltimateRoot() {
  // Hidden Developer Menu toggle: Ctrl+Alt+D (web only). Was Ctrl+Shift+D (Make parity),
  // but Chrome/Edge reserve that for "bookmark all tabs" and win over the page handler.
  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (g?.__VISUAL_TEST__ === true) return;
    if (typeof window === 'undefined') return;
    if (!isDevToolsAllowed()) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey || !e.altKey) return;
      if (typeof e.key !== 'string') return;
      if (e.key.toLowerCase() !== 'd') return;
      e.preventDefault();
      useDevModeStore.getState().toggle();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const profile = usePlayerStore((s) => s.profile);
  const newPuzzle = usePlayerStore((s) => s.newPuzzle);
  const loadDaily = usePlayerStore((s) => s.loadDaily);
  const loadTodayDaily = usePlayerStore((s) => s.loadTodayDaily);
  const restoreDailyProgressFromSave = usePlayerStore((s) => s.restoreDailyProgressFromSave);

  const [state, dispatch] = React.useReducer(ultimateNavReducer, initialUltimateNavState, (base) => {
    // Test-only: allow Playwright visual snapshot runs to force a specific screen/state.
    // This is used exclusively by `apps/sudoku/e2e/visual/**`.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (!g || g.__VISUAL_TEST__ !== true) return base;
    const override = (g.__VISUAL_ULTIMATE_STATE__ ?? null) as Partial<UltimateNavState> | null;
    if (!override) return base;
    return { ...base, ...override };
  });

  const [nowMs, setNowMs] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  // First-run intro gate. Web reads its flag synchronously so the very first
  // paint is already the intro (no menu flash); native storage is async, so it
  // hydrates in the effect below. shouldShowIntro also keeps the intro out of
  // every e2e/visual harness run (see screens/onboarding/introGate.ts).
  const [introVisible, setIntroVisible] = React.useState<boolean>(() => {
    if (Platform.OS !== 'web') return false;
    return shouldShowIntro({ hasSeenIntro: readOnboardingFlagsWebSync().hasSeenIntro, env: readOnboardingEnv() });
  });
  React.useEffect(() => {
    if (Platform.OS === 'web') return;
    let cancelled = false;
    void (async () => {
      const flags = await readOnboardingFlags();
      if (cancelled) return;
      if (shouldShowIntro({ hasSeenIntro: flags.hasSeenIntro, env: readOnboardingEnv() })) setIntroVisible(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const dismissIntro = React.useCallback(() => {
    setIntroVisible(false);
    // Best-effort persistence (writeOnboardingFlags never throws): if storage is
    // broken the player simply sees the intro again next launch — still skippable.
    void writeOnboardingFlags({ hasSeenIntro: true });
  }, []);

  // Daily is online-only: when the payload fetch fails we must NOT navigate into the game
  // (the store would still hold the previous run's board). Stay put and surface an error.
  const [dailyLoadError, setDailyLoadError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!dailyLoadError) return;
    const t = setTimeout(() => setDailyLoadError(null), 6_000);
    return () => clearTimeout(t);
  }, [dailyLoadError]);

  const dailyReadyOrShowError = React.useCallback((): boolean => {
    if (usePlayerStore.getState().dailyLoad.status === 'ready') {
      setDailyLoadError(null);
      return true;
    }
    setDailyLoadError('Daily puzzle unavailable. Check your connection and try again.');
    return false;
  }, []);

  // Flush save when the app is backgrounded / the tab is closing.
  React.useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (g?.__VISUAL_TEST__ === true) return;

    const flush = () => {
      // Always flush local first.
      void writeLocalSave();
      // Best-effort cloud push/pull if signed-in; not realtime, but good for cross-device resume.
      if (profile?.mode === 'supabase') void syncSignedInSaveSlotsOnce(profile.userId, { force: true });
    };

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') flush();
    });

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onHide = () => flush();
      window.addEventListener('pagehide', onHide);
      window.addEventListener('beforeunload', onHide);
      return () => {
        sub.remove();
        window.removeEventListener('pagehide', onHide);
        window.removeEventListener('beforeunload', onHide);
      };
    }

    return () => sub.remove();
  }, [profile]);

  // Ensure in-progress runs can be resumed by persisting local saves (debounced).
  // This must live at the root so it works for both Free Play and Daily, regardless of which screen is mounted.
  React.useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    // Visual tests seed localStorage directly; don't mutate it during snapshot runs.
    if (g?.__VISUAL_TEST__ === true) return;

    const SAVE_DEBOUNCE_MS = 350;
    let t: ReturnType<typeof setTimeout> | null = null;

    const schedule = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        t = null;
        void writeLocalSave();
      }, SAVE_DEBOUNCE_MS);
    };

    // Save on meaningful state changes. (revision tracks moves/notes/undo/redo; runStatus/timer track pause/resume.)
    const unsubscribe = usePlayerStore.subscribe((next, prev) => {
      if (
        next.mode !== prev.mode ||
        next.dailyDateKey !== prev.dailyDateKey ||
        next.difficulty !== prev.difficulty ||
        next.revision !== prev.revision ||
        next.runStatus !== prev.runStatus ||
        next.runTimer !== prev.runTimer
      ) {
        schedule();
      }
    });

    return () => {
      if (t) clearTimeout(t);
      unsubscribe();
      // Best-effort final flush.
      void writeLocalSave();
    };
  }, []);

  // A session can end while the player is mid-puzzle: they sign out in another tab
  // (broadcast SIGNED_OUT), or a refresh token gets revoked because they signed out
  // on another device. `SIGN_OUT` forces the menu, which would pull the board out
  // from under them mid-move. The puzzle is entirely local and plays fine signed
  // out, so hold the UI reaction while the game screen is up and apply it when they
  // leave — they land on the signed-out menu naturally.
  // (Deliberate sign-out lives on the Profile screen, so this never blocks it.)
  const holdSignOutForRun = state.screen === 'game';

  // Mirror auth state from the real profile into the local UI state machine.
  React.useEffect(() => {
    if (profile?.mode === 'supabase') {
      const username = profile.displayName ?? profile.email ?? 'Account';
      if (!state.isAuthenticated || state.username !== username) {
        dispatch({ type: 'AUTH_SUCCESS', username });
      }
      return;
    }
    if (!state.isAuthenticated) return;
    // Re-runs when `holdSignOutForRun` flips false, so the deferred sign-out lands then.
    if (holdSignOutForRun) return;
    dispatch({ type: 'SIGN_OUT' });
  }, [profile, state.isAuthenticated, state.username, holdSignOutForRun]);

  // Placeholder container: real screens will be introduced in the next todo.
  const devMenuOpen = useDevModeStore((s) => s.open);
  const closeDevMenu = React.useCallback(() => useDevModeStore.getState().setOpen(false), []);

  let content: React.ReactNode = null;
  if (state.screen === 'menu') {
    content = (
      <>
        <UltimateMenuScreen
          profile={profile}
          nowMs={nowMs}
          onShowAuth={() => dispatch({ type: 'SET_AUTH_MODAL_OPEN', open: true })}
          onNavigate={(screen) => dispatch({ type: 'NAVIGATE', screen })}
          onResumeFreePlay={() => dispatch({ type: 'RESUME_FREE_PLAY' })}
          onQuickStartFreePlay={({ variantId, difficulty }) => {
            // Same start path as the FreePlaySetupScreen, just fed by the remembered setup.
            newPuzzle(difficulty, { mode: 'free', variantId, subVariantId: 'classic:9x9' });
            dispatch({ type: 'SELECT_DIFFICULTY', difficulty });
          }}
          onStartDailyToday={async () => {
            await loadTodayDaily();
            if (!dailyReadyOrShowError()) return;
            dispatch({ type: 'START_DAILY' });
          }}
          onResumeDailyFromSave={async () => {
            const saved = await readLocalInProgressSave();
            if (!saved || saved.mode !== 'daily') {
              await loadTodayDaily();
              if (!dailyReadyOrShowError()) return;
              // If we didn't have a specific daily save to restore, ensure the run starts unpaused.
              usePlayerStore.getState().resumeRun();
              dispatch({ type: 'START_DAILY' });
              return;
            }
            await loadDaily(saved.dailyDateKey);
            if (!dailyReadyOrShowError()) return;
            restoreDailyProgressFromSave({
              dailyDateKey: saved.dailyDateKey,
              serializedPuzzle: saved.serializedPuzzle,
              givensMask: saved.givensMask,
              mistakes: saved.mistakes,
              hintsUsedCount: saved.hintsUsedCount,
              hintBreakdown: saved.hintBreakdown ?? {},
              runTimer: saved.runTimer,
              runStatus: saved.runStatus,
              difficulty: saved.difficulty,
              variantId: saved.variantId,
              subVariantId: saved.subVariantId ?? null,
              runId: saved.runId,
              statsStartedCounted: saved.statsStartedCounted,
              zenModeAtStart: saved.zenModeAtStart ?? null,
              revision: saved.revision,
              moves: saved.moves,
              undoStack: saved.undoStack,
              redoStack: saved.redoStack,
            });
            // Restored runs may be paused (common when we save on background). "Resume" should resume.
            // But terminal states (completed/failed) should not auto-resume.
            const status = usePlayerStore.getState().runStatus;
            if (status === 'paused') usePlayerStore.getState().resumeRun();
            dispatch({ type: 'START_DAILY' });
          }}
        />
        <UltimateAuthModal open={state.authModalOpen} onClose={() => dispatch({ type: 'SET_AUTH_MODAL_OPEN', open: false })} />
      </>
    );
  } else if (state.screen === 'difficulty') {
    content = (
      <UltimateFreePlaySetupScreen
        selectedVariant={state.selectedVariant}
        onBack={() => dispatch({ type: 'NAVIGATE', screen: 'variantSelect' })}
        onStart={({ difficulty }) => {
          newPuzzle(difficulty, { mode: 'free', variantId: state.selectedVariant, subVariantId: 'classic:9x9' });
          dispatch({ type: 'SELECT_DIFFICULTY', difficulty });
        }}
      />
    );
  } else if (state.screen === 'variantSelect') {
    content = (
      <UltimateVariantSelectScreen
        onBack={() => dispatch({ type: 'NAVIGATE', screen: 'menu' })}
        onSelectVariant={(variant) => dispatch({ type: 'SELECT_VARIANT', variant })}
      />
    );
  } else if (state.screen === 'game') {
    content = (
      <UltimateGameScreen
        username={state.username}
        gameType={state.gameType}
        onExitToMenu={() => dispatch({ type: 'NAVIGATE', screen: 'menu' })}
        onStartFreePlay={() => dispatch({ type: 'RESUME_FREE_PLAY' })}
      />
    );
  } else if (state.screen === 'dailyChallenges') {
    content = (
      <UltimateDailyChallengesScreen
        username={state.username}
        onBack={() => dispatch({ type: 'NAVIGATE', screen: 'menu' })}
        onPlayDaily={async (dateKey) => {
          const saved = await readLocalInProgressSave();
          const canResumeSaved =
            Boolean(saved) &&
            saved?.mode === 'daily' &&
            saved?.dailyDateKey === dateKey &&
            saved?.runStatus !== 'completed' &&
            saved?.runStatus !== 'failed';

          if (!saved || !canResumeSaved) {
            await loadDaily(dateKey);
            if (!dailyReadyOrShowError()) return;
            dispatch({ type: 'START_DAILY' });
            return;
          }

          await loadDaily(saved.dailyDateKey);
          if (!dailyReadyOrShowError()) return;
          restoreDailyProgressFromSave({
            dailyDateKey: saved.dailyDateKey,
            serializedPuzzle: saved.serializedPuzzle,
            givensMask: saved.givensMask,
            mistakes: saved.mistakes,
            hintsUsedCount: saved.hintsUsedCount,
            hintBreakdown: saved.hintBreakdown ?? {},
            runTimer: saved.runTimer,
            runStatus: saved.runStatus,
            difficulty: saved.difficulty,
            variantId: saved.variantId,
            subVariantId: saved.subVariantId ?? null,
            runId: saved.runId,
            statsStartedCounted: saved.statsStartedCounted,
            zenModeAtStart: saved.zenModeAtStart ?? null,
            revision: saved.revision,
            moves: saved.moves,
            undoStack: saved.undoStack,
            redoStack: saved.redoStack,
          });
          const status = usePlayerStore.getState().runStatus;
          if (status === 'paused') usePlayerStore.getState().resumeRun();
          dispatch({ type: 'START_DAILY' });
        }}
      />
    );
  } else if (state.screen === 'settings') {
    content = <UltimateSettingsScreen onBack={() => dispatch({ type: 'NAVIGATE', screen: 'menu' })} />;
  } else if (state.screen === 'leaderboard') {
    content = <UltimateLeaderboardScreen onBack={() => dispatch({ type: 'NAVIGATE', screen: 'menu' })} />;
  } else if (state.screen === 'stats') {
    content = <UltimateStatsScreen profile={profile} onBack={() => dispatch({ type: 'NAVIGATE', screen: 'menu' })} />;
  } else if (state.screen === 'profile') {
    content = <UltimateProfileScreen profile={profile} onBack={() => dispatch({ type: 'NAVIGATE', screen: 'menu' })} />;
  } else {
    // Remaining screens will be ported next.
    content = (
      <MakeScreen scroll={false} style={{ padding: 0 }}>
        <View style={{ flex: 1, padding: theme.spacing.lg, justifyContent: 'center' }}>
          <MakeText weight="bold" style={{ fontSize: theme.fontSize.xl, marginBottom: theme.spacing.sm }}>
            Ultimate Sudoku
          </MakeText>
          <MakeText tone="muted">Screen not yet ported: {state.screen}</MakeText>
          <View style={{ height: theme.spacing.md }} />
          <MakeText tone="muted">Returning to menu soon…</MakeText>
        </View>
      </MakeScreen>
    );
  }

  // First launch: the intro replaces the menu (never a game screen — starting a
  // game flips `introVisible` off first). Every exit path persists dismissal.
  if (introVisible) {
    content = (
      <OnboardingIntroScreen
        onSkip={dismissIntro}
        onStartFreePlay={(difficulty) => {
          // Exactly the FreePlaySetupScreen start path: seed the puzzle, then
          // dispatch the same reducer action. No new navigation machinery.
          newPuzzle(difficulty, { mode: 'free', variantId: 'classic', subVariantId: 'classic:9x9' });
          dispatch({ type: 'SELECT_DIFFICULTY', difficulty });
          dismissIntro();
        }}
        onStartDaily={async () => {
          // Exactly the menu's daily start path. Daily is online-only: on a
          // failed payload fetch we stay on the intro (still skippable) and the
          // root's existing error toast explains why.
          await loadTodayDaily();
          if (!dailyReadyOrShowError()) return;
          dispatch({ type: 'START_DAILY' });
          dismissIntro();
        }}
      />
    );
  }

  return (
    <>
      {content}
      {dailyLoadError ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: theme.spacing.md,
            right: theme.spacing.md,
            bottom: theme.spacing.lg,
            alignItems: 'center',
            zIndex: 200,
          }}
        >
          <View
            style={{
              backgroundColor: 'rgba(15,23,42,0.92)',
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.15)',
              borderRadius: 12,
              paddingHorizontal: 16,
              paddingVertical: 10,
              maxWidth: 480,
            }}
          >
            <MakeText style={{ color: '#ffffff' }}>{dailyLoadError}</MakeText>
          </View>
        </View>
      ) : null}
      {/* Web-only, and only when the browser says the app is actually installable. */}
      <PwaInstallHint enabled={state.screen === 'menu' && !introVisible} />
      <UltimateDeveloperMenuOverlay open={devMenuOpen} onClose={closeDevMenu} />
    </>
  );
}


