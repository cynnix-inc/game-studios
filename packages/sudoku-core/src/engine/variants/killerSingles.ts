/**
 * Killer-aware "singles" propagation: fill every cell forced by a naked single (one candidate
 * left) or a hidden single (one place left for a digit in a row, column or box).
 *
 * THIS IS NOT A DIFFICULTY RATING. It answers one question — "does this puzzle fall out to the
 * easiest reasoning alone?" — which is a lower bound on difficulty and is what the Killer cage
 * ladder is characterised against in `tests/variants/killerDifficulty.test.ts`. There is no
 * technique rater for this variant (see `killerGenerator.ts`), so this probe is the only
 * difficulty instrument it has, and the tier copy claims nothing more.
 *
 * One thing to be clear about: "naked single" here is doing more work than in classic, because the
 * candidate set already has the cage arithmetic applied. A cell in a 4-in-two cage next to a
 * placed 1 is a naked single by cage reasoning alone. That is the correct lower bound for THIS
 * variant — it is what an attentive player spots first — but it means these percentages are not
 * comparable with the other variants' figures.
 */

import { assertGrid, type CellValue, type Grid } from '../grid';
import {
  ALL_DIGITS_MASK,
  BOX_OF,
  COL_OF,
  ROW_OF,
  UNITS,
  digitOfBit,
  popcount,
  type UnitKind,
} from '../bitboard';
import { cageCandidateMask, type KillerCages } from './killerConstraints';

export type KillerSinglesStep = {
  cell: number;
  value: CellValue;
  rule: 'naked-single' | 'hidden-single';
  unit?: { kind: UnitKind; index: number };
};

export type KillerSinglesResult = {
  solved: boolean;
  contradiction: boolean;
  grid: Grid;
  filled: number;
  steps: readonly KillerSinglesStep[];
};

type Regs = {
  values: Int32Array;
  rows: Int32Array;
  cols: Int32Array;
  boxes: Int32Array;
  cageUsed: Int32Array;
  cageRemaining: Int32Array;
  cageEmpty: Int32Array;
  cageOf: Int32Array;
};

function candMask(m: Regs, i: number): number {
  const used = m.rows[ROW_OF[i]!]! | m.cols[COL_OF[i]!]! | m.boxes[BOX_OF[i]!]!;
  let mask = ALL_DIGITS_MASK & ~used;
  const ci = m.cageOf[i]!;
  if (ci >= 0) mask &= cageCandidateMask(m.cageEmpty[ci]!, m.cageRemaining[ci]!, m.cageUsed[ci]!);
  return mask;
}

function place(m: Regs, i: number, bit: number): void {
  const v = digitOfBit(bit);
  m.values[i] = v;
  m.rows[ROW_OF[i]!]! |= bit;
  m.cols[COL_OF[i]!]! |= bit;
  m.boxes[BOX_OF[i]!]! |= bit;
  const ci = m.cageOf[i]!;
  if (ci >= 0) {
    m.cageUsed[ci]! |= bit;
    m.cageRemaining[ci]! -= v;
    m.cageEmpty[ci]! -= 1;
  }
}

/** Repeatedly applies naked then hidden singles until nothing more is forced. Never guesses. */
export function solveKillerWithSingles(
  gridIn: ReadonlyArray<number>,
  cages: KillerCages,
  cageOf: ReadonlyArray<number>,
): KillerSinglesResult {
  assertGrid(gridIn);

  const m: Regs = {
    values: Int32Array.from(gridIn),
    rows: new Int32Array(9),
    cols: new Int32Array(9),
    boxes: new Int32Array(9),
    cageUsed: new Int32Array(cages.length),
    cageRemaining: Int32Array.from(cages.map((c) => c.sum)),
    cageEmpty: Int32Array.from(cages.map((c) => c.cells.length)),
    cageOf: Int32Array.from(cageOf),
  };

  for (let i = 0; i < 81; i++) {
    const v = m.values[i]!;
    if (v !== 0) place(m, i, 1 << (v - 1));
  }

  const steps: KillerSinglesStep[] = [];
  let filled = 0;
  let contradiction = false;

  outer: for (;;) {
    let progress = false;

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

    for (const unit of UNITS) {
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
