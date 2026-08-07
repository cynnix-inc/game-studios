/**
 * Even/Odd solver and solution counter.
 *
 * The parity-aware equivalents of `fastSolve.ts`
 * (`countSolutionsUpTo2Fast` / `generateSolutionGrid`), using the same 9-bit
 * candidate-mask + minimum-remaining-values approach. Fast enough to re-check
 * uniqueness after every single clue removal, which is what
 * `evenOddGenerator.ts` relies on.
 *
 * There are no extra mask registers here — unlike Windoku, Even/Odd adds no
 * unit. The whole variant lives in ONE line of `candidateMask`: the classic
 * candidate set is intersected with the cell's allowed parity mask. That is
 * also why every function takes `marks` alongside the grid; the constraint is
 * puzzle data, not geometry (see evenOddConstraints.ts).
 *
 * Nothing here touches the classic solvers; Even/Odd is a separate path.
 */

import { assertGrid, type CellValue, type Grid } from '../grid';
import { ALL_DIGITS_MASK, BOX_OF, COL_OF, ROW_OF, digitOfBit, popcount } from '../bitboard';
import { generateSolutionGrid } from '../fastSolve';
import type { Rng } from '../rng';
import { allowedMaskForCell, marksFromSolution, type EvenOddMarks } from './evenOddConstraints';

type EvenOddMasks = {
  values: Int32Array;
  rows: Int32Array;
  cols: Int32Array;
  boxes: Int32Array;
  /** Per-cell parity restriction, precomputed once from the marks. */
  allowed: Int32Array;
};

function emptyMasks(marks: EvenOddMarks): EvenOddMasks {
  const allowed = new Int32Array(81);
  for (let i = 0; i < 81; i++) allowed[i] = allowedMaskForCell(marks, i);
  return {
    values: new Int32Array(81),
    rows: new Int32Array(9),
    cols: new Int32Array(9),
    boxes: new Int32Array(9),
    allowed,
  };
}

/** Returns null when the given clues already break an Even/Odd rule. */
function buildEvenOddMasks(
  gridIn: ReadonlyArray<number>,
  marks: EvenOddMarks,
): EvenOddMasks | null {
  const m = emptyMasks(marks);
  m.values = Int32Array.from(gridIn);

  for (let i = 0; i < 81; i++) {
    const v = m.values[i]!;
    if (v === 0) continue;
    const bit = 1 << (v - 1);
    // A given of the wrong parity is as invalid as a repeated digit.
    if ((m.allowed[i]! & bit) === 0) return null;

    const r = ROW_OF[i]!;
    const c = COL_OF[i]!;
    const b = BOX_OF[i]!;
    if ((m.rows[r]! & bit) !== 0 || (m.cols[c]! & bit) !== 0 || (m.boxes[b]! & bit) !== 0) {
      return null;
    }

    m.rows[r]! |= bit;
    m.cols[c]! |= bit;
    m.boxes[b]! |= bit;
  }

  return m;
}

function evenOddCandidateMask(m: EvenOddMasks, i: number): number {
  const used = m.rows[ROW_OF[i]!]! | m.cols[COL_OF[i]!]! | m.boxes[BOX_OF[i]!]!;
  return ALL_DIGITS_MASK & m.allowed[i]! & ~used;
}

function placeBit(m: EvenOddMasks, i: number, bit: number): void {
  m.values[i] = digitOfBit(bit);
  m.rows[ROW_OF[i]!]! |= bit;
  m.cols[COL_OF[i]!]! |= bit;
  m.boxes[BOX_OF[i]!]! |= bit;
}

function unplaceBit(m: EvenOddMasks, i: number, bit: number): void {
  m.values[i] = 0;
  m.rows[ROW_OF[i]!]! ^= bit;
  m.cols[COL_OF[i]!]! ^= bit;
  m.boxes[BOX_OF[i]!]! ^= bit;
}

/**
 * Picks the empty cell with the fewest candidates.
 * Returns -1 when the grid is full, -2 when some empty cell has no candidates.
 */
function pickBest(m: EvenOddMasks): { idx: number; mask: number } {
  let best = -1;
  let bestMask = 0;
  let bestCount = 10;

  for (let i = 0; i < 81; i++) {
    if (m.values[i]! !== 0) continue;
    const mask = evenOddCandidateMask(m, i);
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
 * Counts Even/Odd solutions up to 2 (0, 1, or 2 meaning "2 or more").
 * Deterministic. This is the uniqueness oracle for the variant.
 */
export function countEvenOddSolutionsUpTo2(
  gridIn: ReadonlyArray<number>,
  marks: EvenOddMarks,
): 0 | 1 | 2 {
  assertGrid(gridIn);
  const m = buildEvenOddMasks(gridIn, marks);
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

export type EvenOddSolveResult =
  | { ok: true; solution: Grid }
  | { ok: false; reason: 'invalid' | 'no-solution' };

/**
 * Solves an Even/Odd grid. Deterministic — returns the first solution in the
 * solver's fixed search order, which for a unique puzzle is the only one.
 */
export function solveEvenOdd(
  gridIn: ReadonlyArray<number>,
  marks: EvenOddMarks,
): EvenOddSolveResult {
  assertGrid(gridIn);
  const m = buildEvenOddMasks(gridIn, marks);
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

export type EvenOddSolution = {
  solution: Grid;
  /** Derived from `solution`; exactly 36 cells are marked even. */
  marks: EvenOddMarks;
};

/**
 * Builds a complete Even/Odd solution and the marks that go with it.
 * Deterministic for a given `Rng`.
 *
 * Note what is NOT here: no parity-aware search. Because the marks are read off
 * the finished grid, EVERY valid classic solution is a valid Even/Odd solution,
 * so this reuses the classic `generateSolutionGrid` outright. Trying to satisfy
 * a parity pattern chosen up front would be strictly harder and would buy
 * nothing — and could be asked for an impossible pattern.
 */
export function generateEvenOddSolution(rng: Rng): EvenOddSolution {
  const solution = generateSolutionGrid(rng);
  assertGrid(solution);
  return { solution, marks: marksFromSolution(solution) };
}
