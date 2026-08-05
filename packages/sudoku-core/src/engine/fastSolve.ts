import { assertGrid, type CellValue, type Grid } from './grid';
import { ALL_DIGITS_MASK, BOX_OF, COL_OF, ROW_OF, digitOfBit, popcount } from './bitboard';
import type { Rng } from './rng';

/**
 * Bitmask solvers used by the newer generation paths.
 *
 * `countSolutionsUpTo2Fast` is behaviourally identical to
 * `countSolutionsUpTo2` in `uniqueness.ts` (same exact 0/1/2 answer) but two to
 * three orders of magnitude faster, which is what makes it viable to check
 * uniqueness after *every* clue removal. The slow version is deliberately left
 * untouched because it sits on the frozen daily-puzzle path.
 */

type Masks = {
  values: Int32Array;
  rows: Int32Array;
  cols: Int32Array;
  boxes: Int32Array;
};

function buildMasks(gridIn: ReadonlyArray<number>): Masks | null {
  const values = Int32Array.from(gridIn);
  const rows = new Int32Array(9);
  const cols = new Int32Array(9);
  const boxes = new Int32Array(9);

  for (let i = 0; i < 81; i++) {
    const v = values[i]!;
    if (v === 0) continue;
    const bit = 1 << (v - 1);
    const r = ROW_OF[i]!;
    const c = COL_OF[i]!;
    const b = BOX_OF[i]!;
    if ((rows[r]! & bit) !== 0 || (cols[c]! & bit) !== 0 || (boxes[b]! & bit) !== 0) return null;
    rows[r]! |= bit;
    cols[c]! |= bit;
    boxes[b]! |= bit;
  }

  return { values, rows, cols, boxes };
}

function candidateMask(m: Masks, i: number): number {
  return ALL_DIGITS_MASK & ~(m.rows[ROW_OF[i]!]! | m.cols[COL_OF[i]!]! | m.boxes[BOX_OF[i]!]!);
}

/**
 * Counts solutions up to 2 (0, 1, or "2 or more"). Deterministic; identical
 * results to `countSolutionsUpTo2`.
 */
export function countSolutionsUpTo2Fast(gridIn: ReadonlyArray<number>): 0 | 1 | 2 {
  assertGrid(gridIn);
  const m = buildMasks(gridIn);
  if (m === null) return 0;

  let count = 0;

  const recurse = (): void => {
    let best = -1;
    let bestMask = 0;
    let bestCount = 10;

    for (let i = 0; i < 81; i++) {
      if (m.values[i]! !== 0) continue;
      const mask = candidateMask(m, i);
      if (mask === 0) return;
      const n = popcount(mask);
      if (n < bestCount) {
        best = i;
        bestMask = mask;
        bestCount = n;
        if (n === 1) break;
      }
    }

    if (best === -1) {
      count = count === 0 ? 1 : 2;
      return;
    }

    const r = ROW_OF[best]!;
    const c = COL_OF[best]!;
    const b = BOX_OF[best]!;

    let mask = bestMask;
    while (mask !== 0) {
      const bit = mask & -mask;
      mask ^= bit;

      m.values[best] = digitOfBit(bit);
      m.rows[r]! |= bit;
      m.cols[c]! |= bit;
      m.boxes[b]! |= bit;

      recurse();

      m.values[best] = 0;
      m.rows[r]! ^= bit;
      m.cols[c]! ^= bit;
      m.boxes[b]! ^= bit;

      if (count >= 2) return;
    }
  };

  recurse();
  if (count <= 0) return 0;
  if (count === 1) return 1;
  return 2;
}

/**
 * Builds a complete, valid solution grid using randomized minimum-remaining-values
 * backtracking. Deterministic for a given `Rng`.
 */
export function generateSolutionGrid(rng: Rng): Grid {
  const m: Masks = {
    values: new Int32Array(81),
    rows: new Int32Array(9),
    cols: new Int32Array(9),
    boxes: new Int32Array(9),
  };

  const recurse = (): boolean => {
    let best = -1;
    let bestMask = 0;
    let bestCount = 10;

    for (let i = 0; i < 81; i++) {
      if (m.values[i]! !== 0) continue;
      const mask = candidateMask(m, i);
      if (mask === 0) return false;
      const n = popcount(mask);
      if (n < bestCount) {
        best = i;
        bestMask = mask;
        bestCount = n;
        if (n === 1) break;
      }
    }

    if (best === -1) return true;

    const r = ROW_OF[best]!;
    const c = COL_OF[best]!;
    const b = BOX_OF[best]!;

    const bits: number[] = [];
    let mask = bestMask;
    while (mask !== 0) {
      const bit = mask & -mask;
      mask ^= bit;
      bits.push(bit);
    }

    for (const bit of rng.shuffle(bits)) {
      m.values[best] = digitOfBit(bit);
      m.rows[r]! |= bit;
      m.cols[c]! |= bit;
      m.boxes[b]! |= bit;

      if (recurse()) return true;

      m.values[best] = 0;
      m.rows[r]! ^= bit;
      m.cols[c]! ^= bit;
      m.boxes[b]! ^= bit;
    }

    return false;
  };

  if (!recurse()) throw new Error('Failed to generate a solved grid');

  const out = Array.from(m.values) as CellValue[];
  assertGrid(out);
  return out;
}
