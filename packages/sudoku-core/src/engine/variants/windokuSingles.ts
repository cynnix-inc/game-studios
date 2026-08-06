/**
 * Windoku-aware "singles" propagation: fill every cell that is forced by a
 * naked single (one candidate left in a cell) or a hidden single (one place
 * left for a digit in a row, column, box, or any of the four windows).
 *
 * THIS IS NOT A DIFFICULTY RATING. It answers exactly one question — "does this
 * puzzle fall out to the two easiest techniques alone?" — which is a useful
 * lower bound on how hard a puzzle is, and is what the Windoku clue-count
 * tiers are characterised against in `tests/variants/windokuDifficulty.test.ts`.
 * The full technique rater for the variant is `rateW` in
 * `techniqueSolver/rate.ts`; this probe stays because it is far cheaper and is
 * what the clue ladder's published statistics were measured with.
 *
 * Also useful as a hint primitive: `steps` records what was forced and why.
 */

import { assertGrid, type CellValue, type Grid } from '../grid';
import { ALL_DIGITS_MASK, BOX_OF, COL_OF, ROW_OF, digitOfBit, popcount } from '../bitboard';
import { WBOX_OF, WINDOKU_UNITS, type WindokuUnitKind } from './windokuConstraints';

export type WindokuSinglesStep = {
  cell: number;
  value: CellValue;
  /** Which technique forced it. */
  rule: 'naked-single' | 'hidden-single';
  /** For a hidden single, the unit it was forced in. */
  unit?: { kind: WindokuUnitKind; index: number };
};

export type WindokuSinglesResult = {
  /** True when singles alone completed the grid. */
  solved: boolean;
  /** True when propagation hit a cell with no candidates (contradiction). */
  contradiction: boolean;
  /** The grid after propagation — fully solved when `solved`. */
  grid: Grid;
  /** How many cells singles managed to fill. */
  filled: number;
  /** The forced placements in the order they were made. */
  steps: readonly WindokuSinglesStep[];
};

type Regs = {
  values: Int32Array;
  rows: Int32Array;
  cols: Int32Array;
  boxes: Int32Array;
  wboxes: Int32Array;
};

function candMask(m: Regs, i: number): number {
  let used = m.rows[ROW_OF[i]!]! | m.cols[COL_OF[i]!]! | m.boxes[BOX_OF[i]!]!;
  const w = WBOX_OF[i]!;
  if (w >= 0) used |= m.wboxes[w]!;
  return ALL_DIGITS_MASK & ~used;
}

function place(m: Regs, i: number, bit: number): void {
  m.values[i] = digitOfBit(bit);
  m.rows[ROW_OF[i]!]! |= bit;
  m.cols[COL_OF[i]!]! |= bit;
  m.boxes[BOX_OF[i]!]! |= bit;
  const w = WBOX_OF[i]!;
  if (w >= 0) m.wboxes[w]! |= bit;
}

/**
 * Repeatedly applies naked singles then hidden singles until nothing more is
 * forced. Never guesses, never backtracks.
 */
export function solveWindokuWithSingles(gridIn: ReadonlyArray<number>): WindokuSinglesResult {
  assertGrid(gridIn);

  const m: Regs = {
    values: Int32Array.from(gridIn),
    rows: new Int32Array(9),
    cols: new Int32Array(9),
    boxes: new Int32Array(9),
    wboxes: new Int32Array(4),
  };

  for (let i = 0; i < 81; i++) {
    const v = m.values[i]!;
    if (v !== 0) place(m, i, 1 << (v - 1));
  }

  const steps: WindokuSinglesStep[] = [];
  let filled = 0;
  let contradiction = false;

  outer: for (;;) {
    let progress = false;

    // Naked singles.
    for (let i = 0; i < 81; i++) {
      if (m.values[i]! !== 0) continue;
      const mask = candMask(m, i);
      if (mask === 0) {
        contradiction = true;
        break outer;
      }
      if (popcount(mask) === 1) {
        place(m, i, mask);
        steps.push({ cell: i, value: digitOfBit(mask) as CellValue, rule: 'naked-single' });
        filled++;
        progress = true;
      }
    }
    if (progress) continue;

    // Hidden singles across all 31 units.
    for (const unit of WINDOKU_UNITS) {
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        let spot = -1;
        let seen = false;
        let count = 0;

        for (const i of unit.cells) {
          if (m.values[i]! === d) {
            seen = true;
            break;
          }
          if (m.values[i]! !== 0) continue;
          if ((candMask(m, i) & bit) === 0) continue;
          count++;
          if (count > 1) break;
          spot = i;
        }

        if (seen || count !== 1 || spot < 0) continue;
        place(m, spot, bit);
        steps.push({
          cell: spot,
          value: d as CellValue,
          rule: 'hidden-single',
          unit: { kind: unit.kind, index: unit.index },
        });
        filled++;
        progress = true;
        break;
      }
      if (progress) break;
    }

    if (!progress) break;
  }

  const out = Array.from(m.values) as CellValue[];
  assertGrid(out);

  return {
    solved: !contradiction && out.every((v) => v !== 0),
    contradiction,
    grid: out,
    filled,
    steps,
  };
}
