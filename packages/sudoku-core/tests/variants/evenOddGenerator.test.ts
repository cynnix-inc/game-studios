import {
  EVEN_ODD_DIFFICULTIES,
  generateEvenOddPuzzle,
  givensForEvenOddDifficulty,
} from '../../src/engine/variants/evenOddGenerator';
import { countEvenOddSolutionsUpTo2, solveEvenOdd } from '../../src/engine/variants/evenOddSolve';
import {
  EVEN_CELL_COUNT,
  findEvenOddConflicts,
  isEvenDigit,
  isEvenOddSolved,
  marksFromSolution,
} from '../../src/engine/variants/evenOddConstraints';
import { givensForWindokuDifficulty } from '../../src/engine/variants/windokuGenerator';
import { generateWindokuPuzzle } from '../../src/engine/variants/windokuGenerator';
import { generateXPuzzle } from '../../src/engine/variants/xGenerator';

const SEEDS = ['g1', 'g2', 'g3'];

describe('generateEvenOddPuzzle: the guarantees', () => {
  test.each(EVEN_ODD_DIFFICULTIES)('%s: every seed yields a truthful, unique puzzle', (difficulty) => {
    for (const seed of SEEDS) {
      const p = generateEvenOddPuzzle(difficulty, { seed });

      // The headline guarantee: exactly one solution UNDER THE RETURNED MARKS.
      expect(countEvenOddSolutionsUpTo2(p.puzzle, p.marks)).toBe(1);

      // The solution is a real Even/Odd solution and the marks are its own.
      expect(isEvenOddSolved(p.solution, p.marks)).toBe(true);
      expect(p.marks).toEqual(marksFromSolution(p.solution));
      expect(p.marks.filter(Boolean)).toHaveLength(EVEN_CELL_COUNT);

      // The puzzle agrees with the solution wherever it has a digit.
      for (let i = 0; i < 81; i++) {
        if (p.puzzle[i] !== 0) expect(p.puzzle[i]).toBe(p.solution[i]);
      }

      // The advertised bookkeeping is true, not approximate.
      expect(p.givensMask).toEqual(p.puzzle.map((v) => v !== 0));
      expect(p.givens).toBe(p.puzzle.filter((v) => v !== 0).length);
      expect(p.variant).toBe('even-odd');
      expect(p.difficulty).toBe(difficulty);

      // No rule is broken by the clues themselves.
      expect(findEvenOddConflicts(p.puzzle, p.marks).ok).toBe(true);

      // Solving it gets back exactly the advertised solution.
      const solved = solveEvenOdd(p.puzzle, p.marks);
      expect(solved.ok).toBe(true);
      if (solved.ok) expect(solved.solution).toEqual(p.solution);
    }
  }, 300_000);

  test.each(EVEN_ODD_DIFFICULTIES)('%s: hits its clue target exactly', (difficulty) => {
    for (const seed of SEEDS) {
      const p = generateEvenOddPuzzle(difficulty, { seed });
      expect(p.metClueTarget).toBe(true);
      expect(p.givens).toBe(givensForEvenOddDifficulty(difficulty));
    }
  }, 300_000);

  it('every clue is load-bearing: restoring one can never break uniqueness', () => {
    const p = generateEvenOddPuzzle('expert', { seed: 'restore' });
    const grid = p.puzzle.slice() as number[];
    for (let i = 0; i < 81; i++) {
      if (grid[i] !== 0) continue;
      grid[i] = p.solution[i]!;
      expect(countEvenOddSolutionsUpTo2(grid, p.marks)).toBe(1);
      grid[i] = 0;
    }
  }, 120_000);

  it('the dug board is critical: removing any remaining clue admits a second solution', () => {
    // Not required by the contract (the dig stops at the clue target, not at
    // criticality) but it is what a target-reaching dig should produce at the
    // hardest tier, and it would catch a dig that stopped checking.
    const p = generateEvenOddPuzzle('ultimate', { seed: 'critical' });
    const grid = p.puzzle.slice() as number[];
    let removable = 0;
    for (let i = 0; i < 81; i++) {
      if (grid[i] === 0) continue;
      const backup = grid[i]!;
      grid[i] = 0;
      if (countEvenOddSolutionsUpTo2(grid, p.marks) === 1) removable++;
      grid[i] = backup;
    }
    expect(removable).toBe(0);
  }, 120_000);
});

describe('the clue ladder', () => {
  it('is strictly decreasing across the tiers', () => {
    const targets = EVEN_ODD_DIFFICULTIES.map(givensForEvenOddDifficulty);
    for (let i = 1; i < targets.length; i++) {
      expect(targets[i]!).toBeLessThan(targets[i - 1]!);
    }
  });

  it('sits below Windoku at every tier — parity constrains more than four windows', () => {
    for (const d of EVEN_ODD_DIFFICULTIES) {
      expect(givensForEvenOddDifficulty(d)).toBeLessThan(givensForWindokuDifficulty(d));
    }
  });

  it('matches the documented, measured targets', () => {
    // Pinned so a casual edit to the ladder has to come with a re-measurement:
    // these exact numbers are what the doc comment's statistics describe.
    expect(EVEN_ODD_DIFFICULTIES.map(givensForEvenOddDifficulty)).toEqual([26, 22, 19, 16, 14, 12]);
  });
});

describe('determinism', () => {
  it('the same seed and tier reproduce the puzzle exactly', () => {
    const a = generateEvenOddPuzzle('advanced', { seed: 'repeat' });
    const b = generateEvenOddPuzzle('advanced', { seed: 'repeat' });
    expect(a.puzzle).toEqual(b.puzzle);
    expect(a.solution).toEqual(b.solution);
    expect(a.marks).toEqual(b.marks);
  }, 60_000);

  it('numeric seeds work and are reproducible', () => {
    const a = generateEvenOddPuzzle('skilled', { seed: 4242 });
    const b = generateEvenOddPuzzle('skilled', { seed: 4242 });
    expect(a.puzzle).toEqual(b.puzzle);
  }, 60_000);

  it('different seeds give different puzzles', () => {
    const a = generateEvenOddPuzzle('skilled', { seed: 'one' });
    const b = generateEvenOddPuzzle('skilled', { seed: 'two' });
    expect(a.puzzle).not.toEqual(b.puzzle);
  }, 60_000);

  it('the same seed at different tiers gives independent puzzles, not one dig stopped twice', () => {
    const a = generateEvenOddPuzzle('novice', { seed: 'tiers' });
    const b = generateEvenOddPuzzle('expert', { seed: 'tiers' });
    expect(a.solution).not.toEqual(b.solution);
  }, 60_000);

  it('numeric and string seed namespaces do not collide', () => {
    const a = generateEvenOddPuzzle('skilled', { seed: 7 });
    const b = generateEvenOddPuzzle('skilled', { seed: '7' });
    expect(a.puzzle).not.toEqual(b.puzzle);
  }, 60_000);

  it('never replays another variant’s RNG stream for the same seed', () => {
    const seed = 'shared-seed';
    const eo = generateEvenOddPuzzle('skilled', { seed });
    const w = generateWindokuPuzzle('skilled', { seed });
    const x = generateXPuzzle('skilled', { seed });
    expect(eo.solution).not.toEqual(w.solution);
    expect(eo.solution).not.toEqual(x.solution);
  }, 120_000);
});

describe('robustness', () => {
  it('an impossible clue target returns the best it managed, honestly flagged', () => {
    const p = generateEvenOddPuzzle('ultimate', { seed: 'impossible', targetGivens: 0, maxAttempts: 1 });
    expect(p.metClueTarget).toBe(false);
    expect(p.givens).toBeGreaterThan(0);
    // Still unique — the target is best-effort, uniqueness never is.
    expect(countEvenOddSolutionsUpTo2(p.puzzle, p.marks)).toBe(1);
  }, 120_000);

  it('clamps a nonsense target instead of throwing', () => {
    const p = generateEvenOddPuzzle('novice', { seed: 'clamp', targetGivens: 500 });
    expect(p.givens).toBeLessThanOrEqual(81);
    expect(countEvenOddSolutionsUpTo2(p.puzzle, p.marks)).toBe(1);
  }, 60_000);

  it('maxAttempts: 0 still runs one attempt', () => {
    const p = generateEvenOddPuzzle('novice', { seed: 'zero', maxAttempts: 0 });
    expect(countEvenOddSolutionsUpTo2(p.puzzle, p.marks)).toBe(1);
  }, 60_000);

  it('works with no options at all', () => {
    const p = generateEvenOddPuzzle('novice');
    expect(countEvenOddSolutionsUpTo2(p.puzzle, p.marks)).toBe(1);
  }, 60_000);

  it('every given has the parity its cell demands', () => {
    for (const d of EVEN_ODD_DIFFICULTIES) {
      const p = generateEvenOddPuzzle(d, { seed: `parity-${d}` });
      for (let i = 0; i < 81; i++) {
        if (p.puzzle[i] === 0) continue;
        expect(isEvenDigit(p.puzzle[i]!)).toBe(p.marks[i]);
      }
    }
  }, 300_000);
});
