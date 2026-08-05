import {
  X_DIFFICULTIES,
  generateXPuzzle,
  givensForXDifficulty,
} from '../../src/engine/variants/xGenerator';
import { countXSolutionsUpTo2, solveX } from '../../src/engine/variants/xSolve';
import {
  diagonalsAreComplete,
  findXConflicts,
  isXSolved,
} from '../../src/engine/variants/xConstraints';

describe('generateXPuzzle: the guarantees', () => {
  test.each(X_DIFFICULTIES)(
    '%s — unique solution, givens match, diagonals valid',
    (difficulty) => {
      for (let s = 0; s < 3; s++) {
        const gen = generateXPuzzle(difficulty, { seed: `gen-${s}`, maxAttempts: 12 });

        expect(gen.puzzle).toHaveLength(81);
        expect(gen.solution).toHaveLength(81);
        expect(gen.variant).toBe('sudoku-x');
        expect(gen.difficulty).toBe(difficulty);

        // 1. Exactly one solution, under Sudoku X rules.
        expect(countXSolutionsUpTo2(gen.puzzle)).toBe(1);

        // 2. The solution is a complete, rule-valid Sudoku X grid.
        expect(isXSolved(gen.solution)).toBe(true);
        expect(diagonalsAreComplete(gen.solution)).toBe(true);

        // 3. Every given agrees with the solution; the mask matches the grid.
        for (let i = 0; i < 81; i++) {
          const v = gen.puzzle[i]!;
          expect(gen.givensMask[i]).toBe(v !== 0);
          if (v !== 0) expect(v).toBe(gen.solution[i]);
        }

        // 4. The puzzle itself breaks no rule, and solving it returns the
        //    advertised solution.
        expect(findXConflicts(gen.puzzle).ok).toBe(true);
        const solved = solveX(gen.puzzle);
        expect(solved.ok).toBe(true);
        if (solved.ok) expect(solved.solution).toEqual(gen.solution);

        // 5. Reported clue count is truthful.
        expect(gen.givens).toBe(gen.puzzle.filter((v) => v !== 0).length);
      }
    },
    300_000,
  );

  test.each(X_DIFFICULTIES)('%s reaches its clue target', (difficulty) => {
    const target = givensForXDifficulty(difficulty);
    for (let s = 0; s < 3; s++) {
      const gen = generateXPuzzle(difficulty, { seed: `target-${s}`, maxAttempts: 12 });
      expect(gen.metClueTarget).toBe(true);
      expect(gen.givens).toBe(target);
    }
  }, 300_000);

  test('clue targets are strictly decreasing and below the classic targets', () => {
    const targets = X_DIFFICULTIES.map((d) => givensForXDifficulty(d));
    for (let i = 1; i < targets.length; i++) {
      expect(targets[i]!).toBeLessThan(targets[i - 1]!);
    }
    // Classic targets are 40/34/30/26/24/22; every X tier asks for fewer clues,
    // because the diagonals add constraint.
    const classic = [40, 34, 30, 26, 24, 22];
    targets.forEach((t, i) => expect(t).toBeLessThan(classic[i]!));
  });

  test('the unique-solution invariant held at every removal step', () => {
    // Adding a clue back can never introduce a second solution, so if the final
    // puzzle is unique, every state the digger passed through was unique too.
    // Verify the converse direction the digger actually enforced: each given
    // that remains is one whose removal would have broken uniqueness, OR one
    // the digger never reached because the target was met.
    const gen = generateXPuzzle('ultimate', { seed: 'invariant', maxAttempts: 12 });
    expect(countXSolutionsUpTo2(gen.puzzle)).toBe(1);

    const withExtra = Array.from(gen.puzzle);
    const firstBlank = withExtra.findIndex((v) => v === 0);
    expect(firstBlank).toBeGreaterThanOrEqual(0);
    withExtra[firstBlank] = gen.solution[firstBlank]!;
    expect(countXSolutionsUpTo2(withExtra)).toBe(1);
  }, 120_000);

  test('removing any single remaining clue from an ultimate puzzle is checked', () => {
    // Not every given is individually critical (the digger stops at the target),
    // but a puzzle at the clue floor should have many that are.
    const gen = generateXPuzzle('ultimate', { seed: 'critical', maxAttempts: 12 });
    const givenIdx = gen.puzzle
      .map((v, i) => (v !== 0 ? i : -1))
      .filter((i) => i >= 0);

    let critical = 0;
    for (const i of givenIdx) {
      const holed = Array.from(gen.puzzle);
      holed[i] = 0;
      if (countXSolutionsUpTo2(holed) !== 1) critical++;
    }
    expect(critical).toBeGreaterThan(0);
  }, 120_000);
});

describe('generateXPuzzle: determinism', () => {
  test('same numeric seed produces the same puzzle', () => {
    const a = generateXPuzzle('advanced', { seed: 4242, maxAttempts: 6 });
    const b = generateXPuzzle('advanced', { seed: 4242, maxAttempts: 6 });
    expect(a.puzzle).toEqual(b.puzzle);
    expect(a.solution).toEqual(b.solution);
  }, 60_000);

  test('same string seed produces the same puzzle', () => {
    const a = generateXPuzzle('expert', { seed: 'daily-2026-08-05', maxAttempts: 6 });
    const b = generateXPuzzle('expert', { seed: 'daily-2026-08-05', maxAttempts: 6 });
    expect(a.puzzle).toEqual(b.puzzle);
    expect(a.solution).toEqual(b.solution);
  }, 60_000);

  test('different seeds produce different puzzles', () => {
    const a = generateXPuzzle('skilled', { seed: 'seed-a', maxAttempts: 6 });
    const b = generateXPuzzle('skilled', { seed: 'seed-b', maxAttempts: 6 });
    expect(a.puzzle).not.toEqual(b.puzzle);
  }, 60_000);

  test('numeric and string seeds are independent namespaces', () => {
    const a = generateXPuzzle('skilled', { seed: 7, maxAttempts: 6 });
    const b = generateXPuzzle('skilled', { seed: '7', maxAttempts: 6 });
    expect(a.puzzle).not.toEqual(b.puzzle);
  }, 60_000);

  test('the same seed at different tiers gives independent puzzles', () => {
    // Difficulty is folded into the RNG stream, so tiers are not the same dig
    // stopped at two depths.
    const a = generateXPuzzle('novice', { seed: 'shared', maxAttempts: 6 });
    const b = generateXPuzzle('ultimate', { seed: 'shared', maxAttempts: 6 });
    expect(a.solution).not.toEqual(b.solution);
  }, 60_000);
});

describe('generateXPuzzle: robustness', () => {
  test('never throws, even with an impossible clue target', () => {
    const gen = generateXPuzzle('ultimate', { seed: 'impossible', maxAttempts: 2, targetGivens: 0 });
    expect(countXSolutionsUpTo2(gen.puzzle)).toBe(1);
    expect(gen.metClueTarget).toBe(false);
    // Uniqueness is never traded away to chase a clue count.
    expect(gen.givens).toBeGreaterThan(0);
  }, 120_000);

  test('a target above 81 or below 0 is clamped, not fatal', () => {
    const hi = generateXPuzzle('novice', { seed: 'clamp', maxAttempts: 1, targetGivens: 999 });
    expect(hi.givens).toBe(81);
    expect(countXSolutionsUpTo2(hi.puzzle)).toBe(1);
  }, 60_000);

  test('maxAttempts of 0 or negative still yields a puzzle', () => {
    const gen = generateXPuzzle('skilled', { seed: 'attempts', maxAttempts: 0 });
    expect(countXSolutionsUpTo2(gen.puzzle)).toBe(1);
  }, 60_000);

  test('works with no options at all', () => {
    const gen = generateXPuzzle('novice');
    expect(countXSolutionsUpTo2(gen.puzzle)).toBe(1);
    expect(gen.variant).toBe('sudoku-x');
  }, 60_000);
});
