import { assertGrid, type CellValue, type Grid } from '../grid';
import {
  ALL_DIGITS_MASK,
  BOX_CELLS,
  BOX_OF,
  COL_CELLS,
  COL_OF,
  PEERS,
  ROW_CELLS,
  ROW_OF,
  UNITS,
  digitsOfMask,
  popcount,
} from '../bitboard';
import { countSolutionsUpTo2Fast } from '../fastSolve';
import type { Difficulty } from '../difficulty';
import {
  RATING_TECHNIQUE_IDS,
  TIER_OF_TECHNIQUE,
  TIER_ORDER,
  type RatingTechniqueId,
  techniqueRank,
  tierRank,
} from './contract';

/**
 * Technique-based rating solver (contract sections 7 and 8).
 *
 * Implemented techniques, in the contract's fixed priority order:
 *   1) singles      — FULL_HOUSE, NAKED_SINGLE, HIDDEN_SINGLE
 *   2) pairs / line — NAKED_PAIR, HIDDEN_PAIR, POINTING_PAIR_TRIPLE, CLAIMING_BOX_LINE
 *   3) triples      — NAKED_TRIPLE, HIDDEN_TRIPLE
 *
 * Nothing above triples is implemented. When the solver runs out of moves the
 * result says so explicitly (`reason: 'beyond_implemented_techniques'`) rather
 * than guessing a tier — a puzzle that stalls here is provably harder than
 * Advanced, but this engine cannot tell Expert from Ultimate.
 *
 * There is no backtracking anywhere in this file: `backtracking_used` is
 * structurally false (contract check B5).
 */

export type RatedSolverLogEntry = {
  step_index: number;
  technique: RatingTechniqueId;
  placements: number;
  eliminations: number;
  inference_links: number;
  branch_depth: number;
  notes?: string;
};

export type RatingMetrics = {
  steps: number;
  placements: number;
  eliminations: number;
  /** Mean over solve steps of (candidates across empty cells / empty cells). */
  avg_candidates_per_empty_cell: number;
  /** Steps that required a technique above singles (contract section 5). */
  stall_runs: number;
  /** Structurally false — this solver never searches. */
  backtracking_used: false;
};

export type RateFailureReason =
  | 'invalid_givens'
  | 'not_unique'
  | 'contradiction'
  | 'beyond_implemented_techniques';

export type RateResult = {
  /** True only when the puzzle was solved end-to-end by implemented techniques. */
  ok: boolean;
  reason: RateFailureReason | null;
  /** Exact tier from the highest technique required. Null when `ok` is false. */
  tier: Difficulty | null;
  /**
   * Lowest tier the puzzle can possibly belong to. Equals `tier` when `ok`.
   * When the solver stalls it is one tier above the hardest implemented
   * technique bucket, i.e. 'expert' — an honest floor, not an exact rating.
   */
  tierFloor: Difficulty;
  highestTechnique: RatingTechniqueId | null;
  techniquesUsed: RatingTechniqueId[];
  log: RatedSolverLogEntry[];
  metrics: RatingMetrics;
  /** Filled grid when solved, otherwise the partially solved grid. */
  grid: Grid;
  clueCount: number;
};

type State = {
  values: Int32Array;
  cands: Int32Array;
};

type StepOutcome = {
  technique: RatingTechniqueId;
  placements: number;
  eliminations: number;
  notes?: string;
};

const MAX_STEPS = 2_000;

function place(state: State, cell: number, digit: number): void {
  const bit = 1 << (digit - 1);
  state.values[cell] = digit;
  state.cands[cell] = 0;
  for (const p of PEERS[cell]!) {
    state.cands[p]! &= ~bit;
  }
}

function initState(gridIn: ReadonlyArray<number>): State | null {
  const values = Int32Array.from(gridIn);
  const cands = new Int32Array(81);

  for (let i = 0; i < 81; i++) {
    const v = values[i]!;
    if (v === 0) continue;
    for (const p of PEERS[i]!) {
      if (values[p]! === v) return null; // duplicate in a unit
    }
  }

  for (let i = 0; i < 81; i++) {
    if (values[i]! !== 0) continue;
    let mask = ALL_DIGITS_MASK;
    for (const p of PEERS[i]!) {
      const v = values[p]!;
      if (v !== 0) mask &= ~(1 << (v - 1));
    }
    cands[i] = mask;
  }

  return { values, cands };
}

function isSolved(state: State): boolean {
  for (let i = 0; i < 81; i++) if (state.values[i]! === 0) return false;
  return true;
}

function hasContradiction(state: State): boolean {
  for (let i = 0; i < 81; i++) {
    if (state.values[i]! === 0 && state.cands[i]! === 0) return true;
  }
  return false;
}

/** Removes `mask` bits from `cell`; returns how many candidates were removed. */
function eliminate(state: State, cell: number, mask: number): number {
  const before = state.cands[cell]!;
  const after = before & ~mask;
  if (after === before) return 0;
  state.cands[cell] = after;
  return popcount(before) - popcount(after);
}

// ---------------------------------------------------------------------------
// 1) Singles
// ---------------------------------------------------------------------------

function tryFullHouse(state: State): StepOutcome | null {
  for (const unit of UNITS) {
    let empty = -1;
    let emptyCount = 0;
    for (const c of unit.cells) {
      if (state.values[c]! === 0) {
        empty = c;
        emptyCount++;
        if (emptyCount > 1) break;
      }
    }
    if (emptyCount !== 1) continue;
    const mask = state.cands[empty]!;
    if (popcount(mask) !== 1) continue;
    place(state, empty, digitsOfMask(mask)[0]!);
    return { technique: 'FULL_HOUSE', placements: 1, eliminations: 0, notes: `${unit.kind}:${unit.index}` };
  }
  return null;
}

function tryNakedSingle(state: State): StepOutcome | null {
  for (let i = 0; i < 81; i++) {
    if (state.values[i]! !== 0) continue;
    const mask = state.cands[i]!;
    if (popcount(mask) !== 1) continue;
    place(state, i, digitsOfMask(mask)[0]!);
    return { technique: 'NAKED_SINGLE', placements: 1, eliminations: 0, notes: `cell:${i}` };
  }
  return null;
}

function tryHiddenSingle(state: State): StepOutcome | null {
  for (const unit of UNITS) {
    for (let d = 1; d <= 9; d++) {
      const bit = 1 << (d - 1);
      let only = -1;
      let count = 0;
      let alreadyPlaced = false;
      for (const c of unit.cells) {
        if (state.values[c]! === d) {
          alreadyPlaced = true;
          break;
        }
        if (state.values[c]! !== 0) continue;
        if ((state.cands[c]! & bit) === 0) continue;
        only = c;
        count++;
        if (count > 1) break;
      }
      if (alreadyPlaced || count !== 1) continue;
      place(state, only, d);
      return {
        technique: 'HIDDEN_SINGLE',
        placements: 1,
        eliminations: 0,
        notes: `${unit.kind}:${unit.index} d:${d}`,
      };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 2) Pairs and box-line
// ---------------------------------------------------------------------------

function tryNakedSubset(
  state: State,
  size: 2 | 3,
  technique: RatingTechniqueId,
): StepOutcome | null {
  for (const unit of UNITS) {
    const empties = unit.cells.filter((c) => state.values[c]! === 0);
    const candidates = empties.filter((c) => {
      const n = popcount(state.cands[c]!);
      return n >= 2 && n <= size;
    });
    if (candidates.length < size) continue;

    const combo: number[] = [];
    const search = (start: number): StepOutcome | null => {
      if (combo.length === size) {
        let union = 0;
        for (const c of combo) union |= state.cands[c]!;
        if (popcount(union) !== size) return null;

        let eliminations = 0;
        for (const c of empties) {
          if (combo.includes(c)) continue;
          eliminations += eliminate(state, c, union);
        }
        if (eliminations === 0) return null;
        return {
          technique,
          placements: 0,
          eliminations,
          notes: `${unit.kind}:${unit.index} cells:${combo.join(',')} d:${digitsOfMask(union).join('')}`,
        };
      }
      for (let k = start; k < candidates.length; k++) {
        combo.push(candidates[k]!);
        const found = search(k + 1);
        if (found) return found;
        combo.pop();
      }
      return null;
    };

    const found = search(0);
    if (found) return found;
  }
  return null;
}

function tryHiddenSubset(
  state: State,
  size: 2 | 3,
  technique: RatingTechniqueId,
): StepOutcome | null {
  for (const unit of UNITS) {
    const empties = unit.cells.filter((c) => state.values[c]! === 0);
    if (empties.length <= size) continue;

    // positions[d] = bitmask over `empties` indices where digit d is a candidate
    const positions = new Int32Array(10);
    for (let e = 0; e < empties.length; e++) {
      for (const d of digitsOfMask(state.cands[empties[e]!]!)) positions[d]! |= 1 << e;
    }

    const digits: number[] = [];
    for (let d = 1; d <= 9; d++) if (popcount(positions[d]!) >= 2) digits.push(d);
    if (digits.length < size) continue;

    const combo: number[] = [];
    const search = (start: number): StepOutcome | null => {
      if (combo.length === size) {
        let union = 0;
        for (const d of combo) union |= positions[d]!;
        if (popcount(union) !== size) return null;

        let digitMask = 0;
        for (const d of combo) digitMask |= 1 << (d - 1);

        let eliminations = 0;
        let m = union;
        const cells: number[] = [];
        while (m !== 0) {
          const bit = m & -m;
          m ^= bit;
          const cell = empties[31 - Math.clz32(bit)]!;
          cells.push(cell);
          eliminations += eliminate(state, cell, ALL_DIGITS_MASK & ~digitMask);
        }
        if (eliminations === 0) return null;
        return {
          technique,
          placements: 0,
          eliminations,
          notes: `${unit.kind}:${unit.index} cells:${cells.join(',')} d:${combo.join('')}`,
        };
      }
      for (let k = start; k < digits.length; k++) {
        combo.push(digits[k]!);
        const found = search(k + 1);
        if (found) return found;
        combo.pop();
      }
      return null;
    };

    const found = search(0);
    if (found) return found;
  }
  return null;
}

/** Box -> line: digit confined to one row/column inside a box is removed from the rest of that line. */
function tryPointing(state: State): StepOutcome | null {
  for (let b = 0; b < 9; b++) {
    const cells = BOX_CELLS[b]!;
    for (let d = 1; d <= 9; d++) {
      const bit = 1 << (d - 1);
      const holders = cells.filter((c) => state.values[c]! === 0 && (state.cands[c]! & bit) !== 0);
      if (holders.length < 2 || holders.length > 3) continue;

      const rows = new Set(holders.map((c) => ROW_OF[c]!));
      const cols = new Set(holders.map((c) => COL_OF[c]!));

      if (rows.size === 1) {
        const r = ROW_OF[holders[0]!]!;
        let eliminations = 0;
        for (const c of ROW_CELLS[r]!) {
          if (BOX_OF[c]! === b) continue;
          if (state.values[c]! !== 0) continue;
          eliminations += eliminate(state, c, bit);
        }
        if (eliminations > 0) {
          return {
            technique: 'POINTING_PAIR_TRIPLE',
            placements: 0,
            eliminations,
            notes: `box:${b}->row:${r} d:${d}`,
          };
        }
      }

      if (cols.size === 1) {
        const cc = COL_OF[holders[0]!]!;
        let eliminations = 0;
        for (const c of COL_CELLS[cc]!) {
          if (BOX_OF[c]! === b) continue;
          if (state.values[c]! !== 0) continue;
          eliminations += eliminate(state, c, bit);
        }
        if (eliminations > 0) {
          return {
            technique: 'POINTING_PAIR_TRIPLE',
            placements: 0,
            eliminations,
            notes: `box:${b}->col:${cc} d:${d}`,
          };
        }
      }
    }
  }
  return null;
}

/** Line -> box: digit confined to one box inside a row/column is removed from the rest of that box. */
function tryClaiming(state: State): StepOutcome | null {
  const lines: Array<{ kind: 'row' | 'col'; index: number; cells: readonly number[] }> = [
    ...ROW_CELLS.map((cells, index) => ({ kind: 'row' as const, index, cells })),
    ...COL_CELLS.map((cells, index) => ({ kind: 'col' as const, index, cells })),
  ];

  for (const line of lines) {
    for (let d = 1; d <= 9; d++) {
      const bit = 1 << (d - 1);
      const holders = line.cells.filter((c) => state.values[c]! === 0 && (state.cands[c]! & bit) !== 0);
      if (holders.length < 2 || holders.length > 3) continue;

      const boxes = new Set(holders.map((c) => BOX_OF[c]!));
      if (boxes.size !== 1) continue;
      const b = BOX_OF[holders[0]!]!;

      let eliminations = 0;
      for (const c of BOX_CELLS[b]!) {
        if (line.kind === 'row' ? ROW_OF[c]! === line.index : COL_OF[c]! === line.index) continue;
        if (state.values[c]! !== 0) continue;
        eliminations += eliminate(state, c, bit);
      }
      if (eliminations > 0) {
        return {
          technique: 'CLAIMING_BOX_LINE',
          placements: 0,
          eliminations,
          notes: `${line.kind}:${line.index}->box:${b} d:${d}`,
        };
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Fixed priority pipeline (contract section 7)
// ---------------------------------------------------------------------------

const PIPELINE: ReadonlyArray<(state: State) => StepOutcome | null> = [
  // 1) Singles
  tryFullHouse,
  tryNakedSingle,
  tryHiddenSingle,
  // 2) Pairs and box-line
  (s) => tryNakedSubset(s, 2, 'NAKED_PAIR'),
  (s) => tryHiddenSubset(s, 2, 'HIDDEN_PAIR'),
  tryPointing,
  tryClaiming,
  // 3) Triples
  (s) => tryNakedSubset(s, 3, 'NAKED_TRIPLE'),
  (s) => tryHiddenSubset(s, 3, 'HIDDEN_TRIPLE'),
];

const SINGLES_RANK_MAX = techniqueRank('HIDDEN_SINGLE');

/**
 * The lowest tier a puzzle can be when this solver stalls: it needs something
 * strictly harder than the hardest implemented technique bucket (triples =
 * advanced), so the next tier up is the honest floor.
 */
const STALL_TIER_FLOOR: Difficulty = TIER_ORDER[tierRank('advanced') + 1] ?? 'expert';

function candidateDensity(state: State): number | null {
  let empties = 0;
  let total = 0;
  for (let i = 0; i < 81; i++) {
    if (state.values[i]! !== 0) continue;
    empties++;
    total += popcount(state.cands[i]!);
  }
  if (empties === 0) return null;
  return total / empties;
}

function emptyMetrics(): RatingMetrics {
  return {
    steps: 0,
    placements: 0,
    eliminations: 0,
    avg_candidates_per_empty_cell: 0,
    stall_runs: 0,
    backtracking_used: false,
  };
}

export type RateOptions = {
  /**
   * Verify the puzzle has exactly one solution before rating (contract section 8
   * precondition). Defaults to true; pass false when the caller already knows.
   */
  checkUniqueness?: boolean;
};

/**
 * Rates a puzzle by the highest technique a deterministic, non-searching solver
 * needs to finish it (contract sections 7 and 8).
 */
export function rate(gridIn: ReadonlyArray<number>, opts?: RateOptions): RateResult {
  assertGrid(gridIn);
  let clueCount = 0;
  for (const v of gridIn) if (v !== 0) clueCount++;

  const fail = (reason: RateFailureReason, grid: Grid, log: RatedSolverLogEntry[], metrics: RatingMetrics, tierFloor: Difficulty, highest: RatingTechniqueId | null): RateResult => ({
    ok: false,
    reason,
    tier: null,
    tierFloor,
    highestTechnique: highest,
    techniquesUsed: uniqueTechniques(log),
    log,
    metrics,
    grid,
    clueCount,
  });

  const state = initState(gridIn);
  if (state === null) {
    return fail('invalid_givens', gridIn as Grid, [], emptyMetrics(), 'novice', null);
  }

  if (opts?.checkUniqueness !== false && countSolutionsUpTo2Fast(gridIn) !== 1) {
    return fail('not_unique', gridIn as Grid, [], emptyMetrics(), 'novice', null);
  }

  const log: RatedSolverLogEntry[] = [];
  let placements = 0;
  let eliminations = 0;
  let stallRuns = 0;
  let densitySum = 0;
  let densitySamples = 0;
  let step = 0;

  while (!isSolved(state) && step < MAX_STEPS) {
    if (hasContradiction(state)) {
      return fail(
        'contradiction',
        gridOf(state),
        log,
        finishMetrics(log, placements, eliminations, densitySum, densitySamples, stallRuns),
        'novice',
        highestOf(log),
      );
    }

    const density = candidateDensity(state);
    if (density !== null) {
      densitySum += density;
      densitySamples++;
    }

    let outcome: StepOutcome | null = null;
    for (const technique of PIPELINE) {
      outcome = technique(state);
      if (outcome) break;
    }

    if (!outcome) {
      return fail(
        'beyond_implemented_techniques',
        gridOf(state),
        log,
        finishMetrics(log, placements, eliminations, densitySum, densitySamples, stallRuns),
        STALL_TIER_FLOOR,
        highestOf(log),
      );
    }

    if (techniqueRank(outcome.technique) > SINGLES_RANK_MAX) stallRuns++;
    placements += outcome.placements;
    eliminations += outcome.eliminations;
    log.push({
      step_index: step++,
      technique: outcome.technique,
      placements: outcome.placements,
      eliminations: outcome.eliminations,
      inference_links: 0,
      branch_depth: 0,
      ...(outcome.notes !== undefined ? { notes: outcome.notes } : {}),
    });
  }

  const metrics = finishMetrics(log, placements, eliminations, densitySum, densitySamples, stallRuns);

  if (!isSolved(state)) {
    return fail('beyond_implemented_techniques', gridOf(state), log, metrics, STALL_TIER_FLOOR, highestOf(log));
  }

  const highest = highestOf(log);
  const tier = highest ? TIER_OF_TECHNIQUE[highest] : 'novice';

  return {
    ok: true,
    reason: null,
    tier,
    tierFloor: tier,
    highestTechnique: highest,
    techniquesUsed: uniqueTechniques(log),
    log,
    metrics,
    grid: gridOf(state),
    clueCount,
  };
}

function gridOf(state: State): Grid {
  return Array.from(state.values) as CellValue[];
}

function highestOf(log: readonly RatedSolverLogEntry[]): RatingTechniqueId | null {
  let best: RatingTechniqueId | null = null;
  for (const entry of log) {
    if (best === null || techniqueRank(entry.technique) > techniqueRank(best)) best = entry.technique;
  }
  return best;
}

function uniqueTechniques(log: readonly RatedSolverLogEntry[]): RatingTechniqueId[] {
  const seen = new Set<RatingTechniqueId>();
  for (const entry of log) seen.add(entry.technique);
  return RATING_TECHNIQUE_IDS.filter((id) => seen.has(id));
}

function finishMetrics(
  log: readonly RatedSolverLogEntry[],
  placements: number,
  eliminations: number,
  densitySum: number,
  densitySamples: number,
  stallRuns: number,
): RatingMetrics {
  return {
    steps: log.length,
    placements,
    eliminations,
    avg_candidates_per_empty_cell: densitySamples === 0 ? 0 : densitySum / densitySamples,
    stall_runs: stallRuns,
    backtracking_used: false,
  };
}
