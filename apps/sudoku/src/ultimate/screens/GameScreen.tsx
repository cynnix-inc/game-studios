import React from 'react';
import { AppState, Platform, ScrollView, useWindowDimensions, View } from 'react-native';
import { UltimateSettingsScreen } from './SettingsScreen';
import {
  Check,
  Eraser,
  House,
  Lightbulb,
  Lock,
  Pencil,
  Play,
  Plus,
  Redo2,
  Repeat,
  RotateCcw,
  Share2,
  Trophy,
  Undo2,
} from 'lucide-react-native';

import { computeScoreMs, getRunTimerElapsedMs, nowUtcDateKey } from '@cynnix-studios/sudoku-core';

import { MakeScreen, screenGutter } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { SudokuGrid } from '../../components/SudokuGrid';
import { hasReadLogicHint, usePlayerStore } from '../../state/usePlayerStore';
import { useSettingsStore } from '../../state/useSettingsStore';
import { size, space } from '../../theme/tokens';
import { formatElapsedSecondsMMSS } from './game/formatTime';
import { resultSummary } from './game/resultSummary';
import {
  CLASSIC_RULE_LINE,
  extraRuleLine,
  normalizePlayVariant,
  parityMarksFor,
  subVariantIdForVariant,
} from './game/variantRules';
import { GridCustomizerModal } from '../components/GridCustomizerModal';
import {
  MISTAKE_DISPLAY_DEFAULT,
  getGridHighlightSettings,
  getGameplaySettings,
  getMistakeDisplay,
  getSettingsToggles,
  getUiSizingSettings,
  setGameplaySettings,
  setSettingsToggles,
} from '../../services/settingsModel';
import { updateLocalSettings } from '../../services/settings';
import { feedbackDigitPlaced, feedbackMistake, feedbackWin } from '../../services/audio';
import { refreshAchievements } from '../../services/achievements';
import { ALL_AWARDS, puzzleFingerprint } from '../../services/achievementsModel';
import { readLockModePreference, writeLockModePreference } from '../../services/lockModePreference';
import { isDevToolsAllowed } from '../../services/runtimeEnv';
import { markDailyCompleted, readDailyCompletionIndex } from '../../services/dailyCompletion';
import {
  createClientSubmissionId,
  enqueuePendingDailySubmission,
  flushPendingDailySubmissions,
  getDailyAroundYou,
  isRankableUtcDate,
  isSupabaseConfigured,
} from '../../services/leaderboard';
import { ensureDefaultLeaderboardName, previewLeaderboardName } from '../../services/leaderboardName';
import { trackEvent } from '../../services/telemetry';
import { zenActiveFor } from '../../services/zenMode';
import { completedGroup, playLayout } from './game/playLayout';
import { PlayPrompt, type PlayMessage } from './game/PlayPrompt';
import { MakeDigitPad } from '../components/MakeDigitPad';
import { sceneArt } from '../components/sceneArt';
import { activeAccountId } from '../../services/accountScope';
import { writeLocalSave } from '../../services/saves';
import { OnboardingCoachTip } from './onboarding/OnboardingCoachTip';
import { VariantRuleCard } from './onboarding/VariantRuleCard';
import { recordPersonalBest, type PersonalBestUpdate } from '../../services/personalBests';
import { RecordSaveWarning, useUnsavedRecords } from '../components/RecordSaveWarning';
import { dailyScoreParts, dailyStatusNote, resultDateLabel } from './game/dailyResultModel';
import { runDailyCompletion, type DailyCompletionOutcome } from './game/dailyCompletionPipeline';
import { resolveDailyRankAfterCompletion } from './game/dailyRankResolution';
import { canCheckSelectedCell } from './game/checkHints';
import { hintCost, toolbarHint } from './game/hintDrawerModel';
import { mistakeDisplayGating, solutionWrongCells } from './game/mistakeDisplayGating';
import { wrongEntryFlashCell } from './game/wrongEntryFlash';
import { announceForScreenReaders, clearBoardAnnouncement, trapFocusWithin } from './game/overlayAccessibility';
import { browserClipboardEnv, copyTextToClipboard } from './game/clipboard';
import { buildDailyShareText } from './game/dailyShareText';
import { computeDailyStreak } from './daily/streakModel';
import { celebrationTimings } from '../motion/celebration';
import { puzzleTitle } from './VariantSelectScreen';
import { FeedbackButton } from '../sendFeedback/FeedbackButton';
import { GameHeader, type HeaderStat } from './game/GameHeader';
import { GameToolbar, ShortcutLine, type PlayTool } from './game/GameToolbar';
import { PlayReadout } from './game/PlayInfo';
import { squareContents } from './game/playInfoModel';
import { GameplayAssists, PauseMenu } from './game/PauseMenu';
import { ResultCard, type ResultAction, type UnlockedAchievement } from './game/ResultCard';

type Digit = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

function capitalizeDifficulty(difficulty: string): string {
  if (!difficulty) return difficulty;
  return difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
}

/** Formats a daily date key ("YYYY-MM-DD") as a short header date, e.g. "Aug 4". */
function formatDailyHeaderDate(dateKey: string | null): string | null {
  if (!dateKey) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return null;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[Number(m[2]) - 1];
  if (!month) return null;
  return `${month} ${Number(m[3])}`;
}

export function UltimateGameScreen({
  gameType,
  blocked,
  onExitToMenu,
  onStartFreePlay,
  onNewGame,
  onPractice,
  onViewRankings,
  onSignIn,
}: {
  /** Kept for API compatibility; the redesigned header no longer shows the player name. */
  username: string;
  gameType: 'classic' | 'daily';
  blocked: boolean;
  onExitToMenu: () => void;
  onPractice: () => void;
  onViewRankings: (dateKey: string) => void;
  /** Guests only: opens Sign in over the result (so the NEXT Daily can be ranked). Undefined when signed in. */
  onSignIn?: () => void;
  /** Checks for a saved Classic game before starting Free Play from a Daily. */
  onStartFreePlay: () => void;
  onNewGame?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const settings = useSettingsStore((s) => s.settings);
  const toggles = settings ? getSettingsToggles(settings) : null;
  const sizing = settings ? getUiSizingSettings(settings) : null;
  const pendingRecords = useUnsavedRecords();
  const layout = playLayout(width, height - (pendingRecords ? 62 : 0), sizing?.gridSizePct, toggles?.compactKeypad);
  // Make-like centering: tablet feels like max-w-xl; desktop feels like max-w-2xl.
  const difficulty = usePlayerStore((s) => s.difficulty);
  const variant = usePlayerStore((s) => normalizePlayVariant(s.variantId));
  const puzzle = usePlayerStore((s) => s.puzzle);
  const solution = usePlayerStore((s) => s.solution);
  const givensMask = usePlayerStore((s) => s.givensMask);
  const notes = usePlayerStore((s) => s.notes);
  const notesMode = usePlayerStore((s) => s.notesMode);
  const selectedIndex = usePlayerStore((s) => s.selectedIndex);
  const mistakes = usePlayerStore((s) => s.mistakes);
  const hintsUsedCount = usePlayerStore((s) => s.hintsUsedCount);
  const hintBreakdown = usePlayerStore((s) => s.hintBreakdown);
  const runTimer = usePlayerStore((s) => s.runTimer);
  const runStatus = usePlayerStore((s) => s.runStatus);
  const completedAtMs = usePlayerStore((s) => s.completedAtMs);
  const completionClientSubmissionId = usePlayerStore((s) => s.completionClientSubmissionId);
  const dailyDateKey = usePlayerStore((s) => s.dailyDateKey);
  const canUndo = usePlayerStore((s) => s.undoStack.length > 0);
  const canRedo = usePlayerStore((s) => s.redoStack.length > 0);
  const zenModeAtStart = usePlayerStore((s) => s.zenModeAtStart);
  const zenModeEnabled = zenActiveFor(gameType === 'daily' ? 'daily' : 'free', zenModeAtStart ?? !!toggles?.zenMode);

  const selectCell = usePlayerStore((s) => s.selectCell);
  const inputDigit = usePlayerStore((s) => s.inputDigit);
  // Sound/haptics for digit entry. Deliberately driven by diffing the store around
  // the call rather than by an effect on `mistakes`/`runStatus`: restoring a saved
  // game sets both from the save file, which would fire a mistake sound on load.
  const [hintLogic, setHintLogic] = React.useState<(PlayMessage & { target?: number | null }) | null>(null);
  const [milestone, setMilestone] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!milestone) return;
    const timer = setTimeout(() => setMilestone(null), 1350);
    return () => clearTimeout(timer);
  }, [milestone]);
  const inputDigitWithFeedback = React.useCallback(
    (d: Digit, meta?: Parameters<typeof inputDigit>[1]) => {
      const before = usePlayerStore.getState();
      inputDigit(d, meta);
      const after = usePlayerStore.getState();
      if (after.mistakes > before.mistakes) feedbackMistake();
      else if (after.runStatus === 'completed' && before.runStatus !== 'completed') feedbackWin();
      else if (after.puzzle !== before.puzzle) feedbackDigitPlaced();
      const coached = hintLogic?.target != null && hintLogic.target === before.selectedIndex &&
        before.puzzle !== after.puzzle && after.puzzle[hintLogic.target] === d;
      setMilestone(after.runStatus === 'running' && after.mistakes === before.mistakes
        ? (coached ? `Nice work · ${hintLogic.title}` : completedGroup(before.puzzle, after.puzzle, before.selectedIndex))
        : null);
    },
    [inputDigit, hintLogic],
  );
  const clearCell = usePlayerStore((s) => s.clearCell);
  const toggleNotesMode = usePlayerStore((s) => s.toggleNotesMode);
  const undo = usePlayerStore((s) => s.undo);
  const redo = usePlayerStore((s) => s.redo);
  const hintRevealCellValue = usePlayerStore((s) => s.hintRevealCellValue);
  const hintShowCandidates = usePlayerStore((s) => s.hintShowCandidates);
  const hintExplainTechnique = usePlayerStore((s) => s.hintExplainTechnique);
  const hintCheckSelectedCell = usePlayerStore((s) => s.hintCheckSelectedCell);
  const hintCheckWholeBoard = usePlayerStore((s) => s.hintCheckWholeBoard);
  const hintHighlightNextMove = usePlayerStore((s) => s.hintHighlightNextMove);
  const wrongEntryFlash = usePlayerStore((s) => s.wrongEntryFlash);
  const clearWrongEntryFlash = usePlayerStore((s) => s.clearWrongEntryFlash);
  const isReplay = usePlayerStore((s) => s.isReplay);
  const newPuzzle = usePlayerStore((s) => s.newPuzzle);
  const pauseRun = usePlayerStore((s) => s.pauseRun);
  const resumeRun = usePlayerStore((s) => s.resumeRun);
  const devForceComplete = usePlayerStore((s) => s.devForceComplete);
  const devForceFail = usePlayerStore((s) => s.devForceFail);

  const [menuOpen, setMenuOpen] = React.useState(false);
  const [gridCustomizerOpen, setGridCustomizerOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [confirmRestart, setConfirmRestart] = React.useState(false);
  const modalOpen = blocked || gridCustomizerOpen || settingsOpen;
  const playArea = React.useRef<View | null>(null);
  // Mirror latest Make: when the app auto-pauses due to background/visibility change,
  // show a dedicated "Welcome Back" overlay that hides the puzzle until the user explicitly resumes.
  const [autoResumeNeeded, setAutoResumeNeeded] = React.useState(false);
  const { theme: makeTheme, reducedMotion } = useMakeTheme();
  const isComplete = runStatus === 'completed';
  const isFailed = runStatus === 'failed';
  const [lockMode, setLockMode] = React.useState(false);
  const [lockedDigit, setLockedDigit] = React.useState<Digit | null>(null);

  // Only persist explicit changes. Mounting a game must not overwrite a saved preference
  // before the asynchronous read finishes.
  const lockChanged = React.useRef(false);
  React.useEffect(() => {
    if ((globalThis as { __VISUAL_TEST__?: boolean }).__VISUAL_TEST__) return;
    void readLockModePreference().then((value) => {
      if (!lockChanged.current && typeof value === 'boolean') setLockMode(value);
    }).catch(() => {});
  }, []);

  function toggleLock() {
    lockChanged.current = true;
    setLockedDigit(null);
    setLockMode(!lockMode);
    void writeLockModePreference(!lockMode).catch(() => {});
  }

  // Track latest runStatus to avoid stale closures in background listeners.
  const runStatusRef = React.useRef(runStatus);
  React.useEffect(() => {
    runStatusRef.current = runStatus;
  }, [runStatus]);

  // Defense in depth: leaving the game screen must never leave the run timer running
  // (time spent on the menu or away would otherwise count as play time).
  React.useEffect(() => {
    return () => {
      if (runStatusRef.current === 'running') pauseRun();
    };
  }, [pauseRun]);

  const [nowMs, setNowMs] = React.useState(() => Date.now());
  React.useLayoutEffect(() => {
    // Freeze at the actual pause time. A late tick can change the summary while TalkBack reads it.
    if (runStatus === 'paused') return;
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [runStatus]);

  // Auto-pause on background / tab hidden (parity with legacy screen).
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') return;
      const status = runStatusRef.current;
      // Only a running run can be auto-paused. A finished or failed run has nothing to pause, and
      // arming the "Welcome Back" overlay for it would cover the fresh run started from Try Again.
      if (status !== 'running') return;
      // Auto-pause: do not show in-game menu; show dedicated overlay instead.
      setMenuOpen(false);
      setAutoResumeNeeded(true);
      pauseRun();
    });
    return () => sub.remove();
  }, [pauseRun]);

  // Make parity: Developer Menu can trigger pause/win/lose via a `devTrigger` CustomEvent on web.
  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!isDevToolsAllowed()) return;
    if (typeof window === 'undefined') return;
    if (typeof sessionStorage === 'undefined') return;

    const handler = (e: Event) => {
      const ce = e as CustomEvent;
      const detail = (typeof ce.detail === 'string' ? ce.detail : null) as 'pause' | 'win' | 'lose' | null;
      const fallback = sessionStorage.getItem('devTrigger');
      const trigger = (detail ?? fallback) as 'pause' | 'win' | 'lose' | null;
      if (trigger === 'pause') pauseRun();
      if (trigger === 'win') devForceComplete();
      if (trigger === 'lose') devForceFail();
      sessionStorage.removeItem('devTrigger');
    };

    window.addEventListener('devTrigger' as never, handler as never);
    return () => window.removeEventListener('devTrigger' as never, handler as never);
  }, [pauseRun, devForceComplete, devForceFail]);

  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (typeof document === 'undefined') return;
    const handler = () => {
      if (!document.hidden) return;
      const status = runStatusRef.current;
      // See the AppState listener above: paused/completed/failed runs must not arm the overlay.
      if (status !== 'running') return;
      setMenuOpen(false);
      setAutoResumeNeeded(true);
      pauseRun();
    };
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }, [pauseRun]);

  // Visual tests: allow deterministic snapshots of the auto-resume overlay without relying on
  // browser visibility APIs (which are not controllable in Playwright reliably).
  React.useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (!g || g.__VISUAL_TEST__ !== true) return;
    if (g.__VISUAL_GAME_AUTO_RESUME_OVERLAY__ !== true) return;
    setMenuOpen(false);
    setAutoResumeNeeded(true);
    pauseRun();
  }, [pauseRun]);

  const rawTimeMs = getRunTimerElapsedMs(runTimer, completedAtMs ?? runTimer.pausedAtMs ?? nowMs);
  const elapsedSeconds = Math.floor(rawTimeMs / 1000);
  const timeLabel = formatElapsedSecondsMMSS(elapsedSeconds);
  const difficultyLabel = capitalizeDifficulty(difficulty);

  // Daily streak shown on the win card. Null until it has actually been read back from the stored
  // completion index — the card shows nothing rather than a number we have not verified. The date it
  // was computed for travels with it, so it can never be shown against a different run.
  const [dailyStreak, setDailyStreak] = React.useState<{ dateKey: string; value: number } | null>(null);

  // Achievements earned by THIS run, shown on the win card. Evaluated once per
  // completion via refreshAchievements (persisted + de-duplicated inside the
  // service, so a badge can only ever be "new" once). Fail-soft: an evaluation
  // failure just means no unlock line — the win card never depends on it.
  const [unlockedNow, setUnlockedNow] = React.useState<readonly UnlockedAchievement[]>([]);
  const [rewardSummary, setRewardSummary] = React.useState<string | null>(null);
  const achievementsEvaluatedRef = React.useRef(false);
  React.useEffect(() => {
    if (!isComplete) {
      achievementsEvaluatedRef.current = false;
      setUnlockedNow([]);
      setRewardSummary(null);
      return;
    }
    if (achievementsEvaluatedRef.current) return;
    achievementsEvaluatedRef.current = true;
    const completed = usePlayerStore.getState();
    const facts = {
      mode: gameType === 'daily' ? ('daily' as const) : ('free' as const),
      variantId: variant,
      difficulty,
      mistakesCount: mistakes,
      hintsUsedCount,
      completedAtMs: completedAtMs ?? nowMs,
      dailyDateKey: gameType === 'daily' ? dailyDateKey : null,
      puzzleKey: puzzleFingerprint({
        variantId: variant, puzzle: completed.puzzle, givensMask: completed.givensMask, killerCages: completed.killerCages,
      }),
      isReplay,
      zen: zenModeEnabled,
      rawTimeMs,
    };
    void refreshAchievements({ runFacts: facts })
      .then((r) => {
        // A quick New Puzzle can finish before storage returns the previous game's awards.
        const current = usePlayerStore.getState();
        if (current.runStatus !== 'completed' || current.runId !== completed.runId ||
            current.completedAtMs !== completedAtMs || current.profile !== completed.profile) return;
        setRewardSummary(r.rewardSummary);
        if (r.newlyUnlocked.length === 0) return;
        const names = r.newlyUnlocked.map((u) => {
          const def = ALL_AWARDS.find((d) => d.id === u.id);
          return { id: u.id, name: def?.name ?? u.id, earnedText: def?.earnedText ?? '' };
        });
        setUnlockedNow(names);
        announceForScreenReaders(
          names.length === 1
            ? `Achievement unlocked: ${names[0]!.name}`
            : `${names.length} achievements unlocked: ${names.map((n) => n.name).join(', ')}`,
        );
      })
      .catch(() => {});
  }, [isComplete, gameType, variant, difficulty, mistakes, hintsUsedCount, completedAtMs, nowMs, dailyDateKey,
    isReplay, rawTimeMs, zenModeEnabled]);
  const [shareCopyState, setShareCopyState] = React.useState<'idle' | 'copied' | 'failed'>('idle');
  const winTimings = celebrationTimings({ reducedMotion });

  const player = usePlayerStore((s) => s.profile);
  const userId = player?.mode === 'supabase' ? player.userId : undefined;
  const owner = userId ? 'account:' + userId : 'guest:' + (player?.mode === 'guest' ? player.guestId : '');
  const [publicName, setPublicName] = React.useState<{ userId: string; day: string; label: string } | null>(null);
  const firstMoves = usePlayerStore((s) => s.undoStack.length < 4);
  React.useEffect(() => {
    if (!userId || gameType !== 'daily' || !dailyDateKey || isComplete || !firstMoves || !isRankableUtcDate(dailyDateKey)) return;
    let active = true;
    void (async () => {
      const index = await readDailyCompletionIndex();
      if (!active || index.byDateKey[dailyDateKey]) return;
      const label = await previewLeaderboardName(userId);
      if (label && active) setPublicName({ userId, day: dailyDateKey, label });
    })().catch(() => undefined);
    return () => { active = false; };
  }, [userId, dailyDateKey, gameType, isComplete, firstMoves]);
  const preview = gameType === 'daily' && firstMoves && publicName && publicName.userId === userId && publicName.day === dailyDateKey
    ? publicName.label : null;
  const [best, setBest] = React.useState<PersonalBestUpdate | null>(null);
  const [dailySubmitOutcome, setDailySubmitOutcome] = React.useState<DailyCompletionOutcome['status'] | null>(null);
  const [rank, setRank] = React.useState<number | null>(null);
  const scoreMs = computeScoreMs({ raw_time_ms: rawTimeMs, mistakes_count: mistakes, hint_breakdown: hintBreakdown });
  const completion = React.useRef<{ id: string; owner: string; attempts: number; pending: boolean } | null>(null);

  React.useEffect(() => {
    if (!isComplete) {
      completion.current = null;
      setBest(null);
      setDailySubmitOutcome(null);
      setDailyStreak(null);
      setRank(null);
      return;
    }
    if ((globalThis as { __VISUAL_TEST__?: boolean }).__VISUAL_TEST__) return;
    if (gameType === 'daily' && (variant !== 'classic' || !dailyDateKey)) return;
    // Store completions have a stable id. Keep the same fallback across storage retries too.
    const id = completionClientSubmissionId ?? completion.current?.id ?? createClientSubmissionId();
    if (completion.current?.id !== id) completion.current = { id, owner, attempts: 0, pending: false };
    const entry = completion.current;
    if (entry.owner !== owner) {
      setRank(null);
      setBest(null);
      setDailyStreak(null);
      setDailySubmitOutcome('unconfirmed');
      return;
    }
    if (entry.pending || entry.attempts >= 3) return;
    entry.pending = true;
    entry.attempts += 1;

    const { profile } = usePlayerStore.getState();
    const samePlayer = () => {
      const active = usePlayerStore.getState().profile;
      return active?.mode === 'supabase' ? 'account:' + active.userId === owner
        : 'guest:' + (active?.mode === 'guest' ? active.guestId : '') === owner;
    };
    const current = () => {
      const state = usePlayerStore.getState();
      return samePlayer() && completion.current === entry && state.runStatus === 'completed' && state.completionClientSubmissionId === completionClientSubmissionId;
    };
    const recordTime = (mode: 'free' | 'daily') => {
      void recordPersonalBest({
        profile, mode, variantId: variant, difficulty, rawTimeMs, completedAtMs,
        clientSubmissionId: completionClientSubmissionId, isReplay,
        zen: mode === 'free' && zenModeEnabled,
      }, (update) => { if (current()) setBest(update); });
    };
    if (gameType === 'classic') {
      recordTime('free');
      return;
    }
    if (!dailyDateKey) return;

    void (async () => {
      const outcome = await runDailyCompletion(
        {
          readDailyCompletionIndex: () => readDailyCompletionIndex(userId ?? null),
          markDailyCompleted: (args) => markDailyCompleted(args, userId ?? null),
          flushPendingDailySubmissions,
          enqueuePendingDailySubmission: (score) => enqueuePendingDailySubmission(score, userId),
          canSubmitNow: () => isSupabaseConfigured() && !!userId && samePlayer(),
        },
        {
          dateKey: dailyDateKey, completedAtMs: completedAtMs ?? nowMs, rawTimeMs, scoreMs,
          mistakesCount: mistakes, hintsUsedCount, clientSubmissionId: id, hintBreakdown,
        },
      );
      if (current()) setDailySubmitOutcome(outcome.status);
      if (outcome.status === 'error') {
        // Storage can be temporarily unavailable. The clock tick retries this id at most twice.
        entry.pending = false;
        return;
      }
      if (outcome.status === 'queued' || outcome.status === 'submitted') recordTime('daily');
      if (outcome.status === 'submitted' && userId && samePlayer()) {
        void ensureDefaultLeaderboardName(userId);
        void resolveDailyRankAfterCompletion(
          {
            fetchOwnRow: () => getDailyAroundYou({ utcDate: dailyDateKey, tab: 'score', window: 0, expectedUserId: userId }),
            track: (event) => samePlayer() ? trackEvent(event) : undefined,
          },
          { status: outcome.status, dateKey: dailyDateKey, clientSubmissionId: id },
        ).then((result) => { if (current()) setRank(result.rank); });
      }

      const todayKey = nowUtcDateKey(Date.now());
      if (dailyDateKey !== todayKey || outcome.status === 'replay') return;
      try {
        const index = await readDailyCompletionIndex(userId ?? null);
        if (current()) setDailyStreak({ dateKey: todayKey, value: computeDailyStreak({ todayKey, byDateKey: index.byDateKey }) });
      } catch {
        // No verified streak is available.
      }
    })();
  }, [completedAtMs, completionClientSubmissionId, dailyDateKey, difficulty, gameType, hintBreakdown,
    hintsUsedCount, isComplete, isReplay, mistakes, nowMs, rawTimeMs, scoreMs, variant, zenModeEnabled, userId, owner]);

  // Shareable daily result. Built from the givens mask only — see dailyShareText.ts: the solution is
  // not an input, so the block cannot leak an answer. Free Play has no shared date to compare, so
  // there is nothing honest to post about it.
  const shareText = React.useMemo(() => {
    if (gameType !== 'daily') return null;
    if (!isComplete) return null;
    if (!dailyDateKey) return null;
    return buildDailyShareText({
      dateKey: dailyDateKey,
      difficultyLabel,
      elapsedMs: rawTimeMs,
      scoreMs,
      replay: isReplay || dailySubmitOutcome === 'replay',
      mistakes,
      hintsUsed: hintsUsedCount,
      givensMask,
    });
  }, [dailyDateKey, dailySubmitOutcome, difficultyLabel, gameType, givensMask, hintsUsedCount,
    isComplete, isReplay, mistakes, rawTimeMs, scoreMs]);

  const onSharePress = React.useCallback(() => {
    if (!shareText) return;
    // Native has no clipboard here (no dependency for it): the button is web-only and the block is
    // rendered for manual selection instead.
    if (Platform.OS !== 'web') return;
    void (async () => {
      const ok = await copyTextToClipboard(shareText, browserClipboardEnv());
      setShareCopyState(ok ? 'copied' : 'failed');
      announceForScreenReaders(ok ? 'Result copied to the clipboard.' : 'Copy was blocked. The result text is shown so it can be selected.');
    })();
  }, [shareText]);

  React.useEffect(() => {
    // A blocked clipboard leaves selectable text. Give the player time to select and copy it.
    if (!isComplete) {
      setShareCopyState('idle');
      return;
    }
    if (shareCopyState !== 'copied') return;
    const t = setTimeout(() => setShareCopyState('idle'), 2500);
    return () => clearTimeout(t);
  }, [isComplete, shareCopyState]);

  const openMenu = React.useCallback(() => {
    setMenuOpen(true);
    setConfirmRestart(false);
    setAutoResumeNeeded(false);
    pauseRun();
  }, [pauseRun]);

  const closeMenu = React.useCallback(() => {
    setMenuOpen(false);
    setConfirmRestart(false);
    setAutoResumeNeeded(false);
    resumeRun();
  }, [resumeRun]);

  const [hintCandidates, setHintCandidates] = React.useState<{ cell: number; candidates: ReadonlySet<number>; untilMs: number } | null>(null);
  const [escalateStep, setEscalateStep] = React.useState<0 | 1 | 2>(0);

  // Wrong-entry flash retirement. The store stamps the flash when a mistake is counted; this
  // effect only retires it when its time is up, passing the flash's own expiry as "now" so a stale
  // timer can never clear a newer flash (see clearWrongEntryFlash). Identical under reduced motion
  // on purpose: the treatment is a steady timed highlight — nothing animates, so there is nothing
  // to reduce.
  React.useEffect(() => {
    if (!wrongEntryFlash) return;
    const delayMs = Math.max(0, wrongEntryFlash.untilMs - Date.now());
    const t = setTimeout(() => clearWrongEntryFlash(wrongEntryFlash.untilMs), delayMs);
    return () => clearTimeout(t);
  }, [clearWrongEntryFlash, wrongEntryFlash]);

  // Escape dismisses restart confirmation first. Auto-pause requires explicit resume.
  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (typeof window === 'undefined') return;
    if (!menuOpen || modalOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (confirmRestart) setConfirmRestart(false);
      else closeMenu();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeMenu, menuOpen, modalOpen, confirmRestart]);


  // Focus handling for the blocking overlays. They are plain absolutely-positioned views rather
  // than modals, so nothing moved keyboard focus into them and Tab kept walking the board behind
  // the scrim. trapFocusWithin moves focus in, keeps Tab inside, and restores it on close (web only).
  const terminalOverlayRef = React.useRef<View | null>(null);
  const menuPanelRef = React.useRef<View | null>(null);

  React.useEffect(() => {
    if (Platform.OS !== 'web' || modalOpen) return;
    if (isComplete || isFailed) return trapFocusWithin(terminalOverlayRef.current);
    if (autoResumeNeeded || menuOpen) {
      clearBoardAnnouncement();
      return trapFocusWithin(menuPanelRef.current, confirmRestart ? undefined : 'pause-resume');
    }
    return undefined;
  }, [isComplete, isFailed, menuOpen, autoResumeNeeded, modalOpen, confirmRestart]);

  // The end of a run is silent for screen readers otherwise: the overlay just appears and further
  // digit input is ignored by the store with no explanation.
  React.useEffect(() => {
    if (isComplete) announceForScreenReaders('Puzzle complete.');
    else if (isFailed) announceForScreenReaders('Game over. You ran out of lives.');
  }, [isComplete, isFailed]);

  const deviceId = usePlayerStore((s) => s.deviceId) ?? 'unknown';
  const gameplay = settings ? getGameplaySettings(settings) : null;
  // Header lives model (mirrors usePlayerStore's getLivesLimit): Zen implies Unlimited; 11 = Unlimited.
  const livesLimit = zenModeEnabled ? 11 : gameplay?.livesLimit ?? 11;
  const livesInfinite = livesLimit === 11;
  const livesRemaining = Math.max(0, livesLimit - mistakes);
  // Name the puzzle in full in the header: two boards that look alike are played under different
  // rules, so "Free Play" alone would leave the player guessing which one they are on.
  const puzzleLabel = puzzleTitle(variant);
  const variantExtraRule = extraRuleLine(variant);
  // Derived from the solution, never stored — see parityMarksFor. Null off Even/Odd.
  const killerCages = usePlayerStore((s) => s.killerCages);
  const killerCageOf = usePlayerStore((s) => s.killerCageOf);
  const parityMarks = React.useMemo(
    () => parityMarksFor(variant, solution as unknown as number[]),
    [variant, solution],
  );
  const headerTitle = gameType === 'daily' ? 'Daily Challenge' : puzzleLabel;
  const headerDate = gameType === 'daily' ? formatDailyHeaderDate(dailyDateKey) : null;
  const headerSubtitle = headerDate ? `${difficultyLabel} · ${headerDate}` : isReplay ? `${difficultyLabel} · Replay` : difficultyLabel;
  // Clear ephemeral hint affordances when selection changes or after a short timeout.
  React.useEffect(() => {
    if (!hintCandidates) return;
    if (selectedIndex == null || hintCandidates.cell !== selectedIndex) {
      setHintCandidates(null);
      return;
    }
    const t = setInterval(() => {
      if (Date.now() >= hintCandidates.untilMs) setHintCandidates(null);
    }, 250);
    return () => clearInterval(t);
  }, [hintCandidates, selectedIndex]);

  // Hints and accumulated steps belong to one position, including its notes.
  React.useEffect(() => {
    setEscalateStep(0);
    setHintLogic(null);
    setHintCandidates(null);
  }, [gameplay?.hintMode, puzzle, notes]);

  const onHintPress = React.useCallback(() => {
    const mode = gameplay?.hintMode ?? 'logic';

    function doDirect() {
      hintRevealCellValue();
      setHintCandidates(null);
      setHintLogic(null);
      setEscalateStep(0);
    }

    /** True when a technique was actually taught (and therefore charged). */
    function doLogic(): boolean {
      const res = hintExplainTechnique();
      if (!res) return false;
      // Logic step doesn't show candidates by default; keep assist cleared.
      setHintCandidates(null);
      if (res.kind === 'unavailable') {
        // No step exists on this board. Say so — nothing was charged for it.
        setHintLogic({ title: res.title, body: res.body });
        return false;
      }
      setHintLogic({
        title: res.title,
        body: res.body,
        prompt: res.prompt,
        step: res,
        target: res.placesDigit ? res.focusCell : null,
      });
      return true;
    }

    function doAssist(): boolean {
      const c = hintShowCandidates();
      if (!c || selectedIndex == null) return false;
      setHintCandidates({ cell: selectedIndex, candidates: c, untilMs: Date.now() + 6000 });
      setHintLogic(null);
      return true;
    }

    if (mode === 'direct') {
      doDirect();
      return;
    }
    if (mode === 'logic') {
      // Logic teaches or explains why it can't. It no longer silently spends an Assist hint on the
      // player's behalf when there is nothing to teach.
      doLogic();
      return;
    }
    if (mode === 'assist') {
      doAssist();
      return;
    }

    // Escalate: logic → candidates → reveal
    if (escalateStep === 0) {
      // An unavailable explanation is free. The next tap explicitly requests Assist.
      doLogic();
      setEscalateStep(1);
      return;
    }
    if (escalateStep === 1) {
      if (doAssist()) setEscalateStep(2);
      return;
    }
    doDirect();
  }, [escalateStep, gameplay, hintExplainTechnique, hintRevealCellValue, hintShowCandidates, selectedIndex]);

  /**
   * One-time helpers from the drawer (owner ruling 2026-08-05: check_selected_cell,
   * check_whole_board, highlight_next_move). Unlike the Hint mode chips above them, these are not
   * modes for the Hint button — pressing one performs the hint once, right now.
   *
   * They act on the live run, and the drawer pauses it, so the drawer is closed (resuming the run)
   * first — the store rightly refuses hint actions while the timer is frozen. Escalate's chain is
   * untouched: these never advance or reset it.
   */
  const runOneShotHint = React.useCallback(
    (kind: 'check_selected_cell' | 'check_whole_board' | 'highlight_next_move') => {
      if (menuOpen || autoResumeNeeded) closeMenu();

      if (kind === 'check_selected_cell') {
        const res = hintCheckSelectedCell();
        if (!res) return;
        setHintCandidates(null);
        setHintLogic({ title: res.title, body: res.body });
        return;
      }

      if (kind === 'check_whole_board') {
        const res = hintCheckWholeBoard();
        if (!res) return;
        setHintCandidates(null);
        setHintLogic({ title: res.title, body: res.body });
        return;
      }

      const res = hintHighlightNextMove();
      if (!res) return;
      if (res.kind === 'highlighted') {
        // The whole difference from the Logic hint: the square is selected, nothing is explained.
        // No overlay — but a screen-reader player must still learn that the selection moved.
        setHintCandidates(null);
        setHintLogic(null);
        if (res.cell !== selectedIndex) setEscalateStep(0);
        announceForScreenReaders('Selected the square where the next move is.');
        return;
      }
      // Honest degradation (nothing was charged): say why there is nothing to point at.
      setHintLogic({ title: res.title, body: res.body });
    },
    [autoResumeNeeded, closeMenu, hintCheckSelectedCell, hintCheckWholeBoard, hintHighlightNextMove, menuOpen, selectedIndex],
  );

  // The per-square check needs one of the player's own entries selected; the drawer row is
  // disabled (not hidden) otherwise, so the requirement is discoverable.
  const checkCellAvailable = canCheckSelectedCell({
    selectedIndex,
    puzzle: puzzle as unknown as number[],
    givensMask,
  });

  // Direct and Assist act on the selected square, so they need one. Logic reads the whole board and
  // selects the square it is talking about itself — requiring a selection first would make the
  // teaching hint the only one you have to set up before you can ask for it.
  const hint = toolbarHint(gameplay?.hintMode ?? 'logic', escalateStep, !!toggles?.autoCandidates);
  const hintDisabled = hint.action !== 'logic' &&
    (selectedIndex == null || givensMask[selectedIndex] || (hint.action === 'assist' && !!puzzle[selectedIndex]));
  const paid = usePlayerStore(hasReadLogicHint);
  const hintLabel = gameType === 'daily' && !(paid && hint.action === 'logic') ? hint.label + ' ' + hint.cost : hint.label;
  const gridHighlights = settings ? getGridHighlightSettings(settings) : null;

  // Mistake display (Settings-screen choice; deliberately NOT a drawer control — checking
  // behaviour is a settings-level decision). Display-only: counting, lives, scoring and telemetry
  // are identical in every mode. Read live from settings so a mid-run change applies immediately.
  // Unloaded settings read as the default, which is today's shipped behaviour ('collision').
  const mistakeDisplay = settings ? getMistakeDisplay(settings) : MISTAKE_DISPLAY_DEFAULT;
  const displayGating = React.useMemo(() => mistakeDisplayGating(mistakeDisplay), [mistakeDisplay]);
  // 'full' mode's persistent wrong set: one pass per board change, then Set lookups per cell —
  // never a per-cell solution comparison on every render. Null in the other two modes.
  const solutionWrong = React.useMemo(
    () =>
      solutionWrongCells({
        gating: displayGating,
        puzzle: puzzle as unknown as number[],
        solution: solution as unknown as number[],
        givensMask,
      }),
    [displayGating, puzzle, solution, givensMask],
  );

  const counts = React.useMemo(() => {
    const values = Array.from({ length: 10 }, () => 0);
    for (const d of puzzle) if (d >= 1 && d <= 9) values[d] = (values[d] ?? 0) + 1;
    return values;
  }, [puzzle]);
  const canErase = selectedIndex != null && !givensMask[selectedIndex] &&
    (!!puzzle[selectedIndex] || !!notes[selectedIndex]?.size);
  const showingHint = hint.action === 'logic' && !!hintLogic?.prompt;
  // Reclaim padding inside the fixed PlayInfo slot on short screens, without shifting the board or keys.
  const tightHint = layout.prompt < 88;
  const narrow = width < 360;
  const showShortcuts = Platform.OS === 'web' && layout.headerInPanel;
  // Six places, always in this order (D3, X7): a tool that can't be used now is drawn inactive
  // where it is, so the others never shift.
  const playTools: PlayTool[] = [
    { id: 'undo', text: 'Undo', icon: Undo2, disabled: !canUndo, onPress: undo },
    { id: 'redo', text: 'Redo', icon: Redo2, disabled: !canRedo, onPress: redo },
    { id: 'erase', text: 'Erase', icon: Eraser, disabled: !canErase, onPress: clearCell },
    { id: 'notes', text: 'Notes', icon: Pencil, label: notesMode ? 'Notes on' : 'Notes off', active: notesMode, toggle: true,
      onPress: toggleNotesMode },
    { id: 'lock', text: 'Lock', icon: Lock, label: lockMode ? 'Lock mode on' : 'Lock mode off', active: lockMode, toggle: true,
      onPress: toggleLock },
    { id: 'hint', text: showingHint ? 'Hide hint' : hintLabel, icon: Lightbulb, disabled: hintDisabled, active: showingHint,
      expanded: hint.action === 'logic' ? showingHint : undefined, onPress: showingHint ? () => setHintLogic(null) : onHintPress },
  ];
  const hideCoach = !!preview || !!hintLogic || !!milestone || !!hintCandidates || lockMode;

  // The selected-square readout under the board. Short-lived news (a finished row, possible digits,
  // Lock mode) takes its right-hand side, so the slot never shows two things.
  const square = squareContents({ selectedIndex, puzzle: puzzle as unknown as number[], givensMask });
  const readoutNews = milestone
    ?? (hintCandidates ? 'Possible: ' + Array.from(hintCandidates.candidates).join(' ') : null)
    ?? (lockMode ? (lockedDigit ? `Lock mode: placing ${lockedDigit}` : 'Lock mode: pick a digit') : null);

  // Header: what is being played, its numbers, and Pause. Zen has no clock and no mistake count.
  const headerStats: HeaderStat[] = zenModeEnabled ? [] : [
    ...(!livesInfinite
      ? [{ value: String(livesRemaining), label: 'Lives', spoken: `Lives: ${livesRemaining} of ${livesLimit} remaining`, heart: true }]
      : mistakeDisplay !== 'finished' ? [{ value: String(mistakes), label: 'Mistakes', spoken: `Mistakes: ${mistakes}` }] : []),
    { value: timeLabel, label: 'Time', spoken: `Time: ${timeLabel}` },
  ];
  const header = (
    <GameHeader
      title={headerTitle}
      subtitle={zenModeEnabled ? 'Zen · ' + headerSubtitle : headerSubtitle}
      stats={headerStats}
      onPause={openMenu}
      narrow={narrow}
    />
  );

  // The autosave is debounced. A quick Play again must persist the terminal
  // position before a new run can take over its slot. Writes are serialized
  // by boardSlots with any earlier save still in flight.
  const boardOwner = React.useRef(activeAccountId());
  const replacingResult = React.useRef(false);
  const [resultSave, setResultSave] = React.useState<'idle' | 'saving' | 'error'>('idle');
  const saveThenPlay = async (play: () => void) => {
    const finished = usePlayerStore.getState();
    if (replacingResult.current || (finished.runStatus !== 'completed' && finished.runStatus !== 'failed')) return;
    if (activeAccountId() !== boardOwner.current) return onExitToMenu();
    replacingResult.current = true;
    setResultSave('saving');
    try {
      await writeLocalSave();
    } catch {
      setResultSave('error');
      replacingResult.current = false;
      return;
    }
    replacingResult.current = false;
    setResultSave('idle');
    if (activeAccountId() !== boardOwner.current || usePlayerStore.getState().runId !== finished.runId) return;
    play();
  };

  const resetRunControls = () => {
    setLockedDigit(null);
    setHintCandidates(null);
    setHintLogic(null);
    setEscalateStep(0);
    setAutoResumeNeeded(false);
  };

  const restartDailyRun = () => {
    resetRunControls();
    usePlayerStore.getState().restartDaily();
  };

  const startNewFreePlayRun = () => {
    resetRunControls();
    if (gameType === 'daily') {
      // Check for a saved game before leaving the Daily.
      onStartFreePlay();
    } else {
      newPuzzle(difficulty, { variantId: variant, subVariantId: subVariantIdForVariant(variant) });
    }
  };

  const tryAgain = () => {
    if (gameType === 'daily') return restartDailyRun();
    resetRunControls();
    usePlayerStore.getState().restartFreePlay();
  };

  const retryDailySave = () => {
    const entry = completion.current;
    if (!entry || entry.pending || entry.owner !== owner) return;
    entry.attempts = 0;
    setDailySubmitOutcome(null);
    setNowMs(Date.now());
  };

  const dailyWin = isComplete && gameType === 'daily' && dailyDateKey;
  const compactWin = height < 740;
  const mainAction = dailyWin ? 'View rankings' : resultSave === 'error' ? 'Retry save' : isFailed ? 'Try Again' : 'Play again';
  const result = isComplete || isFailed ? resultSummary({ isComplete, mistakes, hintsUsedCount, zenModeEnabled, timeLabel }) : null;

  if (settingsOpen) {
    return <UltimateSettingsScreen onBack={() => setSettingsOpen(false)} backLabel="Back to game" signedIn={!!userId} />;
  }

  const paused = menuOpen || autoResumeNeeded;
  const gutter = screenGutter(width);

  let resultCard: React.ReactNode = null;
  if (result) {
    const parts = dailyWin ? dailyScoreParts({ rawTimeMs, scoreMs, mistakes }) : null;
    const streak = isComplete && dailyStreak && dailyStreak.dateKey === dailyDateKey && dailyStreak.value > 0 ? dailyStreak.value : null;
    const bestLine = isComplete && best
      ? (best.kind === 'first' ? 'First recorded time' : 'New personal best') +
        (best.previousMs != null && best.previousMs - best.rawTimeMs >= 100
          ? ' · ' + ((best.previousMs - best.rawTimeMs) / 1000).toFixed(1) + 's faster' : '')
      : null;
    const busy = resultSave === 'saving';
    const actions: ResultAction[] = [];
    if (onNewGame || dailyWin) {
      actions.push({ id: 'new', title: 'New game', icon: Plus, onPress: onNewGame ?? startNewFreePlayRun, disabled: busy });
    }
    if (dailyWin && dailySubmitOutcome === 'error') {
      actions.push({ id: 'retry', title: 'Retry save', icon: RotateCcw, onPress: retryDailySave });
    } else if (dailyWin) {
      actions.push({
        id: 'replay', title: resultSave === 'error' ? 'Retry save' : 'Replay', icon: Repeat,
        disabled: busy || dailySubmitOutcome == null, onPress: () => void saveThenPlay(restartDailyRun),
      });
    }
    if (shareText && Platform.OS === 'web') {
      actions.push({
        id: 'share',
        title: shareCopyState === 'copied' ? 'Copied' : shareCopyState === 'failed' ? 'Copy blocked' : 'Share',
        spoken: shareCopyState === 'copied' ? 'Result copied' : shareCopyState === 'failed' ? 'Copy blocked, select the text below' : 'Share result',
        hint: 'Copies a spoiler-free result without any puzzle digits.',
        icon: shareCopyState === 'copied' ? Check : Share2,
        onPress: onSharePress,
      });
    }
    actions.push({ id: 'home', title: 'Home', icon: House, onPress: onExitToMenu, disabled: busy });

    resultCard = (
      <ResultCard
        failed={isFailed}
        kicker={[gameType === 'daily' ? 'Daily Challenge' : puzzleLabel, dailyWin ? resultDateLabel(dailyWin) : null, difficultyLabel,
          zenModeEnabled && 'Zen'].filter(Boolean).join(' · ')}
        headline={result.headline}
        why={isFailed ? 'Out of lives. Try this puzzle again.' : (
          <>
            <MakeText tone="secondary" accessibilityLabel={`Mistakes: ${mistakes}`}>{result.mistakes}</MakeText>
            {' '}
            <MakeText tone="secondary" accessibilityLabel={`Hints used: ${hintsUsedCount}`}>{result.hints}</MakeText>
          </>
        )}
        compact={compactWin}
        timings={winTimings}
        art={gameType === 'classic' && isComplete && height >= 640 ? sceneArt['first-light'] : null}
        stat={parts
          ? { label: 'Daily score', value: parts.score, spoken: `Score: ${parts.score}` }
          : result.time ? { label: 'Time', value: result.time, spoken: `Time: ${timeLabel}` } : null}
        side={parts
          ? { streak, line: parts.note, spokenLine: parts.spokenNote, extra: bestLine }
          : isFailed ? { streak: null, line: `${result.mistakes} ${result.hints}`, extra: null }
            : { streak: null, line: null, extra: bestLine }}
        warning={<RecordSaveWarning />}
        achievements={isComplete ? unlockedNow : []}
        rewardSummary={isComplete ? rewardSummary : null}
        note={dailyWin ? dailyStatusNote(dailySubmitOutcome, rank, !userId) : null}
        onSignIn={onSignIn}
        saveError={resultSave === 'error' ? 'Could not save this result. Free up storage and try again.' : null}
        primary={{
          title: mainAction,
          icon: dailyWin ? Trophy : isFailed || resultSave === 'error' ? RotateCcw : Play,
          disabled: busy,
          onPress: dailyWin ? () => onViewRankings(dailyWin) : () => void saveThenPlay(isFailed ? tryAgain : startNewFreePlayRun),
        }}
        actions={actions}
        shareText={shareText && (Platform.OS !== 'web' || shareCopyState === 'failed') ? shareText : null}
      />
    );
  }

  return (
    <MakeScreen id="sudoku-play" scroll={false} style={{ padding: 0 }}>
      {result ? (
        <View
          ref={terminalOverlayRef}
          role="dialog"
          aria-modal
          accessibilityViewIsModal
          accessibilityLabel={isComplete ? 'Puzzle complete' : 'Game over'}
          style={{ position: 'absolute', inset: 0, zIndex: 90, backgroundColor: makeTheme.bg }}
        >
          {/* Let the entire result scroll when the player expands awards or enlarges text. */}
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{
              flexGrow: 1, justifyContent: 'center', alignItems: 'center',
              paddingHorizontal: gutter, paddingVertical: compactWin ? space[4] : space[6],
            }}
          >
            {resultCard}
          </ScrollView>
          <FeedbackButton place={isComplete ? 'Puzzle complete' : 'Game over'} style={{ position: 'absolute', top: space[2], right: gutter }} />
        </View>
      ) : null}

      {!layout.headerInPanel ? (
        <View style={{
          display: paused || result ? 'none' : 'flex',
          position: 'absolute', left: 0, right: 0, top: 0, zIndex: 40,
          paddingHorizontal: layout.padding, height: layout.header, justifyContent: 'center',
        }}>
          <View style={{ width: layout.width, alignSelf: 'center' }}>{header}</View>
        </View>
      ) : null}

      <GridCustomizerModal
        open={gridCustomizerOpen}
        onClose={() => setGridCustomizerOpen(false)}
        settings={settings ?? { schemaVersion: 1, kind: 'sudoku_settings', updatedAtMs: 0, updatedByDeviceId: deviceId, extra: {} }}
        deviceId={deviceId}
      />

      {paused && !result ? (
        // Pause replaces the board. TalkBack re-reads all static text on every focus change
        // when this full screen is a dialog. Only the restart confirmation is modal.
        <View ref={menuPanelRef} role={confirmRestart ? 'dialog' : 'region'}
          aria-modal={confirmRestart || undefined} accessibilityViewIsModal={confirmRestart}
          aria-labelledby={confirmRestart ? 'restart-title' : 'pause-title'}
          style={{ position: 'absolute', inset: 0, zIndex: 50, backgroundColor: makeTheme.bg }}>
          <ScrollView key={confirmRestart ? 'restart' : 'pause'}
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: gutter, paddingVertical: space[6] }}>
            <View style={{ width: '100%', maxWidth: size.sheet }}>
              <PauseMenu
                autoResume={autoResumeNeeded}
                confirmRestart={confirmRestart}
                wide={width >= 620}
                title={headerTitle}
                pausedAt={zenModeEnabled ? null : timeLabel}
                details={[
                  { text: zenModeEnabled ? headerSubtitle + ' · Zen' : headerSubtitle, spoken: zenModeEnabled ? headerSubtitle + ', Zen' : headerSubtitle },
                  { text: `${mistakes} ${mistakes === 1 ? 'mistake' : 'mistakes'}`, spoken: `Mistakes: ${mistakes}` },
                  { text: `${hintsUsedCount} ${hintsUsedCount === 1 ? 'hint' : 'hints'}`, spoken: `Hints used: ${hintsUsedCount}` },
                ]}
                rulesTitle={`${puzzleLabel} rules`}
                ruleLines={[
                  CLASSIC_RULE_LINE,
                  ...(variantExtraRule ? [variantExtraRule] : []),
                  ...(Platform.OS === 'web' ? ['N for notes · U to undo · R to redo · Delete to erase · Esc to close a hint or pause'] : []),
                ]}
                assists={!settings || !toggles || !gameplay ? (
                  <MakeText tone="muted" style={{ padding: space[4] }}>Loading settings…</MakeText>
                ) : (
                  <GameplayAssists
                    lockMode={lockMode}
                    onToggleLock={toggleLock}
                    compactKeypad={toggles.compactKeypad}
                    showDigitCounts={toggles.showDigitCounts}
                    autoAdvance={toggles.autoAdvance}
                    onToggle={(key, next) => updateLocalSettings(setSettingsToggles(settings, { [key]: next },
                      { updatedAtMs: Date.now(), updatedByDeviceId: deviceId }))}
                    hintMode={gameplay.hintMode}
                    onHintMode={(hintMode) => updateLocalSettings(setGameplaySettings(settings, { hintMode },
                      { updatedAtMs: Date.now(), updatedByDeviceId: deviceId }))}
                    daily={gameType === 'daily'}
                    helperCost={hintCost}
                    checkCellAvailable={checkCellAvailable}
                    onHelper={runOneShotHint}
                  />
                )}
                warning={<RecordSaveWarning />}
                onResume={closeMenu}
                onSaveHome={onExitToMenu}
                onPractice={onPractice}
                onCustomizeGrid={() => setGridCustomizerOpen(true)}
                onSettings={() => setSettingsOpen(true)}
                onRestart={() => setConfirmRestart(true)}
                onCancelRestart={() => setConfirmRestart(false)}
                onConfirmRestart={() => {
                  setLockedDigit(null);
                  tryAgain();
                  setConfirmRestart(false);
                  setMenuOpen(false);
                }}
              />
            </View>
          </ScrollView>
        </View>
      ) : null}

      <View style={{ flex: 1, paddingTop: layout.header, display: paused || result ? 'none' : 'flex' }}>
        {!paused && !result ? <RecordSaveWarning /> : null}
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            paddingBottom: layout.bottom, alignItems: 'center',
            flexGrow: 1, justifyContent: layout.headerInPanel ? 'center' : 'flex-start',
          }}
        >
          <View ref={playArea} style={{
            width: layout.width, flexDirection: layout.sideBySide ? 'row' : 'column',
            alignItems: 'center', gap: layout.gap,
          }}>
            <View testID="puzzle-board" style={{ width: layout.board, height: layout.board }}>
              <SudokuGrid
                keyboardScope={menuOpen || modalOpen || autoResumeNeeded || isComplete || isFailed ? null : playArea}
                puzzle={puzzle}
                givensMask={givensMask}
                variant={variant}
                parityMarks={parityMarks}
                cages={killerCages}
                cageOf={killerCageOf}
                notes={notes}
                notesMode={notesMode}
                selectedIndex={selectedIndex}
                // Lock mode: picking a digit lights every square that holds it, selection or not.
                focusDigit={lockMode ? lockedDigit : null}
                uiSizing={sizing ?? undefined}
                cellSizePx={variant === 'killer' ? (layout.board - 10) / 9 : layout.cell}
                autoCandidatesEnabled={toggles?.autoCandidates ?? false}
                logicHint={hintLogic?.step}
                hintCandidates={
                  hintCandidates && selectedIndex != null && hintCandidates.cell === selectedIndex ? { cell: hintCandidates.cell, candidates: hintCandidates.candidates } : null
                }
                // Mistake display gates what wrongness is SHOWN (mistakeDisplayGating.ts);
                // counting, lives and scoring are untouched by all three modes.
                showConflicts={displayGating.showConflicts}
                // Wrong-entry flash: paints the cell whose counted mistake just happened via the
                // grid's own error treatment, until the store retires it (~1.5s) or the entry is
                // undone/corrected — whichever comes first. Steady highlight, no animation, so it
                // is identical under reduced motion. Gated off in 'finished' (no ambient
                // wrongness UI) and in 'full' (the same cell is already persistently marked via
                // errorCells — persistent supersedes the flash, explicitly).
                flashCell={
                  displayGating.flashEnabled
                    ? wrongEntryFlashCell({
                        flash: wrongEntryFlash,
                        puzzle: puzzle as unknown as number[],
                        solution: solution as unknown as number[],
                        givensMask,
                      })
                    : null
                }
                // 'full' mode only: every entry that differs from the solution stays marked with
                // the same error treatment until corrected. Null in the other modes.
                errorCells={solutionWrong}
                highlightContrast={gridHighlights?.highlightContrast}
                highlightAssistance={gridHighlights?.highlightAssistance}
                onNavigateCell={(i) => {
                  if (selectedIndex === i) return;
                  setHintCandidates(null);
                  setHintLogic(null);
                  setEscalateStep(0);
                  selectCell(i);
                }}
                onSelectCell={(i) => {
                  if (selectedIndex !== i) {
                    setHintCandidates(null);
                    setHintLogic(null);
                    setEscalateStep(0);
                  }
                  // Lock mode (Make behavior):
                  // - tapping a filled cell locks to that digit
                  // - tapping any editable cell places/toggles the locked digit (notes mode respected)
                  selectCell(i);
                  if (!lockMode) return;

                  const cellValue = puzzle[i] ?? 0;
                  // Critical: tapping a filled cell should NEVER mutate the grid; it only updates the lock selection.
                  // Previously, tapping a user-filled cell would call inputDigit with the same value and toggle/erase it.
                  if (cellValue !== 0) {
                    setLockedDigit(cellValue as Digit);
                    return;
                  }

                  const digitToUse = lockedDigit as Digit | null;
                  if (digitToUse == null) return;
                  if (givensMask[i]) return;
                  if (runStatus === 'completed') return;

                  inputDigitWithFeedback(digitToUse);
                }}
                onDigit={(d, meta) => {
                  if (lockMode) {
                    // In lock mode, digit input chooses the locked digit instead of editing the selected cell.
                    setLockedDigit((prev) => (prev === d ? null : d));
                    return;
                  }
                  inputDigitWithFeedback(d, meta);
                }}
                onClear={clearCell}
                onToggleNotesMode={toggleNotesMode}
                onUndo={undo}
                onRedo={redo}
                onEscape={() => {
                  if (menuOpen) closeMenu();
                  else if (hintLogic) setHintLogic(null);
                  else if (hintCandidates) setHintCandidates(null);
                  else openMenu();
                }}
              />
            </View>
            <View style={{
              width: layout.panel,
              // Desktop: the column runs the board's height, header at its top and shortcuts at its foot.
              minHeight: layout.headerInPanel ? layout.board : undefined,
              justifyContent: layout.headerInPanel ? 'space-between' : 'flex-start',
            }}>
              {layout.headerInPanel ? (
                <View style={{ paddingBottom: space[4], marginBottom: space[4], borderBottomWidth: 1, borderBottomColor: makeTheme.card.border }}>
                  {header}
                </View>
              ) : null}
              {/* PlayInfo: one fixed slot for the readout or the hint card, so the keys never move (X7). */}
              <View testID="play-guidance" style={{ height: layout.prompt, marginBottom: layout.slotGap, overflow: 'hidden' }}>
                {hintLogic ? (
                  <PlayPrompt
                    key={hintLogic.body}
                    message={hintLogic}
                    tight={tightHint}
                    cramped={layout.prompt < 76}
                    dismissLabel="Close hint"
                    dismiss={() => setHintLogic(null)}
                  />
                ) : preview && selectedIndex == null ? (
                  <PlayReadout icon="player" where={preview} what={null} tight={tightHint} />
                ) : (
                  <PlayReadout where={square.where} what={square.what} news={readoutNews} tight={tightHint} />
                )}
                {!hintLogic ? (
                  // First-run tips and a variant's rule reminder lie over the readout until dismissed.
                  <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, maxHeight: '100%' }}>
                    {!milestone && !hintCandidates && !lockMode && !preview ? <VariantRuleCard variant={variant} /> : null}
                    <OnboardingCoachTip anchor="digitPad" hidden={hideCoach} />
                    <OnboardingCoachTip anchor="notes" hidden={hideCoach} />
                    <OnboardingCoachTip anchor="hint" hidden={hideCoach} />
                  </View>
                ) : null}
              </View>

              <View style={{ marginBottom: layout.toolGap }}>
                <GameToolbar tools={playTools} width={layout.panel} height={layout.tools} frozen={isComplete || isFailed} narrow={narrow} />
              </View>
              <MakeDigitPad
                single={layout.single}
                columns={layout.columns}
                width={layout.panel}
                keyHeight={layout.keyHeight}
                gap={layout.single ? 3 : layout.keyGap}
                showCounts={!!toggles?.showDigitCounts}
                lockMode={lockMode}
                lockedDigit={lockedDigit}
                highlightDigits={hintCandidates?.candidates}
                digitCounts={counts}
                selectedCellDigit={selectedIndex != null && !givensMask[selectedIndex] ? puzzle[selectedIndex] : null}
                disabled={isComplete || isFailed || (!lockMode && selectedIndex == null)}
                onDigit={(d) => {
                  if (lockMode) {
                    setLockedDigit((prev) => (prev === d ? null : d));
                    return;
                  }
                  setHintCandidates(null);
                  inputDigitWithFeedback(d);
                }}
              />
              {showShortcuts ? (
                <View style={{ marginTop: space[4] }}>
                  <ShortcutLine hintOpen={!!hintLogic} />
                </View>
              ) : null}
            </View>
          </View>
          {solution.length === 0 ? <MakeText tone="muted">Loading puzzle…</MakeText> : null}
        </ScrollView>
      </View>
    </MakeScreen>
  );
}
