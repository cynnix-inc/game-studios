/**
 * Windoku solver and solution counter.
 *
 * These are the window-aware equivalents of `fastSolve.ts`
 * (`countSolutionsUpTo2Fast` / `generateSolutionGrid`), using the same 9-bit
 * candidate-mask + minimum-remaining-values approach with four extra mask
 * registers for the windows. Fast enough to re-check uniqueness after every
 * single clue removal, which is what `windokuGenerator.ts` relies on.
 *
 * Nothing here touches the classic solvers; Windoku is a separate path.
 */

import { assertGrid, type CellValue, type Grid } from '../grid';
import { ALL_DIGITS_MASK, BOX_OF, COL_OF, ROW_OF, digitOfBit, popcount } from '../bitboard';
import type { Rng } from '../rng';
import { WBOX_OF } from './windokuConstraints';

type WindokuMasks = {
  values: Int32Array;
  rows: Int32Array;
  cols: Int32Array;
  boxes: Int32Array;
  /** One register per window; a cell is in at most one (they are disjoint). */
  wboxes: Int32Array;
};

function emptyMasks(): WindokuMasks {
  return {
    values: new Int32Array(81),
    rows: new Int32Array(9),
    cols: new Int32Array(9),
    boxes: new Int32Array(9),
    wboxes: new Int32Array(4),
  };
}

/** Returns null when the given clues already break a Windoku rule. */
function buildWindokuMasks(gridIn: ReadonlyArray<number>): WindokuMasks | null {
  const m = emptyMasks();
  m.values = Int32Array.from(gridIn);

  for (let i = 0; i < 81; i++) {
    const v = m.values[i]!;
    if (v === 0) continue;
    const bit = 1 << (v - 1);
    const r = ROW_OF[i]!;
    const c = COL_OF[i]!;
    const b = BOX_OF[i]!;
    const w = WBOX_OF[i]!;
    if ((m.rows[r]! & bit) !== 0 || (m.cols[c]! & bit) !== 0 || (m.boxes[b]! & bit) !== 0) {
      return null;
    }
    if (w >= 0 && (m.wboxes[w]! & bit) !== 0) return null;

    m.rows[r]! |= bit;
    m.cols[c]! |= bit;
    m.boxes[b]! |= bit;
    if (w >= 0) m.wboxes[w]! |= bit;
  }

  return m;
}

function windokuCandidateMask(m: WindokuMasks, i: number): number {
  let used = m.rows[ROW_OF[i]!]! | m.cols[COL_OF[i]!]! | m.boxes[BOX_OF[i]!]!;
  const w = WBOX_OF[i]!;
  if (w >= 0) used |= m.wboxes[w]!;
  return ALL_DIGITS_MASK & ~used;
}

function placeBit(m: WindokuMasks, i: number, bit: number): void {
  m.values[i] = digitOfBit(bit);
  m.rows[ROW_OF[i]!]! |= bit;
  m.cols[COL_OF[i]!]! |= bit;
  m.boxes[BOX_OF[i]!]! |= bit;
  const w = WBOX_OF[i]!;
  if (w >= 0) m.wboxes[w]! |= bit;
}

function unplaceBit(m: WindokuMasks, i: number, bit: number): void {
  m.values[i] = 0;
  m.rows[ROW_OF[i]!]! ^= bit;
  m.cols[COL_OF[i]!]! ^= bit;
  m.boxes[BOX_OF[i]!]! ^= bit;
  const w = WBOX_OF[i]!;
  if (w >= 0) m.wboxes[w]! ^= bit;
}

/**
 * Picks the empty cell with the fewest candidates.
 * Returns -1 when the grid is full, -2 when some empty cell has no candidates.
 */
function pickBest(m: WindokuMasks): { idx: number; mask: number } {
  let best = -1;
  let bestMask = 0;
  let bestCount = 10;

  for (let i = 0; i < 81; i++) {
    if (m.values[i]! !== 0) continue;
    const mask = windokuCandidateMask(m, i);
    if (mask === 0) return { idx: -2, mask: 0 };
    const n = popcount(mask);
    if (n < bestCount) {
      best = i;
      bestMask = mask;
      bestCount = n;
      if (n === 1) break;
    }
  }

  return { idx: best, mask: bestMask };
}

/**
 * Counts Windoku solutions up to 2 (0, 1, or 2 meaning "2 or more").
 * Deterministic. This is the uniqueness oracle for the variant.
 */
export function countWindokuSolutionsUpTo2(gridIn: ReadonlyArray<number>): 0 | 1 | 2 {
  assertGrid(gridIn);
  const m = buildWindokuMasks(gridIn);
  if (m === null) return 0;

  let count = 0;

  const recurse = (): void => {
    const { idx, mask: bestMask } = pickBest(m);
    if (idx === -2) return;
    if (idx === -1) {
      count = count === 0 ? 1 : 2;
      return;
    }

    let mask = bestMask;
    while (mask !== 0) {
      const bit = mask & -mask;
      mask ^= bit;

      placeBit(m, idx, bit);
      recurse();
      unplaceBit(m, idx, bit);

      if (count >= 2) return;
    }
  };

  recurse();
  if (count <= 0) return 0;
  if (count === 1) return 1;
  return 2;
}

export type WindokuSolveResult =
  | { ok: true; solution: Grid }
  | { ok: false; reason: 'invalid' | 'no-solution' };

/**
 * Solves a Windoku grid. Deterministic — returns the first solution in the
 * solver's fixed search order, which for a unique puzzle is the only one.
 */
export function solveWindoku(gridIn: ReadonlyArray<number>): WindokuSolveResult {
  assertGrid(gridIn);
  const m = buildWindokuMasks(gridIn);
  if (m === null) return { ok: false, reason: 'invalid' };

  const recurse = (): boolean => {
    const { idx, mask: bestMask } = pickBest(m);
    if (idx === -2) return false;
    if (idx === -1) return true;

    let mask = bestMask;
    while (mask !== 0) {
      const bit = mask & -mask;
      mask ^= bit;

      placeBit(m, idx, bit);
      if (recurse()) return true;
      unplaceBit(m, idx, bit);
    }
    return false;
  };

  if (!recurse()) return { ok: false, reason: 'no-solution' };

  const out = Array.from(m.values) as CellValue[];
  assertGrid(out);
  return { ok: true, solution: out };
}

/**
 * Builds a complete, valid Windoku solution grid (all rows, columns, boxes and
 * all four windows hold 1..9). Deterministic for a given `Rng`.
 */
export function generateWindokuSolutionGrid(rng: Rng): Grid {
  const m = emptyMasks();

  const recurse = (): boolean => {
    const { idx, mask: bestMask } = pickBest(m);
    if (idx === -2) return false;
    if (idx === -1) return true;

    const bits: number[] = [];
    let mask = bestMask;
    while (mask !== 0) {
      const bit = mask & -mask;
      mask ^= bit;
      bits.push(bit);
    }

    for (const bit of rng.shuffle(bits)) {
      placeBit(m, idx, bit);
      if (recurse()) return true;
      unplaceBit(m, idx, bit);
    }

    return false;
  };

  if (!recurse()) throw new Error('Failed to generate a solved Windoku grid');

  const out = Array.from(m.values) as CellValue[];
  assertGrid(out);
  return out;
}
