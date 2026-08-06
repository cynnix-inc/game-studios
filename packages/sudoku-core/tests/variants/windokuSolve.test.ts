import { createRng } from '../../src/engine/rng';
import type { CellValue } from '../../src/engine/grid';
import { countSolutionsUpTo2Fast } from '../../src/engine/fastSolve';
import {
  countWindokuSolutionsUpTo2,
  generateWindokuSolutionGrid,
  solveWindoku,
} from '../../src/engine/variants/windokuSolve';
import {
  findWindokuConflicts,
  isWindokuSolved,
  windokuBoxesAreComplete,
  windokuCandidatesForCell,
} from '../../src/engine/variants/windokuConstraints';
import { generateWindokuPuzzle } from '../../src/engine/variants/windokuGenerator';

/**
 * Independent, deliberately naive solution counter. Shares no code with the
 * bitmask solver, so agreement between the two is real evidence rather than a
 * tautology.
 */
function naiveCountWindoku(gridIn: ReadonlyArray<number>, limit = 2): number {
  const g = Array.from(gridIn) as CellValue[];
  if (!findWindokuConflicts(g).ok) return 0;
  let count = 0;

  const rec = (): void => {
    if (count >= limit) return;
    let best = -1;
    let bestCands: CellValue[] = [];
    for (let i = 0; i < 81; i++) {
      if (g[i]! !== 0) continue;
      const c = windokuCandidatesForCell(g, i);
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

describe('generateWindokuSolutionGrid', () => {
  test('produces a complete, rule-valid Windoku grid', () => {
    for (let s = 0; s < 12; s++) {
      const g = generateWindokuSolutionGrid(createRng(`sol-${s}`));
      expect(g).toHaveLength(81);
      expect(g.every((v) => v >= 1 && v <= 9)).toBe(true);
      expect(isWindokuSolved(g)).toBe(true);
      expect(windokuBoxesAreComplete(g)).toBe(true);
      // A full Windoku solution is by definition also a valid classic solution.
      expect(countSolutionsUpTo2Fast(g)).toBe(1);
    }
  }, 60_000);

  test('is deterministic per seed and varies across seeds', () => {
    expect(generateWindokuSolutionGrid(createRng('same'))).toEqual(
      generateWindokuSolutionGrid(createRng('same')),
    );
    expect(generateWindokuSolutionGrid(createRng('a'))).not.toEqual(
      generateWindokuSolutionGrid(createRng('b')),
    );
  });
});

describe('countWindokuSolutionsUpTo2', () => {
  test('a complete valid grid counts as exactly one', () => {
    const g = generateWindokuSolutionGrid(createRng('count-1'));
    expect(countWindokuSolutionsUpTo2(g)).toBe(1);
  });

  test('a grid breaking only the window rule counts as zero', () => {
    const g = Array.from(generateWindokuSolutionGrid(createRng('count-0')));
    // Overwrite one window cell with another window cell's digit: r1c1 takes
    // r3c3's value — different row, column and box, so only the window breaks.
    g[10] = g[30]!;
    expect(countWindokuSolutionsUpTo2(g)).toBe(0);
  });

  test('an empty grid counts as "2 or more"', () => {
    expect(countWindokuSolutionsUpTo2(Array.from({ length: 81 }, () => 0))).toBe(2);
  });

  test('agrees with the naive independent counter on generated puzzles', () => {
    for (let s = 0; s < 6; s++) {
      const gen = generateWindokuPuzzle('advanced', { seed: `agree-${s}`, maxAttempts: 4 });
      expect(countWindokuSolutionsUpTo2(gen.puzzle)).toBe(naiveCountWindoku(gen.puzzle));

      // Removing another clue usually breaks uniqueness; whatever the answer,
      // both counters must agree.
      const holed = Array.from(gen.puzzle);
      const firstGiven = holed.findIndex((v) => v !== 0);
      holed[firstGiven] = 0;
      expect(countWindokuSolutionsUpTo2(holed)).toBe(naiveCountWindoku(holed));
    }
  }, 120_000);

  test('detects a second solution', () => {
    const gen = generateWindokuPuzzle('novice', { seed: 'two-sol', maxAttempts: 4 });
    // Blank a big chunk: with far too few clues a second solution is certain.
    const holed = Array.from(gen.puzzle);
    let removed = 0;
    for (let i = 0; i < 81 && removed < 20; i++) {
      if (holed[i] !== 0) {
        holed[i] = 0;
        removed++;
      }
    }
    expect(countWindokuSolutionsUpTo2(holed)).toBe(2);
  }, 60_000);
});

describe('solveWindoku', () => {
  test('solves a generated puzzle back to its own solution', () => {
    for (const d of ['novice', 'expert', 'ultimate'] as const) {
      const gen = generateWindokuPuzzle(d, { seed: `solve-${d}`, maxAttempts: 6 });
      const r = solveWindoku(gen.puzzle);
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.solution).toEqual(gen.solution);
        expect(isWindokuSolved(r.solution)).toBe(true);
      }
    }
  }, 120_000);

  test('reports invalid givens', () => {
    const g = Array.from({ length: 81 }, () => 0);
    g[10] = 4;
    g[30] = 4; // window-only clash
    const r = solveWindoku(g);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('invalid');
  });

  test('reports no-solution when the givens are consistent but unsatisfiable', () => {
    // A uniquely-solvable puzzle plus one legal-but-wrong digit: nothing breaks
    // a rule outright (so this is not `invalid`), yet no completion exists.
    const gen = generateWindokuPuzzle('advanced', { seed: 'no-solution', maxAttempts: 6 });

    let built: number[] | null = null;
    for (let i = 0; i < 81 && built === null; i++) {
      if (gen.puzzle[i]! !== 0) continue;
      const wrong = windokuCandidatesForCell(gen.puzzle, i).find((v) => v !== gen.solution[i]!);
      if (wrong === undefined) continue;
      const g = Array.from(gen.puzzle);
      g[i] = wrong;
      built = g;
    }

    expect(built).not.toBeNull();
    const g = built!;
    // No two givens clash, so this is genuinely "consistent but unsatisfiable".
    expect(findWindokuConflicts(g).ok).toBe(true);

    const r = solveWindoku(g);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('no-solution');
    expect(countWindokuSolutionsUpTo2(g)).toBe(0);
    expect(naiveCountWindoku(g)).toBe(0);
  }, 60_000);

  test('a Windoku-unique puzzle need not be unique under classic rules', () => {
    // This is the whole point of the variant: the windows carry information.
    // Across a handful of seeds at least one puzzle should rely on them.
    let foundClassicAmbiguous = 0;
    for (let s = 0; s < 8; s++) {
      const gen = generateWindokuPuzzle('expert', { seed: `wdep-${s}`, maxAttempts: 4 });
      expect(countWindokuSolutionsUpTo2(gen.puzzle)).toBe(1);
      if (countSolutionsUpTo2Fast(gen.puzzle) === 2) foundClassicAmbiguous++;
    }
    expect(foundClassicAmbiguous).toBeGreaterThan(0);
  }, 120_000);
});
