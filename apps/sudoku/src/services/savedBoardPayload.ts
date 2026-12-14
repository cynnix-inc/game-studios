import type { Difficulty, HintType, KillerCages, RunTimer, SudokuMove } from '@cynnix-studios/sudoku-core';
import type { UndoAction } from '../state/usePlayerStore';
import { isSavedCageList } from './freePlayRestore';

export type InProgressSaveV1Free = {
  v: 1;
  mode: 'free';
  runId?: string;
  variantId?: string;
  subVariantId?: string | null;
  statsStartedCounted?: boolean;
  zenModeAtStart?: boolean | null;
  deviceId?: string | null;
  revision?: number;
  moves?: SudokuMove[];
  undoStack?: UndoAction[];
  redoStack?: UndoAction[];
  serializedPuzzle: string;
  serializedSolution: string;
  killerCages?: KillerCages;
  isReplay?: boolean;
  givensMask: boolean[];
  mistakes: number;
  hintsUsedCount: number;
  hintBreakdown: Partial<Record<HintType, number>>;
  runTimer: RunTimer;
  runStatus: 'running' | 'paused' | 'completed' | 'failed';
  difficulty: Difficulty;
};

type InProgressSaveV1Daily = {
  v: 1;
  mode: 'daily';
  runId?: string;
  variantId?: string;
  subVariantId?: string | null;
  statsStartedCounted?: boolean;
  zenModeAtStart?: boolean | null;
  deviceId?: string | null;
  revision?: number;
  moves?: SudokuMove[];
  undoStack?: UndoAction[];
  redoStack?: UndoAction[];
  dailyDateKey: string;
  serializedPuzzle: string;
  givensMask: boolean[];
  mistakes: number;
  hintsUsedCount: number;
  hintBreakdown: Partial<Record<HintType, number>>;
  runTimer: RunTimer;
  runStatus: 'running' | 'paused' | 'completed' | 'failed';
  difficulty?: Difficulty;
};

export type InProgressSaveV1 = InProgressSaveV1Free | InProgressSaveV1Daily;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function isRunTimer(v: unknown): v is RunTimer {
  if (!isObject(v)) return false;
  return typeof v.startedAtMs === 'number' && typeof v.totalPausedMs === 'number' && (v.pausedAtMs === null || typeof v.pausedAtMs === 'number');
}

function isSudokuMove(v: unknown): v is SudokuMove {
  if (!isObject(v)) return false;
  return (
    v.schemaVersion === 1 &&
    typeof v.device_id === 'string' &&
    typeof v.rev === 'number' &&
    typeof v.ts === 'number' &&
    typeof v.kind === 'string'
  );
}

function parseMoveLog(raw: unknown): SudokuMove[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: SudokuMove[] = [];
  for (const m of raw) {
    if (!isSudokuMove(m)) return undefined;
    out.push(m);
  }
  return out;
}

function isUndoAction(v: unknown): v is UndoAction {
  if (!isObject(v)) return false;
  if (v.kind === 'cell') {
    return (
      typeof v.cell === 'number' &&
      Number.isInteger(v.cell) &&
      typeof v.prev === 'number' &&
      Number.isFinite(v.prev) &&
      typeof v.next === 'number' &&
      Number.isFinite(v.next)
    );
  }
  if (v.kind === 'note') {
    if (v.otherDigits !== undefined) {
      if (v.prevHad !== true || v.nextHad !== false || !Array.isArray(v.otherDigits)) return false;
      if (v.otherDigits.length < 1 || v.otherDigits.length > 8) return false;
      const digits = [v.digit, ...v.otherDigits];
      if (!digits.every((digit) => Number.isInteger(digit) && digit >= 1 && digit <= 9)) return false;
      if (new Set(digits).size !== digits.length) return false;
      if (typeof v.cell !== 'number' || v.cell < 0 || v.cell > 80) return false;
    }
    return (
      typeof v.cell === 'number' &&
      Number.isInteger(v.cell) &&
      typeof v.digit === 'number' &&
      Number.isInteger(v.digit) &&
      typeof v.prevHad === 'boolean' &&
      typeof v.nextHad === 'boolean'
    );
  }
  return false;
}

function parseUndoStack(raw: unknown): UndoAction[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: UndoAction[] = [];
  for (const a of raw) {
    if (!isUndoAction(a)) return undefined;
    out.push(a);
  }
  return out;
}

export function forcePaused(timer: RunTimer, nowMs: number): RunTimer {
  if (timer.pausedAtMs != null) return timer;
  return { ...timer, pausedAtMs: nowMs };
}

function parseInProgressSaveV1(raw: unknown): InProgressSaveV1 | null {
  if (!isObject(raw)) return null;
  if (raw.v !== 1) return null;
  if (raw.mode === 'free') {
    if (raw.runId != null && typeof raw.runId !== 'string') return null;
    if (raw.variantId != null && typeof raw.variantId !== 'string') return null;
    if (raw.subVariantId != null && typeof raw.subVariantId !== 'string') return null;
    if (raw.statsStartedCounted != null && typeof raw.statsStartedCounted !== 'boolean') return null;
    if (raw.zenModeAtStart != null && typeof raw.zenModeAtStart !== 'boolean') return null;
    if (raw.deviceId != null && typeof raw.deviceId !== 'string') return null;
    if (raw.revision != null && typeof raw.revision !== 'number') return null;
    const moves = raw.moves == null ? undefined : parseMoveLog(raw.moves);
    if (raw.moves != null && !moves) return null;
    const undoStack = raw.undoStack == null ? undefined : parseUndoStack(raw.undoStack);
    if (raw.undoStack != null && !undoStack) return null;
    const redoStack = raw.redoStack == null ? undefined : parseUndoStack(raw.redoStack);
    if (raw.redoStack != null && !redoStack) return null;
    if (typeof raw.serializedPuzzle !== 'string') return null;
    if (typeof raw.serializedSolution !== 'string') return null;
    if (raw.killerCages !== undefined && (raw.variantId !== 'killer' || !isSavedCageList(raw.killerCages))) return null;
    if (!Array.isArray(raw.givensMask)) return null;
    if (typeof raw.mistakes !== 'number') return null;
    if (typeof raw.hintsUsedCount !== 'number') return null;
    if (!isObject(raw.hintBreakdown)) return null;
    if (!isRunTimer(raw.runTimer)) return null;
    if (raw.runStatus !== 'running' && raw.runStatus !== 'paused' && raw.runStatus !== 'completed' && raw.runStatus !== 'failed') return null;
    if (
      raw.difficulty !== 'novice' &&
      raw.difficulty !== 'skilled' &&
      raw.difficulty !== 'advanced' &&
      raw.difficulty !== 'expert' &&
      raw.difficulty !== 'fiendish' &&
      raw.difficulty !== 'ultimate'
    )
      return null;
    return { ...(raw as InProgressSaveV1Free), moves, undoStack, redoStack };
  }
  if (raw.mode === 'daily') {
    if (raw.runId != null && typeof raw.runId !== 'string') return null;
    if (raw.variantId != null && typeof raw.variantId !== 'string') return null;
    if (raw.subVariantId != null && typeof raw.subVariantId !== 'string') return null;
    if (raw.statsStartedCounted != null && typeof raw.statsStartedCounted !== 'boolean') return null;
    if (raw.zenModeAtStart != null && typeof raw.zenModeAtStart !== 'boolean') return null;
    if (raw.deviceId != null && typeof raw.deviceId !== 'string') return null;
    if (raw.revision != null && typeof raw.revision !== 'number') return null;
    const moves = raw.moves == null ? undefined : parseMoveLog(raw.moves);
    if (raw.moves != null && !moves) return null;
    const undoStack = raw.undoStack == null ? undefined : parseUndoStack(raw.undoStack);
    if (raw.undoStack != null && !undoStack) return null;
    const redoStack = raw.redoStack == null ? undefined : parseUndoStack(raw.redoStack);
    if (raw.redoStack != null && !redoStack) return null;
    if (typeof raw.dailyDateKey !== 'string') return null;
    if (typeof raw.serializedPuzzle !== 'string') return null;
    if (!Array.isArray(raw.givensMask)) return null;
    if (typeof raw.mistakes !== 'number') return null;
    if (typeof raw.hintsUsedCount !== 'number') return null;
    if (!isObject(raw.hintBreakdown)) return null;
    if (!isRunTimer(raw.runTimer)) return null;
    if (raw.runStatus !== 'running' && raw.runStatus !== 'paused' && raw.runStatus !== 'completed' && raw.runStatus !== 'failed') return null;
    if (
      raw.difficulty != null &&
      raw.difficulty !== 'novice' &&
      raw.difficulty !== 'skilled' &&
      raw.difficulty !== 'advanced' &&
      raw.difficulty !== 'expert' &&
      raw.difficulty !== 'fiendish' &&
      raw.difficulty !== 'ultimate'
    )
      return null;
    return { ...(raw as InProgressSaveV1Daily), moves, undoStack, redoStack };
  }
  return null;
}

export function parseSavedBoard(legacy: unknown): InProgressSaveV1 | null {
  const parsed = parseInProgressSaveV1(legacy);
  if (parsed) return parsed;
  // Only a genuinely unversioned Free Play save may use the legacy reader.
  if (!isObject(legacy) || 'v' in legacy) return null;
  if (typeof legacy.serializedPuzzle !== 'string') return null;
  if (typeof legacy.serializedSolution !== 'string') return null;
  if (!Array.isArray(legacy.givensMask)) return null;
  if (typeof legacy.mistakes !== 'number') return null;

  const runTimer = isRunTimer(legacy.runTimer) ? legacy.runTimer : undefined;
  const startedAtMs = typeof legacy.startedAtMs === 'number' ? legacy.startedAtMs : undefined;
  const hintBreakdown = (isObject(legacy.hintBreakdown) ? (legacy.hintBreakdown as Partial<Record<HintType, number>>) : {}) ?? {};
  const hintsUsedCount = typeof legacy.hintsUsedCount === 'number' ? legacy.hintsUsedCount : 0;

  // Convert to a v1 free payload for callers who want to inspect meta.
  const nowMs = Date.now();
  return {
    v: 1,
    mode: 'free',
    serializedPuzzle: legacy.serializedPuzzle,
    serializedSolution: legacy.serializedSolution,
    givensMask: legacy.givensMask as boolean[],
    mistakes: legacy.mistakes,
    hintsUsedCount,
    hintBreakdown,
    runTimer: forcePaused(runTimer ?? { startedAtMs: startedAtMs ?? nowMs, totalPausedMs: 0, pausedAtMs: null }, nowMs),
    runStatus: 'paused',
    difficulty:
      legacy.difficulty === 'novice' ||
      legacy.difficulty === 'skilled' ||
      legacy.difficulty === 'advanced' ||
      legacy.difficulty === 'expert' ||
      legacy.difficulty === 'fiendish' ||
      legacy.difficulty === 'ultimate'
        ? legacy.difficulty
        : 'skilled',
  };
}
