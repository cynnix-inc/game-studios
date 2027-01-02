import React from 'react';
import { AppState, Modal, Platform, View } from 'react-native';

import { getRunTimerElapsedMs, nowUtcDateKey } from '@cynnix-studios/sudoku-core';
import { MakeButton } from '../components/make/MakeButton';
import { MakeCard } from '../components/make/MakeCard';
import { MakeScreen } from '../components/make/MakeScreen';
import { MakeText } from '../components/make/MakeText';
import { useMakeTheme } from '../components/make/MakeThemeProvider';
import { radius, space, type as typeScale } from '../theme/tokens';
import { initialUltimateNavState, ultimateNavReducer, type UltimateNavState } from './navigation/UltimateNavState';
import { countMoves, usePlayerStore } from '../state/usePlayerStore';
import { UltimateAuthModal } from './components/UltimateAuthModal';
import { UltimateFreePlaySetupScreen } from './screens/FreePlaySetupScreen';
import { isSupabaseConfigured } from '../services/backendConfig';
import { activeAccountId } from '../services/accountScope';
import { releaseBoard } from '../services/boardSlots';
import { SaveConflictModal, confirmBoardOpen } from './components/SaveRecovery';
import { UltimateDailyChallengesScreen } from './screens/DailyChallengesScreen';
import { PracticeScreen } from './screens/PracticeScreen';
import { readChallengeDay } from './screens/game/dailyShareText';
import { normalizePlayVariant, type PlayVariant } from './screens/game/variantRules';
import { UltimateGameScreen } from './screens/GameScreen';
import { UltimateLeaderboardScreen } from './screens/LeaderboardScreen';
import { UltimateProfileScreen } from './screens/ProfileScreen';
import { UltimateSettingsScreen } from './screens/SettingsScreen';
import { UltimateStatsScreen } from './screens/StatsScreen';
import { UltimateMenuScreen } from './screens/MenuScreen';
import { shouldClearStoreRunStatsFlag, variantShortLabel } from './screens/menuModel';
import { recordRunAbandoned } from '../services/stats';
import { RecordSaveWarning } from './components/RecordSaveWarning';
import { hasPendingRecords } from '../services/recordRecovery';
import type { LastFreePlaySetup } from '../services/lastFreePlaySetup';
import { loadLocalSave, readLocalInProgressSave, writeLocalSave, type InProgressSaveV1 } from '../services/saves';
import { syncSignedInSaveSlotsOnce } from '../services/cloudSaveSync';
import { useDevModeStore } from '../state/useDevModeStore';
import { isDevToolsAllowed } from '../services/runtimeEnv';
import { UltimateDeveloperMenuOverlay } from './components/UltimateDeveloperMenuOverlay';
import { OnboardingIntroScreen } from './screens/onboarding/OnboardingIntroScreen';
import { readOnboardingEnv, shouldShowIntro } from './screens/onboarding/introGate';
import { readOnboardingFlagsWebSync, writeOnboardingFlags } from './screens/onboarding/onboardingFlags';
import { PwaInstallHint } from './components/pwa/PwaInstallHint';
import { FeedbackHost } from './sendFeedback/FeedbackHost';
import { useFeedback } from './sendFeedback/useFeedback';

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
  const restoreDailyProgressFromSave = usePlayerStore((s) => s.restoreDailyProgressFromSave);

  const [linkedDay] = React.useState(() =>
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? readChallengeDay(window.location.search, nowUtcDateKey(Date.now()))
      : null,
  );
  const [selectedDay, setSelectedDay] = React.useState(linkedDay);
  const [practice, setPractice] = React.useState<PlayVariant | null>(null);
  const [state, dispatch] = React.useReducer(ultimateNavReducer, initialUltimateNavState, (base) => {
    // Test-only: allow Playwright visual snapshot runs to force a specific screen/state.
    // This is used exclusively by `apps/sudoku/e2e/visual/**`.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (!g || g.__VISUAL_TEST__ !== true) return linkedDay ? { ...base, screen: 'dailyChallenges' as const } : base;
    const override = (g.__VISUAL_ULTIMATE_STATE__ ?? null) as Partial<UltimateNavState> | null;
    if (!override) return base;
    return { ...base, ...override };
  });

  const showDay = (screen: 'leaderboard' | 'dailyChallenges', dateKey: string) => {
    setSelectedDay(dateKey);
    dispatch({ type: 'NAVIGATE', screen });
  };
  // Daily and Rankings link to each other. Back returns to whichever opened the screen (rule X1);
  // going to a screen already on the trail cuts the trail there, so Back never loops.
  type DayScreen = 'leaderboard' | 'dailyChallenges';
  const [dayTrail, setDayTrail] = React.useState<DayScreen[]>([]);
  const openLinkedDay = (from: DayScreen, to: DayScreen, dateKey: string) => {
    setDayTrail((trail) => {
      const at = trail.indexOf(to);
      return at >= 0 ? trail.slice(0, at) : [...trail, from];
    });
    showDay(to, dateKey);
  };
  const dayBackTarget = dayTrail[dayTrail.length - 1];
  const dayBackLabel = dayBackTarget === 'leaderboard' ? 'Back to Rankings'
    : dayBackTarget === 'dailyChallenges' ? 'Back to Daily Challenge' : 'Back to Home';
  // Profile opens from Home and from Settings; Back returns to the one that opened it.
  const [profileFromSettings, setProfileFromSettings] = React.useState(false);
  const dayBack = () => {
    setDayTrail((trail) => trail.slice(0, -1));
    dispatch({ type: 'NAVIGATE', screen: dayBackTarget ?? 'menu' });
  };
  // Sign in opens over whatever screen asked for it; Close returns there (rule X1).
  const openSignIn = () => dispatch({ type: 'SET_AUTH_MODAL_OPEN', open: true });

  const [nowMs, setNowMs] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  // The optional guide can be reopened from Settings. The first visit goes straight to Home.
  const [guide, setGuide] = React.useState(() => {
    const env = readOnboardingEnv();
    return env.forceIntro && shouldShowIntro({ env, hasSeenIntro: readOnboardingFlagsWebSync().hasSeenIntro });
  });
  // Closing the guide returns to the screen that opened it (rule X1): Settings, Home, or Home on a
  // first visit. The guide draws over that screen, so the screen underneath is still current.
  const dismissGuide = () => {
    setGuide(false);
    void writeOnboardingFlags({ hasSeenIntro: true });
  };
  const { theme: makeTheme } = useMakeTheme();
  const boardOwner = React.useRef<string | null>(activeAccountId());
  const ownsBoard = () => boardOwner.current === activeAccountId();
  const launchPending = React.useRef(false);
  const launch = async (action: () => Promise<unknown>) => {
    if (launchPending.current) return;
    launchPending.current = true;
    setDailyLoadError(null);
    try {
      await action();
    } catch {
      releaseBoard();
      readFailed();
    } finally {
      launchPending.current = false;
    }
  };

  // Show load and save errors without replacing the player's board.
  const [dailyLoadError, setDailyLoadError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!dailyLoadError) return;
    const t = setTimeout(() => setDailyLoadError(null), 6_000);
    return () => clearTimeout(t);
  }, [dailyLoadError]);

  const [replacement, setReplacement] = React.useState<{
    setup: LastFreePlaySetup;
    saved: Extract<InProgressSaveV1, { mode: 'free' }>;
  } | null>(null);

  type Destination = 'menu' | 'variantSelect' | { rankingDay: string };
  const [exitFailed, setExitFailed] = React.useState<Destination | null>(null);
  const leaving = React.useRef(false);
  const cancelDialog = () => {
    if (replacement && state.screen !== 'game') releaseBoard();
    setExitFailed(null);
    setReplacement(null);
  };
  const readFailed = () => {
    setDailyLoadError('Cannot read saved puzzles. Check your device storage and try again.');
  };

  const startFree = (setup: LastFreePlaySetup) => {
    boardOwner.current = activeAccountId();
    newPuzzle(setup.difficulty, { mode: 'free', variantId: setup.variantId });
    dispatch({ type: 'SELECT_DIFFICULTY', difficulty: setup.difficulty });
  };

  const requestFree = async (setup: LastFreePlaySetup) => {
    const owner = activeAccountId();
    if (!(await confirmBoardOpen('free:' + setup.variantId))) return;
    const saved = await readLocalInProgressSave('free', setup.variantId);
    if (activeAccountId() !== owner) return releaseBoard();
    boardOwner.current = owner;
    if (saved?.mode === 'free') setReplacement({ setup, saved });
    else startFree(setup);
  };

  const replaceFree = () => {
    if (!replacement || !ownsBoard()) return;
    const { setup, saved } = replacement;
    const store = usePlayerStore.getState();
    const alreadyInStore = store.mode === 'free' && store.variantId === setup.variantId &&
      shouldClearStoreRunStatsFlag({
        savedRunId: saved.runId, storeRunId: store.runId,
        storeStatsStartedCounted: store.statsStartedCounted, storeRunStatus: store.runStatus,
      });
    // The store counts a replaced live run. A parked run or one from a previous
    // session only exists on disk, so account for it here once.
    if (saved.statsStartedCounted && !alreadyInStore) {
      void recordRunAbandoned({
        runId: saved.runId,
        mode: 'free', variantId: setup.variantId, subVariantId: saved.subVariantId ?? 'classic:9x9',
        difficulty: saved.difficulty, zen: saved.zenModeAtStart ?? false,
        playTimeMs: getRunTimerElapsedMs(saved.runTimer, Date.now()),
        ...countMoves(saved.moves ?? []),
        mistakesCount: saved.mistakes, hintsUsedCount: saved.hintsUsedCount, hintBreakdown: saved.hintBreakdown,
      });
    }
    setReplacement(null);
    startFree(setup);
  };

  const resumeFree = async (variantId: string) => {
    const owner = activeAccountId();
    if (!(await confirmBoardOpen('free:' + variantId)) || owner !== activeAccountId()) return;
    if (!(await loadLocalSave(variantId).catch(() => false))) {
      releaseBoard();
      setDailyLoadError('Could not reopen this puzzle. Your saved game has been kept.');
      return;
    }
    if (owner !== activeAccountId()) return;
    boardOwner.current = owner;
    usePlayerStore.getState().resumeRun();
    dispatch({ type: 'RESUME_FREE_PLAY' });
  };

  const openDaily = async (dateKey = nowUtcDateKey(Date.now())) => {
    const owner = activeAccountId();
    if (!(await confirmBoardOpen('daily:' + dateKey)) || owner !== activeAccountId()) return false;
    const saved = await readLocalInProgressSave('daily', dateKey);
    if (owner !== activeAccountId()) { releaseBoard(); return false; }
    await loadDaily(dateKey);
    const { dailyLoad, dailyDateKey } = usePlayerStore.getState();
    if (owner !== activeAccountId() || dailyDateKey !== dateKey) { releaseBoard(); return false; }
    boardOwner.current = owner;
    if (dailyLoad.status !== 'ready') {
      releaseBoard();
      setDailyLoadError(dailyLoad.reason === 'invalid_remote_payload'
        ? 'This date has no verified puzzle available. Please try a different day.'
        : 'Daily puzzle unavailable. Check your connection and try again.');
      return false;
    }
    if (saved?.mode === 'daily') {
      restoreDailyProgressFromSave(saved);
      usePlayerStore.getState().resumeRun();
    }
    setDailyLoadError(null);
    dispatch({ type: 'START_DAILY' });
    return true;
  };

  const saveFailed = React.useCallback(() => {
    setDailyLoadError('Could not save this puzzle. Check your device storage and try again.');
  }, []);

  const syncLatest = React.useCallback(() => {
    if (profile?.mode === 'supabase') {
      void syncSignedInSaveSlotsOnce(profile.userId, { force: true }).catch(() => undefined);
    }
  }, [profile]);

  const leaveGame = () => {
    releaseBoard();
    cancelDialog();
    dispatch({ type: 'NAVIGATE', screen: 'menu' });
  };
  const saveAndExit = (next: Destination = 'menu') => {
    if (!ownsBoard()) return leaveGame();
    if (leaving.current) return;
    leaving.current = true;
    const owner = boardOwner.current;
    void writeLocalSave().then(() => {
      if (owner !== activeAccountId()) return;
      releaseBoard();
      cancelDialog();
      if (typeof next === 'string') dispatch({ type: 'NAVIGATE', screen: next });
      else {
        setDayTrail([]);
        showDay('leaderboard', next.rankingDay);
      }
      syncLatest();
    }, () => {
      if (owner === activeAccountId()) setExitFailed(next);
    }).finally(() => { leaving.current = false; });
  };

  // Flush save when the app is backgrounded / the tab is closing.
  React.useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (g?.__VISUAL_TEST__ === true) return;

    const flush = () => {
      // A board left in memory after returning home may belong to a signed-out user.
      if (state.screen === 'game' && ownsBoard()) void writeLocalSave().then(syncLatest, saveFailed);
      else syncLatest();
    };

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') flush();
    });

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onHide = () => flush();
      const onBeforeUnload = (event: BeforeUnloadEvent) => {
        flush();
        if (hasPendingRecords()) {
          event.preventDefault();
          event.returnValue = true;
        }
      };
      window.addEventListener('pagehide', onHide);
      window.addEventListener('beforeunload', onBeforeUnload);
      return () => {
        sub.remove();
        window.removeEventListener('pagehide', onHide);
        window.removeEventListener('beforeunload', onBeforeUnload);
      };
    }

    return () => sub.remove();
  }, [syncLatest, saveFailed, state.screen]);

  // Ensure in-progress runs can be resumed by persisting local saves (debounced).
  React.useEffect(() => {
    if (state.screen !== 'game') return;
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
        if (ownsBoard()) void writeLocalSave().catch(saveFailed);
      }, SAVE_DEBOUNCE_MS);
    };

    // The initial deal or restore happened before the game screen mounted.
    schedule();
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
    };
  }, [saveFailed, state.screen]);

  // A cross-tab account change must never grant another player access to the live board.
  const signedInId = profile?.mode === 'supabase' ? profile.userId : null;
  React.useEffect(() => {
    if ((state.screen === 'game' || replacement) && !ownsBoard()) {
      releaseBoard();
      setReplacement(null);
      setPractice(null);
      setExitFailed(null);
      dispatch({ type: 'NAVIGATE', screen: 'menu' });
      setDailyLoadError('Account changed. Reopen your puzzle from the original account.');
    }
  }, [signedInId, state.screen, replacement]);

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
    dispatch({ type: 'SIGN_OUT' });
  }, [profile, state.isAuthenticated, state.username]);

  const feedbackOpen = useFeedback((s) => s.trail.length > 0);
  const devMenuOpen = useDevModeStore((s) => s.open);
  const closeDevMenu = React.useCallback(() => useDevModeStore.getState().setOpen(false), []);

  let content: React.ReactNode = null;
  if (state.screen === 'menu' || state.screen === 'variantSelect') {
    content = (
      <>
        <UltimateMenuScreen
          key={signedInId ?? 'guest'}
          setupOpen={state.screen === 'variantSelect'}
          setupError={dailyLoadError}
          profile={profile}
          nowMs={nowMs}
          onShowAuth={openSignIn}
          onGuide={() => setGuide(true)}
          onNavigate={(screen) => {
            setSelectedDay(null);
            setDayTrail([]);
            setProfileFromSettings(false);
            dispatch({ type: 'NAVIGATE', screen });
          }}
          onResumeFreePlay={(id) => void launch(() => resumeFree(id))}
          onQuickStartFreePlay={(setup) => void launch(() => requestFree(setup))}
          onStartDailyToday={() => launch(() => openDaily())}
        />
      </>
    );
  } else if (state.screen === 'difficulty') {
    content = (
      <UltimateFreePlaySetupScreen
        selectedVariant={state.selectedVariant}
        // Close dismisses the whole New Game task and returns Home (rule X1).
        onBack={() => dispatch({ type: 'NAVIGATE', screen: 'menu' })}
        error={dailyLoadError}
        onStart={(setup) => void launch(() => requestFree(setup))}
      />
    );
  } else if (state.screen === 'game') {
    content = ownsBoard() && (
      <UltimateGameScreen
        username={state.username}
        gameType={state.gameType}
        blocked={!!replacement || !!exitFailed || practice !== null || feedbackOpen}
        onPractice={() => setPractice(normalizePlayVariant(usePlayerStore.getState().variantId))}
        onSignIn={signedInId ? undefined : openSignIn}
        onViewRankings={(dateKey) => saveAndExit({ rankingDay: dateKey })}
        onExitToMenu={() => saveAndExit()}
        onNewGame={() => saveAndExit('variantSelect')}
        onStartFreePlay={() => saveAndExit('variantSelect')}
      />
    );
  } else if (state.screen === 'dailyChallenges') {
    content = (
      <UltimateDailyChallengesScreen
        key={signedInId ?? 'guest'}
        username={state.username}
        onBack={dayBack}
        backLabel={dayBackLabel}
        initialDateKey={selectedDay}
        onOpenRankings={(dateKey) => openLinkedDay('dailyChallenges', 'leaderboard', dateKey)}
        onPlayDaily={(dateKey) => launch(() => openDaily(dateKey))}
        onSignIn={signedInId ? undefined : (dateKey) => {
          // Signing in remounts this screen (it is keyed by account); keep the same date selected.
          setSelectedDay(dateKey);
          openSignIn();
        }}
      />
    );
  } else if (state.screen === 'settings') {
    content = <UltimateSettingsScreen
      onGuide={() => setGuide(true)}
      onAccount={isSupabaseConfigured() ? () => {
        // Guests sign in over Settings and stay there; signed-in players open their profile.
        if (signedInId) {
          setProfileFromSettings(true);
          dispatch({ type: 'NAVIGATE', screen: 'profile' });
        }
        else openSignIn();
      } : undefined}
      onBack={() => dispatch({ type: 'NAVIGATE', screen: 'menu' })}
      signedIn={!!signedInId}
    />;
  } else if (state.screen === 'leaderboard') {
    content = (
      <UltimateLeaderboardScreen
        initialDateKey={selectedDay}
        onOpenArchive={(dateKey) => openLinkedDay('leaderboard', 'dailyChallenges', dateKey)}
        onBack={dayBack}
        backLabel={dayBackLabel}
      />
    );
  } else if (state.screen === 'stats') {
    content = <UltimateStatsScreen profile={profile} onPractice={() => setPractice('classic')} onBack={() => dispatch({ type: 'NAVIGATE', screen: 'menu' })} />;
  } else if (state.screen === 'profile') {
    content = <UltimateProfileScreen profile={profile}
      backLabel={profileFromSettings ? 'Back to Settings' : 'Back to Home'}
      onBack={() => dispatch({ type: 'NAVIGATE', screen: profileFromSettings ? 'settings' : 'menu' })} />;
  } else {
    // Remaining screens will be ported next.
    content = (
      <MakeScreen scroll={false} style={{ padding: 0 }}>
        <View style={{ flex: 1, padding: space[6], justifyContent: 'center' }}>
          <MakeText style={[typeScale.title2, { marginBottom: space[2] }]}>
            Ultimate Sudoku
          </MakeText>
          <MakeText tone="muted">Screen not yet ported: {state.screen}</MakeText>
          <View style={{ height: space[4] }} />
          <MakeText tone="muted">Returning to menu soon…</MakeText>
        </View>
      </MakeScreen>
    );
  }

  return (
    <>
      {state.screen !== 'game' && !guide ? <RecordSaveWarning /> : null}
      {guide ? (
        <OnboardingIntroScreen onSkip={dismissGuide}
          backLabel={state.screen === 'settings' ? 'Back to Settings' : 'Back to Home'}
          onStartFreePlay={(difficulty) => { dismissGuide(); void launch(() => requestFree({ variantId: 'classic', difficulty })); }}
          onStartDaily={() => { dismissGuide(); return launch(() => openDaily()); }} />
      ) : content}
      <SaveConflictModal />
      <UltimateAuthModal open={state.authModalOpen} onClose={() => dispatch({ type: 'SET_AUTH_MODAL_OPEN', open: false })} />
      {practice ? (
        <Modal visible onRequestClose={() => setPractice(null)} animationType="none">
          <PracticeScreen variant={practice} onClose={() => setPractice(null)}
            backLabel={state.screen === 'game' ? 'Back to game' : 'Back to Progress'} />
        </Modal>
      ) : null}
      {replacement || exitFailed ? (
        <Modal transparent visible animationType="none" onRequestClose={cancelDialog}>
          <View style={{ flex: 1, padding: space[4], backgroundColor: makeTheme.scrim, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: '100%', maxWidth: 420 }}>
              <MakeCard style={{ padding: space[6], gap: space[3], borderRadius: radius.xl }}>
                {replacement ? (
                  <>
                    <MakeText style={typeScale.title3}>Replace your {variantShortLabel(replacement.setup.variantId)} game?</MakeText>
                    <MakeText tone="secondary">Starting a new puzzle will replace this unfinished game. Your other puzzles will stay saved.</MakeText>
                    <MakeButton title="Keep saved game" onPress={cancelDialog} />
                    <MakeButton title="Replace and start" variant="secondary" onPress={replaceFree} />
                  </>
                ) : (
                  <>
                    <MakeText style={typeScale.title3}>Unable to save this game</MakeText>
                    <MakeText tone="secondary">Your device may be out of space. Leaving now will lose any moves since the last save.</MakeText>
                    <MakeButton title="Retry save" onPress={() => saveAndExit(exitFailed ?? 'menu')} />
                    <MakeButton title="Stay in game" variant="secondary" onPress={cancelDialog} />
                    <MakeButton title="Exit without saving" variant="text" onPress={leaveGame} />
                  </>
                )}
              </MakeCard>
            </View>
          </View>
        </Modal>
      ) : null}
      {dailyLoadError && state.screen !== 'variantSelect' && state.screen !== 'difficulty' ? (
        <View
          accessibilityRole="alert"
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: space[4],
            right: space[4],
            bottom: space[6],
            alignItems: 'center',
            zIndex: 200,
          }}
        >
          <View
            style={{
              backgroundColor: makeTheme.inverse.surface,
              borderWidth: 1,
              borderColor: makeTheme.inverse.border,
              borderRadius: radius.md,
              paddingHorizontal: space[4],
              paddingVertical: space[3],
              maxWidth: 480,
            }}
          >
            <MakeText style={[typeScale.callout, { color: makeTheme.inverse.text }]}>{dailyLoadError}</MakeText>
          </View>
        </View>
      ) : null}
      {/* Web-only, and only when the browser says the app is actually installable. */}
      <PwaInstallHint enabled={state.screen === 'menu' && !guide} />
      <UltimateDeveloperMenuOverlay open={devMenuOpen} onClose={closeDevMenu} />
      <FeedbackHost playing={state.screen === 'game'} />
    </>
  );
}
