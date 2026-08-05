import { createRunTimer, pauseRunTimer, resumeRunTimer, type RunTimer } from './runTimer';
import type { HintType } from './scoring';

export type SudokuMoveKind =
  | 'set'
  | 'clear'
  | 'note_add'
  | 'note_remove'
  | 'pause'
  | 'resume'
  | 'complete'
  // Terminal failure (lives exhausted). Without this kind a merged log folds a
  // failed run back into 'running', which would let a player who ran out of
  // lives keep playing and submit a ranked score.
  | 'fail'
  | 'mistake'
  | 'hint';

export type SudokuMove = {
  schemaVersion: 1;
  device_id: string;
  rev: number;
  ts: number;
  kind: SudokuMoveKind;
  cell?: number;
  value?: number;
  hintType?: HintType;
  clientSubmissionId?: string;
};

export type SudokuFoldedState = {
  puzzle: number[];
  notes: Array<Set<number>>;
  runTimer: RunTimer;
  runStatus: 'running' | 'paused' | 'completed' | 'failed';
  completedAtMs: number | null;
  completionClientSubmissionId: string | null;
  mistakesCount: number;
  hintsUsedCount: number;
  hintBreakdown: Partial<Record<HintType, number>>;
};

function isFiniteInt(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && Number.isInteger(n);
}

function clampCellIndex(i: number): number {
  return Math.max(0, Math.min(80, i));
}

function clampDigit(v: number): number {
  return Math.max(0, Math.min(9, v));
}

export function mergeMoveLogs(a: readonly SudokuMove[], b: readonly SudokuMove[]): SudokuMove[] {
  const byKey = new Map<string, SudokuMove>();
  const push = (m: SudokuMove) => {
    if (m.schemaVersion !== 1) return;
    if (typeof m.device_id !== 'string' || m.device_id.length === 0) return;
    if (!isFiniteInt(m.rev) || m.rev < 0) return;
    if (!isFiniteInt(m.ts) || m.ts < 0) return;
    const key = `${m.device_id}:${m.rev}`;
    if (!byKey.has(key)) byKey.set(key, m);
  };

  for (const m of a) push(m);
  for (const m of b) push(m);

  const out = Array.from(byKey.values());
  out.sort((x, y) => {
    if (x.ts !== y.ts) return x.ts - y.ts;
    if (x.device_id !== y.device_id) return x.device_id < y.device_id ? -1 : 1;
    return x.rev - y.rev;
  });
  return out;
}

/**
 * Replays a merged move log into a single state.
 *
 * Two rules keep a merged log from corrupting a finished run:
 * - Once the run is terminal ('completed' or 'failed'), NO further move is
 *   applied — including board edits. A second device's later-timestamped
 *   `set`/`clear` must not mutate a completed board.
 * - When `initial.givensMask` is supplied, board edits (values and notes) on
 *   given cells are ignored, so a corrupt or hostile remote move cannot blank a
 *   given. Callers that have the mask should always pass it.
 */
export function foldMovesToState(
  initial: { startedAtMs: number; puzzle?: readonly number[]; givensMask?: readonly boolean[] },
  moves: readonly SudokuMove[],
): SudokuFoldedState {
  const puzzle = (initial.puzzle ? [...initial.puzzle] : Array.from({ length: 81 }, () => 0)) as number[];
  const notes = Array.from({ length: 81 }, () => new Set<number>());
  const givensMask = initial.givensMask;
  const isGiven = (idx: number): boolean => givensMask?.[idx] === true;

  let runTimer = createRunTimer(initial.startedAtMs);
  let runStatus: SudokuFoldedState['runStatus'] = 'running';
  let completedAtMs: number | null = null;
  let completionClientSubmissionId: string | null = null;
  let mistakesCount = 0;
  let hintsUsedCount = 0;
  let hintBreakdown: Partial<Record<HintType, number>> = {};

  for (const raw of moves) {
    if (raw.schemaVersion !== 1) continue;

    // Once a run is terminal nothing else can change it — not the timer, not
    // the counters, and not the board.
    const isTerminal = runStatus === 'completed' || runStatus === 'failed';
    if (isTerminal) continue;

    switch (raw.kind) {
      case 'set': {
        if (!isFiniteInt(raw.cell) || !isFiniteInt(raw.value)) break;
        const idx = clampCellIndex(raw.cell);
        if (isGiven(idx)) break;
        const v = clampDigit(raw.value);
        if (v === 0) break;
        puzzle[idx] = v;
        break;
      }
      case 'clear': {
        if (!isFiniteInt(raw.cell)) break;
        const idx = clampCellIndex(raw.cell);
        if (isGiven(idx)) break;
        puzzle[idx] = 0;
        break;
      }
      case 'note_add': {
        if (!isFiniteInt(raw.cell) || !isFiniteInt(raw.value)) break;
        const idx = clampCellIndex(raw.cell);
        if (isGiven(idx)) break;
        const v = clampDigit(raw.value);
        if (v === 0) break;
        const set = notes[idx];
        if (!set) break;
        set.add(v);
        break;
      }
      case 'note_remove': {
        if (!isFiniteInt(raw.cell) || !isFiniteInt(raw.value)) break;
        const idx = clampCellIndex(raw.cell);
        if (isGiven(idx)) break;
        const v = clampDigit(raw.value);
        if (v === 0) break;
        const set = notes[idx];
        if (!set) break;
        set.delete(v);
        break;
      }
      case 'pause': {
        runTimer = pauseRunTimer(runTimer, raw.ts);
        runStatus = 'paused';
        break;
      }
      case 'resume': {
        runTimer = resumeRunTimer(runTimer, raw.ts);
        runStatus = 'running';
        break;
      }
      case 'complete': {
        runTimer = pauseRunTimer(runTimer, raw.ts);
        runStatus = 'completed';
        completedAtMs = raw.ts;
        completionClientSubmissionId = typeof raw.clientSubmissionId === 'string' ? raw.clientSubmissionId : null;
        break;
      }
      case 'fail': {
        runTimer = pauseRunTimer(runTimer, raw.ts);
        runStatus = 'failed';
        break;
      }
      case 'mistake':
        mistakesCount += 1;
        break;
      case 'hint':
        if (!raw.hintType) break;
        hintsUsedCount += 1;
        hintBreakdown = { ...hintBreakdown, [raw.hintType]: (hintBreakdown[raw.hintType] ?? 0) + 1 };
        break;
      default:
        // Intentionally ignored for now; keep fold deterministic.
        break;
    }
  }

  return {
    puzzle,
    notes,
    runTimer,
    runStatus,
    completedAtMs,
    completionClientSubmissionId,
    mistakesCount,
    hintsUsedCount,
    hintBreakdown,
  };
}


