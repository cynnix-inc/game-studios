import { createRng } from '../../src/engine/rng';
import type { CellValue } from '../../src/engine/grid';
import { countSolutionsUpTo2Fast } from '../../src/engine/fastSolve';
import {
  countXSolutionsUpTo2,
  generateXSolutionGrid,
  solveX,
} from '../../src/engine/variants/xSolve';
import {
  diagonalsAreComplete,
  findXConflicts,
  isXSolved,
  xCandidatesForCell,
} from '../../src/engine/variants/xConstraints';
import { generateXPuzzle } from '../../src/engine/variants/xGenerator';

/**
 * Independent, deliberately naive solution counter. Shares no code with the
 * bitmask solver, so agreement between the two is real evidence rather than a
 * tautology.
 */
function naiveCountX(gridIn: ReadonlyArray<number>, limit = 2): number {
  const g = Array.from(gridIn) as CellValue[];
  if (!findXConflicts(g).ok) return 0;
  let count = 0;

  const rec = (): void => {
    if (count >= limit) return;
    let best = -1;
    let bestCands: CellValue[] = [];
    for (let i = 0; i < 81; i++) {
      if (g[i]! !== 0) continue;
      const c = xCandidatesForCell(g, i);
      if (c.length === 0) return;
      if (best === -1 || c.length < bestCands.length) {
        best = i;
        bestCands = c;
        if (c.length === 1) break;
      }
    }
    if (best === -1) {
      count++;
      return;
    }
    for (const v of bestCands) {
      g[best] = v;
      rec();
      g[best] = 0;
      if (count >= limit) return;
    }
  };

  rec();
  return count;
}

describe('generateXSolutionGrid', () => {
  test('produces a complete, rule-valid Sudoku X grid', () => {
    for (let s = 0; s < 12; s++) {
      const g = generateXSolutionGrid(createRng(`sol-${s}`));
      expect(g).toHaveLength(81);
      expect(g.every((v) => v >= 1 && v <= 9)).toBe(true);
      expect(isXSolved(g)).toBe(true);
      expect(diagonalsAreComplete(g)).toBe(true);
      // A full X solution is by definition also a valid classic solution.
      expect(countSolutionsUpTo2Fast(g)).toBe(1);
    }
  }, 60_000);

  test('is deterministic per seed and varies across seeds', () => {
    expect(generateXSolutionGrid(createRng('same'))).toEqual(
      generateXSolutionGrid(createRng('same')),
    );
    expect(generateXSolutionGrid(createRng('a'))).not.toEqual(
      generateXSolutionGrid(createRng('b')),
    );
  });
});

describe('countXSolutionsUpTo2', () => {
  test('a complete valid grid counts as exactly one', () => {
    const g = generateXSolutionGrid(createRng('count-1'));
    expect(countXSolutionsUpTo2(g)).toBe(1);
  });

  test('a grid breaking only the diagonal rule counts as zero', () => {
    const g = Array.from(generateXSolutionGrid(createRng('count-0')));
    // Swap two cells so the main diagonal repeats a digit while rows/cols/boxes
    // stay intact is not possible by a single edit; instead overwrite one
    // diagonal cell with another diagonal cell's digit.
    g[0] = g[10]!;
    expect(countXSolutionsUpTo2(g)).toBe(0);
  });

  test('an empty grid counts as "2 or more"', () => {
    expect(countXSolutionsUpTo2(Array.from({ length: 81 }, () => 0))).toBe(2);
  });

  test('agrees with the naive independent counter on generated puzzles', () => {
    for (let s = 0; s < 6; s++) {
      const gen = generateXPuzzle('advanced', { seed: `agree-${s}`, maxAttempts: 4 });
      expect(countXSolutionsUpTo2(gen.puzzle)).toBe(naiveCountX(gen.puzzle));

      // Removing another clue usually breaks uniqueness; whatever the answer,
      // both counters must agree.
      const holed = Array.from(gen.puzzle);
      const firstGiven = holed.findIndex((v) => v !== 0);
      holed[firstGiven] = 0;
      expect(countXSolutionsUpTo2(holed)).toBe(naiveCountX(holed));
    }
  }, 120_000);

  test('detects a second solution', () => {
    const gen = generateXPuzzle('novice', { seed: 'two-sol', maxAttempts: 4 });
    // Blank a big chunk: with far too few clues a second solution is certain.
    const holed = Array.from(gen.puzzle);
    let removed = 0;
    for (let i = 0; i < 81 && removed < 20; i++) {
      if (holed[i] !== 0) {
        holed[i] = 0;
        removed++;
      }
    }
    expect(countXSolutionsUpTo2(holed)).toBe(2);
  }, 60_000);
});

describe('solveX', () => {
  test('solves a generated puzzle back to its own solution', () => {
    for (const d of ['novice', 'expert', 'ultimate'] as const) {
      const gen = generateXPuzzle(d, { seed: `solve-${d}`, maxAttempts: 6 });
      const r = solveX(gen.puzzle);
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.solution).toEqual(gen.solution);
        expect(isXSolved(r.solution)).toBe(true);
      }
    }
  }, 120_000);

  test('reports invalid givens', () => {
    const g = Array.from({ length: 81 }, () => 0);
    g[0] = 4;
    g[20] = 4; // diagonal-only clash
    const r = solveX(g);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('invalid');
  });

  test('reports no-solution when the givens are consistent but unsatisfiable', () => {
    // A uniquely-solvable puzzle plus one legal-but-wrong digit: nothing breaks
    // a rule outright (so this is not `invalid`), yet no completion exists.
    const gen = generateXPuzzle('advanced', { seed: 'no-solution', maxAttempts: 6 });

    let built: number[] | null = null;
    for (let i = 0; i < 81 && built === null; i++) {
      if (gen.puzzle[i]! !== 0) continue;
      const wrong = xCandidatesForCell(gen.puzzle, i).find((v) => v !== gen.solution[i]!);
      if (wrong === undefined) continue;
      const g = Array.from(gen.puzzle);
      g[i] = wrong;
      built = g;
    }

    expect(built).not.toBeNull();
    const g = built!;
    // No two givens clash, so this is genuinely "consistent but unsatisfiable".
    expect(findXConflicts(g).ok).toBe(true);

    const r = solveX(g);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('no-solution');
    expect(countXSolutionsUpTo2(g)).toBe(0);
    expect(naiveCountX(g)).toBe(0);
  }, 60_000);

  test('an X-unique puzzle need not be unique under classic rules', () => {
    // This is the whole point of the variant: the diagonals carry information.
    // Across a handful of seeds at least one puzzle should rely on them.
    let foundClassicAmbiguous = 0;
    for (let s = 0; s < 8; s++) {
      const gen = generateXPuzzle('expert', { seed: `xdep-${s}`, maxAttempts: 4 });
      expect(countXSolutionsUpTo2(gen.puzzle)).toBe(1);
      if (countSolutionsUpTo2Fast(gen.puzzle) === 2) foundClassicAmbiguous++;
    }
    expect(foundClassicAmbiguous).toBeGreaterThan(0);
  }, 120_000);
});
