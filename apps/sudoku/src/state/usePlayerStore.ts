import { create } from 'zustand';

import type { PlayerProfile } from '@cynnix-studios/game-foundation';
import {
  cageOfCell,
  createRunTimer,
  computeScoreMs,
  foldMovesToState,
  generateContractGated,
  generateUnique,
  getRunTimerElapsedMs,
  nowUtcDateKey,
  parseGrid,
  pauseRunTimer,
  resumeRunTimer,
  serializeGrid,
  type CellValue,
  type Difficulty,
  type Grid,
  type HintType,
  type RunTimer,
  type KillerCages,
  type SudokuMove,
} from '@cynnix-studios/sudoku-core';

import { findLogicHint, type LogicHintOutcome, type LogicHintUnavailable } from '../ultimate/screens/game/logicHint';
import {
  canCheckSelectedCell,
  checkSelectedCellOutcome,
  checkWholeBoardOutcome,
  type CheckBoardResult,
  type CheckCellResult,
} from '../ultimate/screens/game/checkHints';
import { flashForMistake, isFlashExpired, type WrongEntryFlash } from '../ultimate/screens/game/wrongEntryFlash';
import {
  candidatesForVariantCell,
  generateSudokuXPuzzle,
  generateEvenOddPuzzleForPlay,
  generateWindokuPuzzleForPlay,
  isVariantSolved,
  normalizePlayVariant,
  parityMarksFor,
  subVariantIdForVariant,
  type VariantContext,
} from '../ultimate/screens/game/variantRules';
import { loadDailyByDateKey, type DailyLoadUnavailable } from '../services/daily';
import { writeLastFreePlaySetup } from '../services/lastFreePlaySetup';
import { freePlayPacksService } from '../services/freeplayPacks';
import { getKillerPuzzle } from '../services/killerPacks';
import { activeAccountId } from '../services/accountScope';
import { puzzleFingerprint } from '../services/achievementsModel';
import { hasSolvedFreePlay } from '../services/progression';
import { createClientSubmissionId } from '../services/leaderboard';
import { recordRunAbandoned, recordRunCompleted, recordRunStarted } from '../services/stats';
import { useSettingsStore } from './useSettingsStore';
import { getGameplaySettings, getSettingsToggles } from '../services/settingsModel';
import { zenActiveFor } from '../services/zenMode';
import { trackEvent } from '../services/telemetry';
import { isDevToolsAllowed } from '../services/runtimeEnv';

export type AutoAdvanceDirection = 'forward' | 'backward';

/**
 * What hintHighlightNextMove returns: either the square it selected (and charged for), or the same
 * honest "no step" outcomes the Logic hint uses — which are never charged, because the player
 * received no puzzle information.
 */
export type HighlightNextMoveOutcome = { kind: 'highlighted'; cell: number } | LogicHintUnavailable;

type SudokuState = {
  profile: PlayerProfile | null;
  guestEnabled: boolean;

  deviceId: string | null;
  revision: number;
  moves: SudokuMove[];

  // Input + derived state (Epic 1: notes mode + undo/redo)
  notesMode: boolean;
  notes: Array<Set<number>>;
  undoStack: UndoAction[];
  redoStack: UndoAction[];

  puzzleSyncStatus: 'idle' | 'syncing' | 'ok' | 'error';
  puzzleLastSyncAtMs: number | null;
  puzzleLastSyncError: string | null;

  mode: 'free' | 'daily' | 'journey';
  dailyDateKey: string | null;
  dailyLoad: { status: 'idle' | 'loading' | 'ready' | 'unavailable'; reason?: DailyLoadUnavailable['reason'] };
  dailySource: 'remote' | 'cache' | null;

  // For future variants/subtypes (classic sizes, killer, etc) and stats bucketing.
  variantId: string;
  subVariantId: string | null;
  /**
   * Killer cage layout, null on every other variant.
   *
   * Unlike Even/Odd's parity marks these CANNOT be derived from the solution — the cages are the
   * puzzle — so they are real state and are persisted with the save. A Killer save that lost them
   * would restore as an unplayable board.
   */
  killerCages: KillerCages | null;
  killerCageOf: ReadonlyArray<number> | null;
  runId: string;
  statsStartedCounted: boolean;
  zenModeAtStart: boolean | null;

  difficulty: Difficulty;
  puzzle: Grid;
  solution: Grid;
  givensMask: boolean[];
  selectedIndex: number | null;
  mistakes: number;
  hintsUsedCount: number;
  hintBreakdown: Partial<Record<HintType, number>>;
  runTimer: RunTimer;
  runStatus: 'running' | 'paused' | 'completed' | 'failed';
  /**
   * False only for the placeholder board the store boots with. The unload-time save flush used to
   * persist that placeholder as a real in-progress game, so a player who merely refreshed the menu
   * came back to a phantom "Continue — 42%" card. Every deliberate run start (new puzzle, daily
   * install, save restore) sets this true; getSavePayload refuses to persist while it is false.
   */
  runWasStarted: boolean;
  isReplay: boolean;
  restartFreePlay: () => void;
  completedAtMs: number | null;
  completionClientSubmissionId: string | null;

  /**
   * Transient wrong-entry flash: the cell whose counted mistake just happened, shown with the
   * error treatment for WRONG_ENTRY_FLASH_MS and then retired (see wrongEntryFlash.ts). Stamped
   * only on the live mistake path — never by restore-from-save — and reset by every board install.
   */
  wrongEntryFlash: WrongEntryFlash | null;
  /**
   * Retires the flash once its time is up. Guarded by the flash's own untilMs, so a stale timer
   * from an earlier flash (passing its earlier expiry as nowMs) cannot cut a newer flash short.
   */
  clearWrongEntryFlash: (nowMs?: number) => void;

  setDeviceId: (deviceId: string) => void;
  setProfile: (p: PlayerProfile | null) => void;
  continueAsGuest: () => void;
  newPuzzle: (difficulty?: Difficulty, meta?: {
    variantId?: string; subVariantId?: string | null; mode?: 'free' | 'journey'; zenModeAtStart?: boolean;
  }) => void;
  loadTodayDaily: () => Promise<void>;
  loadDaily: (dateKey: string) => Promise<void>;
  restartDaily: () => void;
  exitDailyToFreePlay: () => void;

  selectCell: (i: number) => void;
  inputDigit: (d: CellValue, opts?: { autoAdvanceDirection?: AutoAdvanceDirection }) => void;
  clearCell: () => void;
  toggleNotesMode: () => void;
  undo: () => void;
  redo: () => void;
  hintRevealCellValue: () => void;
  /**
   * Hint type: show_candidates (Make: Assist)
   * Records a hint in the move log + scoring breakdown, but does not mutate the grid.
   * Returns the candidate set for the currently selected cell (if empty/editable).
   */
  hintShowCandidates: () => ReadonlySet<number> | null;
  /**
   * Hint type: explain_technique (Make: Logic)
   *
   * Finds the next logical step on the CURRENT board, names the technique in plain English and
   * selects the square it applies to. Re-reading a step for the same position is free.
   *
   * When there is no step to teach — the board was broken by a wrong entry, or the next move needs
   * a technique the engine does not implement — the outcome says so and NOTHING is charged: the
   * player gets no puzzle information, so they must not pay a hint penalty for it.
   *
   * Works on every variant this build can play. A Sudoku X step is found by the diagonal-aware
   * solver and charged identically — same `explain_technique` key, same penalty. The uncharged "no
   * step" outcome is simply reached more often on Sudoku X, because fewer techniques read the
   * diagonals; that is stated in the copy rather than priced.
   *
   * Returns null only when the run is not accepting input.
   */
  hintExplainTechnique: () => LogicHintOutcome | null;
  /**
   * Hint type: check_selected_cell (one-time check)
   *
   * Says whether the player's OWN entry in the selected square matches the solution — correct or
   * incorrect, nothing more. It never reveals a value (the returned copy contains no numerals at
   * all; checkHints.ts makes that a testable rule). Requires a filled, non-given selected square;
   * otherwise returns null and charges nothing.
   *
   * Charged flat per use whichever way the answer goes, exactly as the locked scoring table prices
   * it: "this is right" and "this is wrong" are both the information the player asked to buy.
   */
  hintCheckSelectedCell: () => CheckCellResult | null;
  /**
   * Hint type: check_whole_board (one-time check)
   *
   * Reports HOW MANY of the player's entries are wrong — never which ones; that the locations cost
   * extra is the price difference against the per-square check. Charged flat per use, including
   * when the count is zero ("everything you entered is right" is real information, and the engine
   * prices this hint with no conditional on the answer). The one uncharged outcome is
   * `nothing_to_check`: no entries on the board means nothing learned, so nothing charged — the
   * same rule the Logic hint follows when there is no step.
   */
  hintCheckWholeBoard: () => CheckBoardResult | null;
  /**
   * Hint type: highlight_next_move (one-time)
   *
   * Runs the same technique solver the Logic hint uses, then SELECTS the square the next step is
   * about — and says nothing else. No technique name, no explanation: that silence is the entire
   * difference from explain_technique and why the scoring table prices the two differently.
   * When no step exists (broken board, beyond the engine, already solved) or the step's square
   * cannot be pinned down, it degrades exactly like the Logic hint: the honest outcome is returned
   * and nothing is charged. Variant-aware in the same way — on Sudoku X it points at the square the
   * diagonal-aware solver's next step is about.
   */
  hintHighlightNextMove: () => HighlightNextMoveOutcome | null;
  pauseRun: (nowMs?: number) => void;
  resumeRun: (nowMs?: number) => void;
  markCompleted: (args: { clientSubmissionId: string; completedAtMs?: number; nowMs?: number }) => void;
  /**
   * Dev-only helpers for Make parity: allow forcing terminal states for UI testing.
   * These are gated to local+staging and intentionally do not record stats/telemetry.
   */
  devForceComplete: (nowMs?: number) => void;
  devForceFail: (nowMs?: number) => void;

  hydrateFromSave: (
    serializedPuzzle: string,
    serializedSolution: string,
    givensMask: boolean[],
    meta?: {
      deviceId?: string;
      killerCages?: KillerCages;
      isReplay?: boolean;
      revision?: number;
      moves?: SudokuMove[];
      undoStack?: UndoAction[];
      redoStack?: UndoAction[];
      mistakes?: number;
      runTimer?: RunTimer;
      startedAtMs?: number;
      hintsUsedCount?: number;
      hintBreakdown?: Partial<Record<HintType, number>>;
      runStatus?: 'running' | 'paused' | 'completed' | 'failed';
      difficulty?: Difficulty;
      variantId?: string;
      subVariantId?: string | null;
      runId?: string;
      statsStartedCounted?: boolean;
      zenModeAtStart?: boolean | null;
    },
  ) => void;

  restoreDailyProgressFromSave: (args: {
    dailyDateKey: string;
    serializedPuzzle: string;
    givensMask: boolean[];
    mistakes: number;
    hintsUsedCount: number;
    hintBreakdown: Partial<Record<HintType, number>>;
    runTimer: RunTimer;
    runStatus: 'running' | 'paused' | 'completed' | 'failed';
    difficulty?: Difficulty;
    variantId?: string;
    subVariantId?: string | null;
    runId?: string;
    statsStartedCounted?: boolean;
    zenModeAtStart?: boolean | null;
    revision?: number;
    moves?: SudokuMove[];
    undoStack?: UndoAction[];
    redoStack?: UndoAction[];
  }) => void;

  getSavePayload: () => SavePayload | null;
};

/**
 * Fields every save carries regardless of mode.
 *
 * `variantId`/`subVariantId` are the load-bearing ones: without them a Sudoku X save restores as a
 * classic game — same digits, but the diagonals stop being enforced, stop being drawn, and a board
 * that breaks one would win. They were already being written at runtime, but the declared type
 * omitted them, so nothing type-checked that they survived the round trip.
 */
type SavePayloadCommon = {
  v: 1;
  deviceId: string | null;
  revision: number;
  moves: SudokuMove[];
  undoStack: UndoAction[];
  redoStack: UndoAction[];
  serializedPuzzle: string;
  givensMask: boolean[];
  mistakes: number;
  hintsUsedCount: number;
  hintBreakdown: Partial<Record<HintType, number>>;
  runTimer: RunTimer;
  runStatus: 'running' | 'paused' | 'completed' | 'failed';
  difficulty: Difficulty;
  runId: string;
  variantId: string;
  subVariantId: string | null;
  statsStartedCounted: boolean;
  zenModeAtStart: boolean | null;
};

export type SavePayload =
  | (SavePayloadCommon & { mode: 'free'; serializedSolution: string; killerCages?: KillerCages; isReplay?: boolean })
  | (SavePayloadCommon & { mode: 'daily'; dailyDateKey: string });

const GAME_KEY = 'sudoku';

type NoteAction = {
  kind: 'note';
  cell: number;
  digit: number;
  prevHad: boolean;
  nextHad: boolean;
  // Erase groups the remaining digits with the first, keeping the v1 note action readable.
  otherDigits?: number[];
};

export type UndoAction = { kind: 'cell'; cell: number; prev: number; next: number } | NoteAction;

/** One undo step can change several notes, but sync and replay always get one move per digit. */
function applyNoteAction(state: SudokuState, action: NoteAction, direction: 'forward' | 'undo', ts: number) {
  const { notes, moves, deviceId, revision } = state;
  const cell = clampCellIndex(action.cell);
  const adding = direction === 'undo' ? action.prevHad : action.nextHad;
  const nextNotes = notes.slice();
  const nextSet = new Set(notes[cell]);
  const changes: SudokuMove[] = [];
  for (const digit of [clampDigit(action.digit), ...(action.otherDigits ?? [])]) {
    if (adding) nextSet.add(digit);
    else nextSet.delete(digit);
    if (deviceId) {
      changes.push({
        schemaVersion: 1,
        device_id: deviceId,
        rev: revision + changes.length + 1,
        ts,
        kind: adding ? 'note_add' : 'note_remove',
        cell,
        value: digit,
      });
    }
  }
  nextNotes[cell] = nextSet;
  return {
    notes: nextNotes,
    moves: changes.length ? [...moves, ...changes] : moves,
    revision: revision + changes.length,
  };
}

function emptyNotes(): Array<Set<number>> {
  return Array.from({ length: 81 }, () => new Set<number>());
}

function clampCellIndex(i: number): number {
  return Math.max(0, Math.min(80, i));
}

function clampDigit(v: number): number {
  return Math.max(1, Math.min(9, Math.floor(v)));
}

function findNextEditableEmptyCell(args: { start: number; puzzle: Grid; givensMask: boolean[] }): number | null {
  for (let step = 1; step <= 81; step++) {
    const i = (args.start + step) % 81;
    if (args.givensMask[i]) continue;
    if (args.puzzle[i] !== 0) continue;
    return i;
  }
  return null;
}

function findPrevEditableEmptyCell(args: { start: number; puzzle: Grid; givensMask: boolean[] }): number | null {
  for (let step = 1; step <= 81; step++) {
    const i = (args.start - step + 81 * 10) % 81;
    if (args.givensMask[i]) continue;
    if (args.puzzle[i] !== 0) continue;
    return i;
  }
  return null;
}

function newGuestId() {
  return `guest_${Math.random().toString(16).slice(2)}_${Date.now()}`;
}

function newRunId() {
  return `run_v2_${Math.random().toString(16).slice(2)}_${Date.now()}`;
}

export function countMoves(moves: SudokuMove[]) {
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
  return { setCount, clearCount, noteAddCount, noteRemoveCount };
}

/**
 * Monotonic token for daily payload loads.
 *
 * A daily load can stay in flight for a long time (manifest + payload, each retried across two
 * base URLs). Without a token, a slow response that resolves after the player already started a
 * different run would overwrite the live board (moves, timer and undo history included).
 * Every code path that installs a new board bumps this; `loadDaily` bails out when its captured
 * token is no longer current.
 */
let dailyLoadToken = 0;

function beginBoardInstall(): number {
  dailyLoadToken += 1;
  return dailyLoadToken;
}

const initial = (() => {
  // Every generation path enforces a unique solution (the legacy non-unique generate() was removed).
  // Use a deterministic seed so tests and snapshots remain stable.
  try {
    return generateContractGated('skilled', { seed: 1337, maxAttempts: 10 });
  } catch {
    return generateUnique('skilled', { seed: 1337, maxAttempts: 50 });
  }
})();

/**
 * The per-puzzle data the rules functions need beyond the grid. Killer's cages come from state
 * (they are the puzzle); Even/Odd's parity marks are derived where they are used.
 */
function variantCtx(state: Pick<SudokuState, 'variantId' | 'solution' | 'killerCages' | 'killerCageOf'>): VariantContext {
  return {
    cages: state.killerCages,
    cageOf: state.killerCageOf,
    parityMarks: parityMarksFor(normalizePlayVariant(state.variantId), state.solution),
  };
}

// Logic depends on placed values only. Reconstruct each paid position from the
// run's own moves so notes, undo, pausing and reopening a save cannot double-bill it.
export function hasReadLogicHint(state: Pick<SudokuState, 'puzzle' | 'givensMask' | 'moves' | 'hintBreakdown'>): boolean {
  if (!state.hintBreakdown.explain_technique) return false;
  const board = state.puzzle.map((d, i) => state.givensMask[i] ? d : 0);
  for (const move of state.moves) {
    if (move.kind === 'set' && move.cell != null && move.value != null) board[move.cell] = move.value as CellValue;
    if (move.kind === 'clear' && move.cell != null) board[move.cell] = 0;
    if (move.kind === 'hint' && move.hintType === 'explain_technique' && board.every((d, i) => state.puzzle[i] === d)) return true;
  }
  return false;
}

export const usePlayerStore = create<SudokuState>((set, get) => {
  // Device-id initialization may still be in flight when a guest first plays.
  let unloggedHint: { runId: string; position: string } | null = null;

  function zenPreference(): boolean {
    const settings = useSettingsStore.getState().settings;
    return !!settings && !!getSettingsToggles(settings).zenMode;
  }

  function getZenModeEnabled(): boolean {
    const { mode, zenModeAtStart } = get();
    return zenActiveFor(mode, zenModeAtStart ?? zenPreference());
  }

  function getLivesLimit(): number {
    const settings = useSettingsStore.getState().settings;
    if (getZenModeEnabled()) return 11;
    const gameplay = settings ? getGameplaySettings(settings) : null;
    return gameplay?.livesLimit ?? 11;
  }

  function isTerminalStatus(status: SudokuState['runStatus']): boolean {
    return status === 'completed' || status === 'failed';
  }

  function getRunBucketMeta() {
    const s = get();
    return {
      mode: s.mode,
      variantId: s.variantId,
      subVariantId: s.subVariantId,
      difficulty: s.difficulty,
      zen: getZenModeEnabled(),
    } as const;
  }

  function ensureStatsStartedCounted(): void {
    const s = get();
    if (s.statsStartedCounted) return;
    set({ statsStartedCounted: true, zenModeAtStart: getZenModeEnabled() });
    const meta = getRunBucketMeta();
    void recordRunStarted({
      runId: s.runId,
      mode: meta.mode,
      variantId: meta.variantId,
      subVariantId: meta.subVariantId,
      difficulty: meta.difficulty,
      zen: meta.zen,
    });
  }

  function recordAbandonedIfStarted(): void {
    const s = get();
    if (!s.statsStartedCounted) return;
    if (isTerminalStatus(s.runStatus)) return;
    const meta = getRunBucketMeta();
    const elapsedMs = getRunTimerElapsedMs(s.runTimer, Date.now());
    const { setCount, clearCount, noteAddCount, noteRemoveCount } = countMoves(s.moves);
    void recordRunAbandoned({
      runId: s.runId,
      mode: meta.mode,
      variantId: meta.variantId,
      subVariantId: meta.subVariantId,
      difficulty: meta.difficulty,
      zen: meta.zen,
      playTimeMs: elapsedMs,
      setCount,
      clearCount,
      noteAddCount,
      noteRemoveCount,
      mistakesCount: s.mistakes,
      hintsUsedCount: s.hintsUsedCount,
      hintBreakdown: s.hintBreakdown,
    });
    // Telemetry (owner ruling 2026-08-05): a started-but-unfinished run walked away from. Only
    // runs that were actually started count (the statsStartedCounted guard above), so opening and
    // closing an untouched board emits nothing. Flat props only — see trackEventValidation.ts.
    void trackEvent({
      name: 'abandon_puzzle',
      props: {
        mode: meta.mode,
        difficulty: meta.difficulty,
        variant_id: meta.variantId,
        play_time_ms: elapsedMs,
        mistakes_count: s.mistakes,
        hints_used_count: s.hintsUsedCount,
      },
    });
  }

  function installDaily(
    dateKey: string, source: SudokuState['dailySource'], difficulty: Difficulty,
    puzzle: Grid, solution: Grid, isReplay: boolean,
  ) {
    const givensMask = puzzle.map((v) => v !== 0);
    const nowMs = Date.now();
    set({
      mode: 'daily',
      dailyDateKey: dateKey,
      dailyLoad: { status: 'ready' },
      dailySource: source,
      isReplay,
      variantId: 'classic',
      killerCages: null,
      killerCageOf: null,
      subVariantId: 'classic:9x9',
      runId: newRunId(),
      statsStartedCounted: false,
      zenModeAtStart: false,
      revision: 0,
      moves: [],
      notesMode: false,
      notes: emptyNotes(),
      undoStack: [],
      redoStack: [],
      difficulty,
      puzzle,
      solution,
      givensMask,
      selectedIndex: null,
      mistakes: 0,
      hintsUsedCount: 0,
      hintBreakdown: {},
      runTimer: createRunTimer(nowMs),
      runStatus: 'running',
      runWasStarted: true,
      completedAtMs: null,
      completionClientSubmissionId: null,
      wrongEntryFlash: null,
    });

    void trackEvent({ name: 'start_daily', props: { utc_date: dateKey } });
  }

  return {
  profile: null,
  guestEnabled: false,

  deviceId: null,
  revision: 0,
  moves: [],

  notesMode: false,
  notes: emptyNotes(),
  undoStack: [],
  redoStack: [],

  puzzleSyncStatus: 'idle',
  puzzleLastSyncAtMs: null,
  puzzleLastSyncError: null,

  mode: 'free',
  dailyDateKey: null,
  dailyLoad: { status: 'idle' },
  dailySource: null,

  variantId: 'classic',
  killerCages: null,
  killerCageOf: null,
  subVariantId: 'classic:9x9',
  runId: newRunId(),
  statsStartedCounted: false,
  zenModeAtStart: null,

  difficulty: 'skilled',
  puzzle: initial.puzzle,
  solution: initial.solution,
  givensMask: [...initial.givensMask],
  selectedIndex: null,
  mistakes: 0,
  hintsUsedCount: 0,
  hintBreakdown: {},
  runTimer: createRunTimer(Date.now()),
  runStatus: 'running',
  runWasStarted: false,
  isReplay: false,
  completedAtMs: null,
  completionClientSubmissionId: null,
  wrongEntryFlash: null,

  setDeviceId: (deviceId) => set({ deviceId }),
  setProfile: (profile) => {
    const previous = get().profile;
    // A token refresh or new display name must not detach an active game.
    // Guest saves use the device space, even before the guest profile loads.
    const ownerChanged = previous?.mode === 'supabase'
      ? profile?.mode !== 'supabase' || previous.userId !== profile.userId
      : profile?.mode === 'supabase' ||
        (previous?.mode === 'guest' && profile?.mode === 'guest' && previous.guestId !== profile.guestId);
    if (ownerChanged) beginBoardInstall();
    set({
      profile, guestEnabled: profile?.mode === 'guest',
      // Keep the old owner's saved copy. The next owner's newPuzzle must not
      // count the in-memory run as abandoned or write it into their slot.
      ...(ownerChanged ? { statsStartedCounted: false, runWasStarted: false } : {}),
    });
  },

  continueAsGuest: () => get().setProfile({ mode: 'guest', guestId: newGuestId(), displayName: 'Guest' }),

  newPuzzle: (difficulty = get().difficulty, meta) => {
    // Only replacing the same Free Play slot abandons a run. Other boards remain resumable.
    if (get().mode === 'free' && normalizePlayVariant(meta?.variantId ?? get().variantId) === get().variantId) {
      recordAbandonedIfStarted();
    }
    // Invalidate any daily payload still in flight: it must not overwrite this fresh board.
    beginBoardInstall();

    // When the caller does not name a variant, keep the one already being played. This is what
    // "New Game" / "Try Again" inside a run do, and defaulting to classic there would have quietly
    // swapped a Sudoku X player onto a classic board. A classic run stays classic either way.
    const variant = normalizePlayVariant(meta?.variantId ?? get().variantId);

    // Classic draws from the validated free-play packs (with a generator fallback); the variants
    // have no packs, so they generate. Measured per tier: Sudoku X 3-25ms, Windoku 2-32ms median
    // (343ms worst case), Even/Odd 1-10ms median (86ms worst) — which is why this stays synchronous.
    const pick =
      variant === 'sudoku-x'
        ? generateSudokuXPuzzle(difficulty)
        : variant === 'windoku'
          ? generateWindokuPuzzleForPlay(difficulty)
          : variant === 'even-odd'
            ? generateEvenOddPuzzleForPlay(difficulty)
            : // Killer is the one variant that cannot generate on the device fast enough (the
              // hardest tier measured ~13s), so it is served from pre-generated packs.
              variant === 'killer'
              ? getKillerPuzzle(difficulty)
              : freePlayPacksService.getPuzzleSync(difficulty);
    const givensMask = pick.puzzle.map((v) => v !== 0);
    // Narrowed once here rather than at each use: only the Killer selection carries cages.
    const killerPick = variant === 'killer' ? (pick as ReturnType<typeof getKillerPuzzle>) : null;
    const nowMs = Date.now();
    const mode = meta?.mode ?? 'free';
    // The sub-variant always describes the rule actually in play. The nav layer passes a classic
    // default for every variant, so normalising here keeps stats buckets honest.
    const subVariantId = variant !== 'classic' ? subVariantIdForVariant(variant) : meta?.subVariantId ?? 'classic:9x9';
    set({
      mode,
      dailyDateKey: null,
      dailyLoad: { status: 'idle' },
      dailySource: null,
      variantId: variant,
      subVariantId,
      // Cages only exist on Killer; every other board clears them so a previous Killer run cannot
      // leave its layout drawn over the next puzzle.
      // Dealing a board, even a second time, does not prove a previous win.
      isReplay: mode === 'free' && hasSolvedFreePlay(activeAccountId(), puzzleFingerprint({
        variantId: variant, puzzle: pick.puzzle, givensMask, killerCages: killerPick?.cages,
      })),
      killerCages: killerPick?.cages ?? null,
      killerCageOf: killerPick?.cageOf ?? null,
      runId: newRunId(),
      statsStartedCounted: false,
      zenModeAtStart: zenActiveFor(mode, meta?.zenModeAtStart ?? zenPreference()),
      revision: 0,
      moves: [],
      notesMode: false,
      notes: emptyNotes(),
      undoStack: [],
      redoStack: [],
      difficulty,
      puzzle: pick.puzzle as unknown as Grid,
      solution: pick.solution as unknown as Grid,
      givensMask,
      selectedIndex: null,
      mistakes: 0,
      hintsUsedCount: 0,
      hintBreakdown: {},
      runTimer: createRunTimer(nowMs),
      runStatus: 'running',
      runWasStarted: true,
      completedAtMs: null,
      completionClientSubmissionId: null,
      wrongEntryFlash: null,
    });

    // Telemetry (owner ruling 2026-08-05): a Free Play run started. Mirrors start_daily below.
    // Journey mode (should anything ever route it through here) is not Free Play and stays silent.
    // Props are flat string values, which is all trackEventValidation.ts accepts.
    if (mode === 'free') {
      void trackEvent({
        name: 'start_freeplay',
        props: { difficulty, variant_id: variant, sub_variant_id: subVariantId },
      });
      // Fire-and-forget: the home card's quick-start reads this back.
      void writeLastFreePlaySetup({ variantId: variant, difficulty });
    }
  },

  restartFreePlay: () => {
    const s = get();
    if (s.mode !== 'free' || !s.runWasStarted) return;
    recordAbandonedIfStarted();
    const original = s.solution.map((digit, i) => s.givensMask[i] ? digit : 0) as Grid;
    s.hydrateFromSave(serializeGrid(original), serializeGrid(s.solution), s.givensMask, {
      difficulty: s.difficulty, variantId: s.variantId, subVariantId: s.subVariantId,
      killerCages: s.killerCages ?? undefined, isReplay: s.isReplay || s.runStatus === 'completed',
      zenModeAtStart: s.zenModeAtStart,
    });
  },

  loadTodayDaily: async () => {
    const key = nowUtcDateKey(Date.now());
    await get().loadDaily(key);
  },

  loadDaily: async (dateKey) => {
    // Loading a different day parks the previous game, including Free Play.
    const token = beginBoardInstall();
    set({ dailyLoad: { status: 'loading' }, dailySource: null });
    const res = await loadDailyByDateKey(dateKey);
    // A newer load (or a new free-play run) started while this request was in flight: drop the response
    // instead of overwriting whatever board the player is looking at now.
    if (token !== dailyLoadToken) return;
    if (!res.ok) {
      set({ mode: 'daily', dailyDateKey: dateKey, dailyLoad: { status: 'unavailable', reason: res.reason }, dailySource: null });
      return;
    }

    installDaily(
      res.payload.date_key, res.source, res.payload.difficulty,
      res.payload.puzzle as unknown as Grid, res.payload.solution as unknown as Grid, false,
    );
  },

  restartDaily: () => {
    const s = get();
    if (s.mode !== 'daily' || !s.dailyDateKey || s.dailyLoad.status !== 'ready') return;
    // A restarted puzzle must have the very same clues, even offline. The
    // currently installed board was validated when this Daily first opened.
    beginBoardInstall();
    recordAbandonedIfStarted();
    const original = s.solution.map((digit, i) => s.givensMask[i] ? digit : 0) as Grid;
    installDaily(s.dailyDateKey, s.dailySource, s.difficulty, original, s.solution, s.isReplay || s.runStatus === 'completed');
  },

  exitDailyToFreePlay: () => set({ mode: 'free', dailyDateKey: null, dailyLoad: { status: 'idle' }, dailySource: null }),

  selectCell: (i) => set({ selectedIndex: i }),

  inputDigit: (d, opts) => {
    const { selectedIndex, puzzle, givensMask, solution, mistakes, deviceId, revision, moves, notesMode, notes, undoStack, runStatus } = get();
    // Board mutation is only allowed while the run is actively running (blocks paused runs too:
    // the timer is frozen while paused, so accepting input would enable frozen-timer solving).
    if (runStatus !== 'running') return;
    if (selectedIndex == null) return;
    if (givensMask[selectedIndex]) return;

    const cell = clampCellIndex(selectedIndex);
    const digit = clampDigit(d);
    const ts = Date.now();

    // Notes mode: toggle note for this cell without changing puzzle value.
    if (notesMode) {
      ensureStatsStartedCounted();
      const prevHad = notes[cell]?.has(digit) ?? false;
      const action: NoteAction = { kind: 'note', cell, digit, prevHad, nextHad: !prevHad };
      set({
        ...applyNoteAction(get(), action, 'forward', ts),
        undoStack: [...undoStack, action],
        redoStack: [],
      });
      return;
    }

    // Value mode: set cell value and (if incorrect) increment mistakes.
    ensureStatsStartedCounted();
    const prev = puzzle[cell] ?? 0;
    // Make parity: tapping the same digit again clears the cell (no separate Clear button in the design).
    if (prev === digit) {
      get().clearCell();
      return;
    }
    const nextPuzzle = puzzle.slice() as number[];
    nextPuzzle[cell] = digit;
    const correct = solution[cell] === digit;
    const settings = useSettingsStore.getState().settings;
    const toggles = settings ? getSettingsToggles(settings) : null;
    const autoAdvanceEnabled = !!toggles?.autoAdvance;
    const countsMistake = !correct;
    const livesLimit = getLivesLimit();
    const livesInfinite = livesLimit === 11;
    const nextMistakes = countsMistake ? mistakes + 1 : mistakes;
    const direction: AutoAdvanceDirection = opts?.autoAdvanceDirection ?? 'forward';
    const nextSelected =
      autoAdvanceEnabled && !notesMode
        ? direction === 'backward'
          ? findPrevEditableEmptyCell({ start: cell, puzzle: nextPuzzle as unknown as Grid, givensMask })
          : findNextEditableEmptyCell({ start: cell, puzzle: nextPuzzle as unknown as Grid, givensMask })
        : null;

    const nextMoves: SudokuMove[] = deviceId
      ? [
          ...moves,
          { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'set', cell, value: digit },
          ...(countsMistake ? [{ schemaVersion: 1, device_id: deviceId, rev: revision + 2, ts, kind: 'mistake' } as const] : []),
        ]
      : moves;

    set({
      puzzle: nextPuzzle as unknown as Grid,
      mistakes: nextMistakes,
      revision: deviceId ? revision + (countsMistake ? 2 : 1) : revision,
      moves: nextMoves,
      undoStack: [...undoStack, { kind: 'cell', cell, prev, next: digit }],
      redoStack: [],
      ...(nextSelected != null ? { selectedIndex: nextSelected } : {}),
      // Wrong-entry flash: stamp the cell whose mistake was just counted so the board can show
      // WHICH entry cost the life (or, in Zen / unlimited lives, which entry the mistake sound was
      // about — Zen keeps the sound and the conflict reds, so it keeps this too). Only the live
      // mistake path stamps it; saves restore mistakes without ever re-firing the flash.
      ...(countsMistake ? { wrongEntryFlash: flashForMistake(cell, ts) } : {}),
    });

    // Lives: if enabled and we just spent the last life, end the run.
    // Make: "Lives limit how many wrong entries you can make. Set to 11 for Unlimited."
    if (!livesInfinite && countsMistake && nextMistakes >= livesLimit) {
      const s = get();
      const tsFail = Date.now();
      // Record failure as an "abandoned" run in stats (started but not finished).
      const meta = getRunBucketMeta();
      const elapsedMs = getRunTimerElapsedMs(s.runTimer, tsFail);
      const { setCount, clearCount, noteAddCount, noteRemoveCount } = countMoves(s.moves);
      void recordRunAbandoned({
        runId: s.runId,
        mode: meta.mode,
        variantId: meta.variantId,
        subVariantId: meta.subVariantId,
        difficulty: meta.difficulty,
        zen: meta.zen,
        playTimeMs: elapsedMs,
        setCount,
        clearCount,
        noteAddCount,
        noteRemoveCount,
        mistakesCount: s.mistakes,
        hintsUsedCount: s.hintsUsedCount,
        hintBreakdown: s.hintBreakdown,
      });
      set({
        runTimer: pauseRunTimer(s.runTimer, tsFail),
        runStatus: 'failed',
        selectedIndex: s.selectedIndex,
        revision: deviceId ? s.revision + 1 : s.revision,
        moves: deviceId ? [...s.moves, {
          schemaVersion: 1, device_id: deviceId, rev: s.revision + 1, ts: tsFail, kind: 'fail',
        }] : s.moves,
      });
      return;
    }

    // Make parity: mark completion as soon as the board is finished.
    // (Unlocks victory UI + daily submission flows.)
    // Variant-aware: Sudoku X checks both diagonals too, so a full board that breaks a diagonal
    // cannot claim a win.
    const solved = isVariantSolved({ variant: normalizePlayVariant(get().variantId), puzzle: nextPuzzle, solution, ctx: variantCtx(get()) });
    if (solved) {
      get().markCompleted({ clientSubmissionId: createClientSubmissionId(), completedAtMs: ts, nowMs: ts });
    }
  },

  clearCell: () => {
    const { selectedIndex, puzzle, givensMask, deviceId, revision, moves, undoStack, runStatus, notes } = get();
    if (runStatus !== 'running') return;
    if (selectedIndex == null) return;
    if (givensMask[selectedIndex]) return;
    const cell = clampCellIndex(selectedIndex);
    const prev = puzzle[cell] ?? 0;
    if (prev === 0) {
      const [digit, ...otherDigits] = notes[cell] ?? [];
      if (digit == null) return;
      ensureStatsStartedCounted();
      const action: NoteAction = { kind: 'note', cell, digit, prevHad: true, nextHad: false };
      if (otherDigits.length) action.otherDigits = otherDigits;
      set({
        ...applyNoteAction(get(), action, 'forward', Date.now()),
        undoStack: [...undoStack, action],
        redoStack: [],
      });
      return;
    }
    ensureStatsStartedCounted();
    const next = puzzle.slice() as number[];
    next[cell] = 0;
    const ts = Date.now();
    const nextMoves: SudokuMove[] = deviceId
      ? [...moves, { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'clear', cell }]
      : moves;
    set({
      puzzle: next as unknown as Grid,
      revision: deviceId ? revision + 1 : revision,
      moves: nextMoves,
      undoStack: [...undoStack, { kind: 'cell', cell, prev, next: 0 }],
      redoStack: [],
    });
  },

  toggleNotesMode: () => {
    const { runStatus } = get();
    if (isTerminalStatus(runStatus)) return;
    set((s) => ({ notesMode: !s.notesMode }));
  },

  undo: () => {
    const { undoStack, redoStack, deviceId, revision, moves, puzzle, runStatus } = get();
    if (runStatus !== 'running') return;
    const last = undoStack[undoStack.length - 1];
    if (!last) return;

    const remainingUndo = undoStack.slice(0, -1);
    const ts = Date.now();

    if (last.kind === 'cell') {
      const cell = clampCellIndex(last.cell);
      const prevValue = last.prev;
      const nextPuzzle = puzzle.slice() as number[];
      nextPuzzle[cell] = prevValue;

      const nextMoves: SudokuMove[] = deviceId
        ? [
            ...moves,
            prevValue === 0
              ? { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'clear', cell }
              : { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'set', cell, value: prevValue },
          ]
        : moves;

      set({
        puzzle: nextPuzzle as unknown as Grid,
        moves: nextMoves,
        revision: deviceId ? revision + 1 : revision,
        undoStack: remainingUndo,
        redoStack: [...redoStack, last],
      });
      return;
    }

    set({
      ...applyNoteAction(get(), last, 'undo', ts),
      undoStack: remainingUndo,
      redoStack: [...redoStack, last],
    });
  },

  redo: () => {
    const { undoStack, redoStack, deviceId, revision, moves, puzzle, runStatus } = get();
    if (runStatus !== 'running') return;
    const last = redoStack[redoStack.length - 1];
    if (!last) return;

    const remainingRedo = redoStack.slice(0, -1);
    const ts = Date.now();

    if (last.kind === 'cell') {
      const cell = clampCellIndex(last.cell);
      const nextValue = last.next;
      const nextPuzzle = puzzle.slice() as number[];
      nextPuzzle[cell] = nextValue;

      const nextMoves: SudokuMove[] = deviceId
        ? [
            ...moves,
            nextValue === 0
              ? { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'clear', cell }
              : { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'set', cell, value: nextValue },
          ]
        : moves;

      set({
        puzzle: nextPuzzle as unknown as Grid,
        moves: nextMoves,
        revision: deviceId ? revision + 1 : revision,
        undoStack: [...undoStack, last],
        redoStack: remainingRedo,
      });
      return;
    }

    set({
      ...applyNoteAction(get(), last, 'forward', ts),
      undoStack: [...undoStack, last],
      redoStack: remainingRedo,
    });
  },

  hintRevealCellValue: () => {
    const { selectedIndex, puzzle, givensMask, solution, hintBreakdown, hintsUsedCount, deviceId, revision, moves, runStatus, undoStack } = get();
    if (runStatus !== 'running') return;
    if (selectedIndex == null) return;
    if (givensMask[selectedIndex]) return;
    ensureStatsStartedCounted();

    const correctValue = solution[selectedIndex];
    if (correctValue == null) return;
    if (correctValue === 0) return;

    // If already correct, don't count the hint again.
    const existingValue = puzzle[selectedIndex];
    if (existingValue != null && existingValue === correctValue) return;

    const next = puzzle.slice() as number[];
    next[selectedIndex] = correctValue;

    const nextBreakdown: Partial<Record<HintType, number>> = { ...hintBreakdown };
    nextBreakdown.reveal_cell_value = (nextBreakdown.reveal_cell_value ?? 0) + 1;

    const ts = Date.now();
    const nextMoves: SudokuMove[] = deviceId
      ? [
          ...moves,
          { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'set', cell: selectedIndex, value: correctValue },
          { schemaVersion: 1, device_id: deviceId, rev: revision + 2, ts, kind: 'hint', hintType: 'reveal_cell_value' },
        ]
      : moves;

    set({
      puzzle: next as unknown as Grid,
      hintsUsedCount: hintsUsedCount + 1,
      hintBreakdown: nextBreakdown,
      revision: deviceId ? revision + 2 : revision,
      moves: nextMoves,
      // A revealed digit is a first-class board mutation: it must be undoable, and it must invalidate
      // the redo stack. Otherwise a stale redo overwrites the revealed digit (the player already paid
      // the hint penalty for it) and an undo wipes it while the penalty stays on the score.
      undoStack: [...undoStack, { kind: 'cell', cell: selectedIndex, prev: existingValue ?? 0, next: correctValue }],
      redoStack: [],
    });

    const solved = isVariantSolved({ variant: normalizePlayVariant(get().variantId), puzzle: next, solution, ctx: variantCtx(get()) });
    if (solved) {
      get().markCompleted({ clientSubmissionId: createClientSubmissionId(), completedAtMs: ts, nowMs: ts });
    }

    void trackEvent({ name: 'hint_used', props: { type: 'reveal_cell_value' } });
  },

  hintShowCandidates: () => {
    const { selectedIndex, puzzle, givensMask, hintBreakdown, hintsUsedCount, deviceId, revision, moves, runStatus, variantId } = get();
    if (runStatus !== 'running') return null;
    if (selectedIndex == null) return null;
    if (givensMask[selectedIndex]) return null;
    if ((puzzle[selectedIndex] ?? 0) !== 0) return null;
    // Variant-aware: on a Sudoku X board the classic candidate set would offer digits the diagonals
    // forbid — a hint the player pays a score penalty for that then walks them into a mistake.
    const candidates = new Set<number>(
      candidatesForVariantCell(normalizePlayVariant(variantId), puzzle as unknown as number[], selectedIndex, variantCtx(get())),
    );
    if (candidates.size === 0) return null;
    const settings = useSettingsStore.getState().settings;
    // Highlighting candidates already visible on the board is free.
    if (settings && getSettingsToggles(settings).autoCandidates) return candidates;
    ensureStatsStartedCounted();

    const nextBreakdown: Partial<Record<HintType, number>> = { ...hintBreakdown };
    nextBreakdown.show_candidates = (nextBreakdown.show_candidates ?? 0) + 1;

    const ts = Date.now();
    const nextMoves: SudokuMove[] = deviceId
      ? [...moves, { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'hint', hintType: 'show_candidates' }]
      : moves;

    set({
      hintsUsedCount: hintsUsedCount + 1,
      hintBreakdown: nextBreakdown,
      revision: deviceId ? revision + 1 : revision,
      moves: nextMoves,
    });

    void trackEvent({ name: 'hint_used', props: { type: 'show_candidates' } });
    return candidates;
  },

  hintExplainTechnique: () => {
    const { puzzle, hintBreakdown, hintsUsedCount, deviceId, revision, moves, runStatus, variantId } = get();
    if (runStatus !== 'running') return null;
    // The technique solver decides what the next step is, from the board as it stands. It refuses
    // to answer once the player's own entries have made the board unsolvable, which is exactly the
    // case we must report honestly instead of inventing a step.
    //
    // The variant chooses which solver reads the board. Sudoku X used to be refused outright here
    // because the solver could not see the diagonals; it now rates over all 29 houses, so an X run
    // gets the real hint on exactly the terms a classic run does — same charge, same key, same
    // move-log entry. What is still different is how OFTEN the honest "beyond what this trainer
    // knows" answer comes back on X, and that answer costs nothing (see below).
    const outcome = findLogicHint({
      puzzle: puzzle as unknown as number[],
      variant: normalizePlayVariant(variantId),
      ctx: variantCtx(get()),
      solution: get().solution,
    });

    // Nothing was taught, so nothing is charged and no move-log hint entry is written.
    if (outcome.kind !== 'step') return outcome;
    const { runId } = get();
    if (hasReadLogicHint(get()) ||
        (hintBreakdown.explain_technique && unloggedHint?.runId === runId && unloggedHint.position === serializeGrid(puzzle))) {
      if (outcome.focusCell != null) set({ selectedIndex: outcome.focusCell });
      return outcome;
    }
    if (!deviceId) unloggedHint = { runId, position: serializeGrid(puzzle) };
    ensureStatsStartedCounted();

    const nextBreakdown: Partial<Record<HintType, number>> = { ...hintBreakdown };
    nextBreakdown.explain_technique = (nextBreakdown.explain_technique ?? 0) + 1;

    const ts = Date.now();
    const nextMoves: SudokuMove[] = deviceId
      ? [...moves, { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'hint', hintType: 'explain_technique' }]
      : moves;

    // Logic is the "teach me" hint and is priced far below Direct (explain_technique vs
    // reveal_cell_value). It points at the reasoning and never states the placement: naming the
    // digit here would sell a Direct reveal at a fraction of its score penalty, and the ranked
    // daily leaderboard compares both strategies against each other. `findLogicHint` strips the
    // digits out of any step that places one.
    set({
      ...(outcome.focusCell != null ? { selectedIndex: outcome.focusCell } : {}),
      hintsUsedCount: hintsUsedCount + 1,
      hintBreakdown: nextBreakdown,
      revision: deviceId ? revision + 1 : revision,
      moves: nextMoves,
    });

    void trackEvent({ name: 'hint_used', props: { type: 'explain_technique' } });
    return outcome;
  },

  hintCheckSelectedCell: () => {
    const { selectedIndex, puzzle, givensMask, solution, hintBreakdown, hintsUsedCount, deviceId, revision, moves, runStatus } = get();
    if (runStatus !== 'running') return null;
    // Needs one of the player's OWN entries: no selection, a given, or an empty square has nothing
    // to judge — the UI disables the option for these, and this guard holds the same line.
    if (!canCheckSelectedCell({ selectedIndex, puzzle: puzzle as unknown as number[], givensMask })) return null;
    if (selectedIndex == null) return null; // canCheckSelectedCell guarantees this; TS cannot see it.
    ensureStatsStartedCounted();

    const outcome = checkSelectedCellOutcome({
      cell: selectedIndex,
      puzzle: puzzle as unknown as number[],
      solution: solution as unknown as number[],
    });

    // Charged whichever way the answer goes: the scoring table prices this flat per use, and both
    // answers are the information the player asked for. The board itself is never mutated.
    const nextBreakdown: Partial<Record<HintType, number>> = { ...hintBreakdown };
    nextBreakdown.check_selected_cell = (nextBreakdown.check_selected_cell ?? 0) + 1;

    const ts = Date.now();
    const nextMoves: SudokuMove[] = deviceId
      ? [...moves, { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'hint', hintType: 'check_selected_cell' }]
      : moves;

    set({
      hintsUsedCount: hintsUsedCount + 1,
      hintBreakdown: nextBreakdown,
      revision: deviceId ? revision + 1 : revision,
      moves: nextMoves,
    });

    void trackEvent({ name: 'hint_used', props: { type: 'check_selected_cell' } });
    return outcome;
  },

  hintCheckWholeBoard: () => {
    const { puzzle, givensMask, solution, hintBreakdown, hintsUsedCount, deviceId, revision, moves, runStatus } = get();
    if (runStatus !== 'running') return null;
    ensureStatsStartedCounted();

    const outcome = checkWholeBoardOutcome({
      puzzle: puzzle as unknown as number[],
      solution: solution as unknown as number[],
      givensMask,
    });

    // No entries on the board: the check has nothing to say, the player learns nothing, nothing is
    // charged and no move-log hint entry is written — the same rule the Logic hint follows.
    if (outcome.kind !== 'counted') return outcome;

    // A zero count still charges: "every entry you have made is right" is exactly the information
    // this hint sells, and the engine prices it flat per use with no conditional on the answer.
    const nextBreakdown: Partial<Record<HintType, number>> = { ...hintBreakdown };
    nextBreakdown.check_whole_board = (nextBreakdown.check_whole_board ?? 0) + 1;

    const ts = Date.now();
    const nextMoves: SudokuMove[] = deviceId
      ? [...moves, { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'hint', hintType: 'check_whole_board' }]
      : moves;

    set({
      hintsUsedCount: hintsUsedCount + 1,
      hintBreakdown: nextBreakdown,
      revision: deviceId ? revision + 1 : revision,
      moves: nextMoves,
    });

    void trackEvent({ name: 'hint_used', props: { type: 'check_whole_board' } });
    return outcome;
  },

  hintHighlightNextMove: () => {
    const { puzzle, hintBreakdown, hintsUsedCount, deviceId, revision, moves, runStatus, variantId } = get();
    if (runStatus !== 'running') return null;

    // Same solver as the Logic hint, and the same variant rule: whichever board the player is on,
    // the square pointed at is the one the step for THAT rule set is about.
    const outcome = findLogicHint({
      puzzle: puzzle as unknown as number[],
      variant: normalizePlayVariant(variantId),
      ctx: variantCtx(get()),
      solution: get().solution,
    });

    // No step (broken board / beyond the engine / already solved): the honest outcome is returned
    // and nothing is charged — no square was pointed at, so the player received no information.
    if (outcome.kind !== 'step') return outcome;

    // A step exists but its square could not be located from the solver's notes: highlighting is
    // the ONLY thing this hint sells, so with nothing to highlight, nothing is charged.
    if (outcome.focusCell == null) {
      return {
        kind: 'unavailable',
        reason: 'beyond_engine',
        title: 'No square to point at',
        body: 'A next step exists, but the exact square could not be pinned down, so nothing was highlighted and nothing was charged. The Logic hint can explain the step instead.',
      };
    }

    ensureStatsStartedCounted();
    const nextBreakdown: Partial<Record<HintType, number>> = { ...hintBreakdown };
    nextBreakdown.highlight_next_move = (nextBreakdown.highlight_next_move ?? 0) + 1;

    const ts = Date.now();
    const nextMoves: SudokuMove[] = deviceId
      ? [...moves, { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'hint', hintType: 'highlight_next_move' }]
      : moves;

    // Deliberately no technique name and no explanation anywhere in the return value: the silence
    // is the product difference from explain_technique, and it is what the price difference buys.
    set({
      selectedIndex: outcome.focusCell,
      hintsUsedCount: hintsUsedCount + 1,
      hintBreakdown: nextBreakdown,
      revision: deviceId ? revision + 1 : revision,
      moves: nextMoves,
    });

    void trackEvent({ name: 'hint_used', props: { type: 'highlight_next_move' } });
    return { kind: 'highlighted', cell: outcome.focusCell };
  },

  clearWrongEntryFlash: (nowMs) => {
    const flash = get().wrongEntryFlash;
    if (!flash) return;
    // Expiry-guarded: a timer scheduled for an earlier flash passes that flash's own expiry time,
    // which fails this check against a newer flash — so it can never cut the newer one short.
    if (!isFlashExpired(flash, nowMs ?? Date.now())) return;
    set({ wrongEntryFlash: null });
  },

  pauseRun: (nowMs) => {
    const { runTimer, runStatus, deviceId, revision, moves } = get();
    // AppState and visibilitychange may report the same transition.
    if (runStatus !== 'running') return;
    const ts = nowMs ?? Date.now();
    const nextMoves: SudokuMove[] = deviceId ? [...moves, { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'pause' }] : moves;
    set({
      runTimer: pauseRunTimer(runTimer, ts),
      runStatus: 'paused',
      revision: deviceId ? revision + 1 : revision,
      moves: nextMoves,
    });
  },

  resumeRun: (nowMs) => {
    const { runTimer, runStatus, deviceId, revision, moves } = get();
    if (runStatus !== 'paused') return;
    const ts = nowMs ?? Date.now();
    const nextMoves: SudokuMove[] = deviceId ? [...moves, { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'resume' }] : moves;
    set({
      runTimer: resumeRunTimer(runTimer, ts),
      runStatus: 'running',
      revision: deviceId ? revision + 1 : revision,
      moves: nextMoves,
    });
  },

  markCompleted: ({ clientSubmissionId, completedAtMs, nowMs }) => {
    const { runTimer, runStatus, deviceId, revision, moves, mode, difficulty, mistakes, hintsUsedCount, hintBreakdown, dailyDateKey } = get();
    if (isTerminalStatus(runStatus)) return;
    ensureStatsStartedCounted();
    const ts = completedAtMs ?? nowMs ?? Date.now();
    const nextMoves: SudokuMove[] = deviceId
      ? [...moves, { schemaVersion: 1, device_id: deviceId, rev: revision + 1, ts, kind: 'complete', clientSubmissionId }]
      : moves;
    set({
      runTimer: pauseRunTimer(runTimer, nowMs ?? ts),
      runStatus: 'completed',
      // Another device may have synced the first solve while this run was open.
      isReplay: get().isReplay || (mode === 'free' && hasSolvedFreePlay(activeAccountId(), puzzleFingerprint(get()))),
      completedAtMs: ts,
      completionClientSubmissionId: clientSubmissionId,
      revision: deviceId ? revision + 1 : revision,
      moves: nextMoves,
    });

    // Telemetry: emit completion with ranked=null for Daily (resolved later after submit-score),
    // and ranked=false for Free Play.
    const rawTimeMs = getRunTimerElapsedMs(runTimer, nowMs ?? ts);
    const scoreMs = computeScoreMs({ raw_time_ms: rawTimeMs, mistakes_count: mistakes, hint_breakdown: hintBreakdown });
    void trackEvent({
      name: 'complete_puzzle',
      props: {
        mode,
        difficulty,
        raw_time_ms: rawTimeMs,
        mistakes_count: mistakes,
        hints_used_count: hintsUsedCount,
        score_ms: scoreMs,
        ranked: mode === 'daily' ? null : false,
        correlation_id: clientSubmissionId,
        ...(mode === 'daily' && dailyDateKey ? { utc_date: dailyDateKey } : {}),
      },
    });

    // Persisted stats (local + sync). Bucketed by mode+variant+subVariant+difficulty+zen.
    const meta = getRunBucketMeta();
    const { setCount, clearCount, noteAddCount, noteRemoveCount } = countMoves(moves);
    void recordRunCompleted({
      runId: get().runId,
      completedAtMs: ts,
      mode: meta.mode,
      variantId: meta.variantId,
      subVariantId: meta.subVariantId,
      difficulty: meta.difficulty,
      zen: meta.zen,
      playTimeMs: rawTimeMs,
      setCount,
      clearCount,
      noteAddCount,
      noteRemoveCount,
      mistakesCount: mistakes,
      hintsUsedCount,
      hintBreakdown,
    });
  },

  devForceComplete: (nowMs) => {
    if (!isDevToolsAllowed()) return;
    const { runTimer, runStatus } = get();
    if (isTerminalStatus(runStatus)) return;
    const ts = nowMs ?? Date.now();
    set({
      runTimer: pauseRunTimer(runTimer, ts),
      runStatus: 'completed',
      completedAtMs: ts,
      completionClientSubmissionId: null,
    });
  },

  devForceFail: (nowMs) => {
    if (!isDevToolsAllowed()) return;
    const { runTimer, runStatus } = get();
    if (isTerminalStatus(runStatus)) return;
    const ts = nowMs ?? Date.now();
    set({
      runTimer: pauseRunTimer(runTimer, ts),
      runStatus: 'failed',
      completedAtMs: null,
      completionClientSubmissionId: null,
    });
  },

  hydrateFromSave: (serializedPuzzle, serializedSolution, givensMask, meta) => {
    const nowMs = Date.now();
    // Restoring a save installs a board: invalidate any daily payload still in flight.
    beginBoardInstall();
    const killerCages = meta?.variantId === 'killer' ? meta.killerCages ?? null : null;
    const puzzle = parseGrid(serializedPuzzle);
    const variantId = normalizePlayVariant(meta?.variantId);
    const baseMoves = meta?.moves ?? [];
    const startedAtMs =
      meta?.runTimer?.startedAtMs ??
      meta?.startedAtMs ??
      nowMs;
    const folded =
      baseMoves.length > 0
        ? foldMovesToState({ startedAtMs, puzzle, givensMask }, baseMoves)
        : null;
    set({
      mode: 'free',
      dailyDateKey: null,
      dailyLoad: { status: 'idle' },
      dailySource: null,
      // A save written before variants existed has no variantId, and a save from a future build
      // could name one this build cannot enforce. Both must land on classic rather than restore a
      // board whose rules we would not apply. `normalizePlayVariant` is that gate.
      variantId,
      isReplay: meta?.isReplay === true || hasSolvedFreePlay(activeAccountId(), puzzleFingerprint({
        variantId, puzzle, givensMask, killerCages,
      })),
      killerCages,
      killerCageOf: killerCages ? cageOfCell(killerCages) : null,
      subVariantId:
        variantId !== 'classic'
          ? subVariantIdForVariant(variantId)
          : meta?.subVariantId ?? 'classic:9x9',
      runId: meta?.runId ?? newRunId(),
      statsStartedCounted: meta?.statsStartedCounted ?? false,
      zenModeAtStart: meta?.zenModeAtStart ?? zenPreference(),
      // NOTE: deliberately NOT restoring meta.deviceId. The store's deviceId is this install's id
      // (set once at boot) and every stats write is keyed by it. Adopting a save's id — e.g. a save
      // pulled from another device, or a legacy save with no id at all — would file this device's
      // stats under a foreign device entry (merge then discards one side) and, when null, silently
      // stop the move log / autosave from advancing. Saved moves keep their original attribution.
      revision: meta?.revision ?? 0,
      moves: baseMoves,
      puzzle: (folded?.puzzle ?? puzzle) as unknown as Grid,
      notes: folded?.notes ?? emptyNotes(),
      notesMode: false,
      undoStack: meta?.undoStack ?? [],
      redoStack: meta?.redoStack ?? [],
      difficulty: meta?.difficulty ?? get().difficulty,
      solution: parseGrid(serializedSolution),
      givensMask: [...givensMask],
      mistakes: folded?.mistakesCount ?? meta?.mistakes ?? 0,
      hintsUsedCount: folded?.hintsUsedCount ?? meta?.hintsUsedCount ?? 0,
      hintBreakdown: folded?.hintBreakdown ?? meta?.hintBreakdown ?? {},
      // Timer + status: prefer persisted values when provided, because local saves may "force pause"
      // without a corresponding move log entry.
      runTimer: meta?.runTimer ?? folded?.runTimer ?? createRunTimer(startedAtMs),
      runStatus: meta?.runStatus ?? folded?.runStatus ?? 'running',
      runWasStarted: true,
      completedAtMs: null,
      completionClientSubmissionId: null,
      selectedIndex: null,
      // A save records that mistakes happened, not that one is happening now: never re-fire the flash.
      wrongEntryFlash: null,
    });
  },

  restoreDailyProgressFromSave: ({
    dailyDateKey,
    serializedPuzzle,
    givensMask,
    mistakes,
    hintsUsedCount,
    hintBreakdown,
    runTimer,
    runStatus,
    revision,
    moves,
    undoStack,
    redoStack,
    difficulty,
    variantId,
    subVariantId,
    runId,
    statsStartedCounted,
  }) => {
    // Important: Daily resume should require online payload fetch. So we only
    // restore player progress after the Daily payload (including solution) is loaded.
    const { mode, dailyLoad: dl, dailyDateKey: currentKey } = get();
    if (mode !== 'daily') return;
    if (dl.status !== 'ready') return;
    if (!currentKey || currentKey !== dailyDateKey) return;

    const parsedPuzzle = parseGrid(serializedPuzzle) as unknown as number[];
    const base = parsedPuzzle.slice();
    for (let i = 0; i < 81; i++) {
      if (!givensMask[i]) base[i] = 0;
    }
    const folded = moves && moves.length > 0 ? foldMovesToState({ startedAtMs: runTimer.startedAtMs, puzzle: base, givensMask }, moves) : null;

    // Never restore a run as 'running': saves are written paused (see writeLocalSave), and a
    // legacy 'running' save must not count the away period as play time. Callers resume explicitly.
    const restoredStatus = runStatus === 'running' ? 'paused' : runStatus;
    const restoredTimer = runStatus === 'running' ? pauseRunTimer(runTimer, Date.now()) : runTimer;

    set({
      puzzle: (folded?.puzzle ?? parsedPuzzle) as unknown as Grid,
      givensMask: [...givensMask],
      mistakes,
      hintsUsedCount,
      hintBreakdown,
      runTimer: restoredTimer,
      runStatus: restoredStatus,
      runWasStarted: true,
      // Daily is classic-only today, but the save still names its variant; normalise it the same
      // way free play does so an unrecognised id can never restore as an unenforced variant.
      variantId: normalizePlayVariant(variantId ?? get().variantId),
      subVariantId: subVariantId ?? get().subVariantId,
      runId: runId ?? get().runId,
      statsStartedCounted: statsStartedCounted ?? get().statsStartedCounted,
      zenModeAtStart: false,
      difficulty: difficulty ?? get().difficulty,
      revision: revision ?? get().revision,
      moves: moves ?? get().moves,
      notes: folded?.notes ?? get().notes,
      notesMode: false,
      undoStack: undoStack ?? [],
      redoStack: redoStack ?? [],
      completedAtMs: null,
      completionClientSubmissionId: null,
      selectedIndex: null,
      // A save records that mistakes happened, not that one is happening now: never re-fire the flash.
      wrongEntryFlash: null,
    });
  },

  getSavePayload: () => {
    const {
      mode,
      dailyDateKey,
      dailyLoad,
      puzzle,
      solution,
      givensMask,
      mistakes,
      hintsUsedCount,
      hintBreakdown,
      runTimer,
      runStatus,
      difficulty,
      deviceId,
      revision,
      moves,
      undoStack,
      redoStack,
      variantId,
      subVariantId,
      runId,
      statsStartedCounted,
      zenModeAtStart,
      runWasStarted,
      killerCages,
    } = get();

    // The boot placeholder board is not a game the player started; persisting it created phantom
    // "Continue" saves on menu refresh (the unload flush saves whatever the store holds).
    if (!runWasStarted) return null;

    if (mode === 'daily') {
      if (!dailyDateKey) return null;
      // A daily run is only saveable once its payload actually loaded. When the load failed,
      // the store still holds the PREVIOUS run's board — persisting that as a daily save would
      // corrupt the single save slot with a board/solution mismatch.
      if (dailyLoad.status !== 'ready') return null;
      return {
        v: 1,
        mode: 'daily',
        runId,
        variantId,
        subVariantId,
        statsStartedCounted,
        zenModeAtStart,
        deviceId,
        revision,
        moves,
        undoStack,
        redoStack,
        dailyDateKey,
        serializedPuzzle: serializeGrid(puzzle),
        givensMask: [...givensMask],
        mistakes,
        hintsUsedCount,
        hintBreakdown,
        runTimer,
        runStatus,
        difficulty,
      };
    }

    return {
      v: 1,
      mode: 'free',
      runId,
      variantId,
      subVariantId,
      statsStartedCounted,
      zenModeAtStart,
      deviceId,
      revision,
      moves,
      undoStack,
      redoStack,
      serializedPuzzle: serializeGrid(puzzle),
      serializedSolution: serializeGrid(solution),
      ...(get().isReplay ? { isReplay: true } : {}),
      ...(variantId === 'killer' && killerCages ? { killerCages } : {}),
      givensMask: [...givensMask],
      mistakes,
      hintsUsedCount,
      hintBreakdown,
      runTimer,
      runStatus,
      difficulty,
    };
  },
};
});

export { GAME_KEY };





