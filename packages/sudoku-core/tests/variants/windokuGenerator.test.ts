import {
  WINDOKU_DIFFICULTIES,
  generateWindokuPuzzle,
  givensForWindokuDifficulty,
} from '../../src/engine/variants/windokuGenerator';
import { countWindokuSolutionsUpTo2, solveWindoku } from '../../src/engine/variants/windokuSolve';
import {
  findWindokuConflicts,
  isWindokuSolved,
  windokuBoxesAreComplete,
} from '../../src/engine/variants/windokuConstraints';
import { givensForXDifficulty } from '../../src/engine/variants/xGenerator';

describe('generateWindokuPuzzle: the guarantees', () => {
  test.each(WINDOKU_DIFFICULTIES)(
    '%s — unique solution, givens match, windows valid',
    (difficulty) => {
      for (let s = 0; s < 3; s++) {
        const gen = generateWindokuPuzzle(difficulty, { seed: `gen-${s}`, maxAttempts: 12 });

        expect(gen.puzzle).toHaveLength(81);
        expect(gen.solution).toHaveLength(81);
        expect(gen.variant).toBe('windoku');
        expect(gen.difficulty).toBe(difficulty);

        // 1. Exactly one solution, under Windoku rules.
        expect(countWindokuSolutionsUpTo2(gen.puzzle)).toBe(1);

        // 2. The solution is a complete, rule-valid Windoku grid.
        expect(isWindokuSolved(gen.solution)).toBe(true);
        expect(windokuBoxesAreComplete(gen.solution)).toBe(true);

        // 3. Every given agrees with the solution; the mask matches the grid.
        for (let i = 0; i < 81; i++) {
          const v = gen.puzzle[i]!;
          expect(gen.givensMask[i]).toBe(v !== 0);
          if (v !== 0) expect(v).toBe(gen.solution[i]);
        }

        // 4. The puzzle itself breaks no rule, and solving it returns the
        //    advertised solution.
        expect(findWindokuConflicts(gen.puzzle).ok).toBe(true);
        const solved = solveWindoku(gen.puzzle);
        expect(solved.ok).toBe(true);
        if (solved.ok) expect(solved.solution).toEqual(gen.solution);

        // 5. Reported clue count is truthful.
        expect(gen.givens).toBe(gen.puzzle.filter((v) => v !== 0).length);
      }
    },
    300_000,
  );

  test.each(WINDOKU_DIFFICULTIES)('%s reaches its clue target', (difficulty) => {
    const target = givensForWindokuDifficulty(difficulty);
    for (let s = 0; s < 3; s++) {
      const gen = generateWindokuPuzzle(difficulty, { seed: `target-${s}`, maxAttempts: 12 });
      expect(gen.metClueTarget).toBe(true);
      expect(gen.givens).toBe(target);
    }
  }, 300_000);

  test('clue targets are strictly decreasing and below the Sudoku X targets', () => {
    const targets = WINDOKU_DIFFICULTIES.map((d) => givensForWindokuDifficulty(d));
    for (let i = 1; i < targets.length; i++) {
      expect(targets[i]!).toBeLessThan(targets[i - 1]!);
    }
    // X targets are 34/30/27/24/22/20 and classic targets sit above those;
    // every Windoku tier asks for fewer clues still, because four windows add
    // roughly 8-9 clues of constraint where the two diagonals add 5-6.
    WINDOKU_DIFFICULTIES.forEach((d, i) =>
      expect(targets[i]!).toBeLessThan(givensForXDifficulty(d)),
    );
  });

  test('the unique-solution invariant held at every removal step', () => {
    // Adding a clue back can never introduce a second solution, so if the final
    // puzzle is unique, every state the digger passed through was unique too.
    const gen = generateWindokuPuzzle('ultimate', { seed: 'invariant', maxAttempts: 12 });
    expect(countWindokuSolutionsUpTo2(gen.puzzle)).toBe(1);

    const withExtra = Array.from(gen.puzzle);
    const firstBlank = withExtra.findIndex((v) => v === 0);
    expect(firstBlank).toBeGreaterThanOrEqual(0);
    withExtra[firstBlank] = gen.solution[firstBlank]!;
    expect(countWindokuSolutionsUpTo2(withExtra)).toBe(1);
  }, 120_000);

  test('removing any single remaining clue from an ultimate puzzle is checked', () => {
    // Not every given is individually critical (the digger stops at the target),
    // but a puzzle near the clue floor should have many that are.
    const gen = generateWindokuPuzzle('ultimate', { seed: 'critical', maxAttempts: 12 });
    const givenIdx = gen.puzzle
      .map((v, i) => (v !== 0 ? i : -1))
      .filter((i) => i >= 0);

    let critical = 0;
    for (const i of givenIdx) {
      const holed = Array.from(gen.puzzle);
      holed[i] = 0;
      if (countWindokuSolutionsUpTo2(holed) !== 1) critical++;
    }
    expect(critical).toBeGreaterThan(0);
  }, 120_000);
});

describe('generateWindokuPuzzle: determinism', () => {
  test('same numeric seed produces the same puzzle', () => {
    const a = generateWindokuPuzzle('advanced', { seed: 4242, maxAttempts: 6 });
    const b = generateWindokuPuzzle('advanced', { seed: 4242, maxAttempts: 6 });
    expect(a.puzzle).toEqual(b.puzzle);
    expect(a.solution).toEqual(b.solution);
  }, 60_000);

  test('same string seed produces the same puzzle', () => {
    const a = generateWindokuPuzzle('expert', { seed: 'daily-2026-08-06', maxAttempts: 6 });
    const b = generateWindokuPuzzle('expert', { seed: 'daily-2026-08-06', maxAttempts: 6 });
    expect(a.puzzle).toEqual(b.puzzle);
    expect(a.solution).toEqual(b.solution);
  }, 60_000);

  test('different seeds produce different puzzles', () => {
    const a = generateWindokuPuzzle('skilled', { seed: 'seed-a', maxAttempts: 6 });
    const b = generateWindokuPuzzle('skilled', { seed: 'seed-b', maxAttempts: 6 });
    expect(a.puzzle).not.toEqual(b.puzzle);
  }, 60_000);

  test('numeric and string seeds are independent namespaces', () => {
    const a = generateWindokuPuzzle('skilled', { seed: 7, maxAttempts: 6 });
    const b = generateWindokuPuzzle('skilled', { seed: '7', maxAttempts: 6 });
    expect(a.puzzle).not.toEqual(b.puzzle);
  }, 60_000);

  test('the same seed at different tiers gives independent puzzles', () => {
    // Difficulty is folded into the RNG stream, so tiers are not the same dig
    // stopped at two depths.
    const a = generateWindokuPuzzle('novice', { seed: 'shared', maxAttempts: 6 });
    const b = generateWindokuPuzzle('ultimate', { seed: 'shared', maxAttempts: 6 });
    expect(a.solution).not.toEqual(b.solution);
  }, 60_000);

  test('the same string seed never replays the Sudoku X stream', async () => {
    // The RNG stream is namespaced (`windoku|<seed>|<tier>#<attempt>`), so the
    // same user-facing seed drives an unrelated stream in each variant.
    const { generateXPuzzle } = await import('../../src/engine/variants/xGenerator');
    const w = generateWindokuPuzzle('skilled', { seed: 'shared-seed', maxAttempts: 4 });
    const x = generateXPuzzle('skilled', { seed: 'shared-seed', maxAttempts: 4 });
    expect(w.solution).not.toEqual(x.solution);
    expect(w.puzzle).not.toEqual(x.puzzle);
  }, 60_000);
});

describe('generateWindokuPuzzle: robustness', () => {
  test('never throws, even with an impossible clue target', () => {
    const gen = generateWindokuPuzzle('ultimate', {
      seed: 'impossible',
      maxAttempts: 2,
      targetGivens: 0,
    });
    expect(countWindokuSolutionsUpTo2(gen.puzzle)).toBe(1);
    expect(gen.metClueTarget).toBe(false);
    // Uniqueness is never traded away to chase a clue count.
    expect(gen.givens).toBeGreaterThan(0);
  }, 120_000);

  test('a target above 81 or below 0 is clamped, not fatal', () => {
    const hi = generateWindokuPuzzle('novice', { seed: 'clamp', maxAttempts: 1, targetGivens: 999 });
    expect(hi.givens).toBe(81);
    expect(countWindokuSolutionsUpTo2(hi.puzzle)).toBe(1);
  }, 60_000);

  test('maxAttempts of 0 or negative still yields a puzzle', () => {
    const gen = generateWindokuPuzzle('skilled', { seed: 'attempts', maxAttempts: 0 });
    expect(countWindokuSolutionsUpTo2(gen.puzzle)).toBe(1);
  }, 60_000);

  test('works with no options at all', () => {
    const gen = generateWindokuPuzzle('novice');
    expect(countWindokuSolutionsUpTo2(gen.puzzle)).toBe(1);
    expect(gen.variant).toBe('windoku');
  }, 60_000);
});
