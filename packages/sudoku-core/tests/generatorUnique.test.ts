import { generateUnique } from '../src/engine/generator';
import { countSolutionsUpTo2 } from '../src/engine/uniqueness';
import { DIFFICULTIES } from '../src/engine/difficulty';

/**
 * Regression tests for finding F1.
 *
 * Before the fix, `generateUnique` removed clues while checking only
 * solvability (a check that can never fail on a subset of a valid solution) and
 * tested uniqueness once at the very end. Measured per-attempt success at 26/24/22
 * givens was 0%, so it threw after burning every attempt. Uniqueness is now
 * re-checked after every single removal, which is the standard construction.
 *
 * Changing this function's per-seed output is safe: it is not on the daily
 * puzzle path. `tests/dailyPipelinePinning.test.ts` asserts that the daily
 * pipeline's `catch` fallback into `generateUnique` is never taken.
 */
describe('generateUnique (F1: uniqueness maintained during removal)', () => {
  test.each(DIFFICULTIES)('does not throw for %s and yields exactly one solution', (difficulty) => {
    const gen = generateUnique(difficulty, { seed: 20260805, maxAttempts: 8 });

    expect(gen.puzzle).toHaveLength(81);
    expect(gen.solution).toHaveLength(81);
    expect(countSolutionsUpTo2(gen.puzzle)).toBe(1);

    // Every given must agree with the solution, and the mask must match.
    for (let i = 0; i < 81; i++) {
      const v = gen.puzzle[i]!;
      expect(gen.givensMask[i]).toBe(v !== 0);
      if (v !== 0) expect(v).toBe(gen.solution[i]);
    }
  }, 120_000);

  test('reaches hard clue counts that the old end-of-loop check could not', () => {
    // 26 / 24 / 22 givens all measured 0% under the old algorithm.
    for (const difficulty of ['expert', 'fiendish', 'ultimate'] as const) {
      const gen = generateUnique(difficulty, { seed: 4242, maxAttempts: 8 });
      const givens = gen.puzzle.filter((v) => v !== 0).length;
      expect(countSolutionsUpTo2(gen.puzzle)).toBe(1);
      // Best-effort target: never worse than the next-easier tier's target.
      expect(givens).toBeLessThanOrEqual(28);
    }
  }, 180_000);

  test('is deterministic: the same seed produces the same puzzle', () => {
    const a = generateUnique('advanced', { seed: 777, maxAttempts: 6 });
    const b = generateUnique('advanced', { seed: 777, maxAttempts: 6 });
    expect(a.puzzle).toEqual(b.puzzle);
    expect(a.solution).toEqual(b.solution);
  }, 120_000);

  test('different seeds produce different puzzles', () => {
    const a = generateUnique('skilled', { seed: 1 });
    const b = generateUnique('skilled', { seed: 2 });
    expect(a.puzzle).not.toEqual(b.puzzle);
  }, 120_000);

  test('restoring any removed clue keeps the puzzle unique (the in-loop invariant)', () => {
    const gen = generateUnique('expert', { seed: 99, maxAttempts: 6 });
    expect(countSolutionsUpTo2(gen.puzzle)).toBe(1);

    // Adding a clue back can never introduce a second solution, so every
    // intermediate state the digger passed through was unique too.
    const withExtra = Array.from(gen.puzzle);
    const firstBlank = withExtra.findIndex((v) => v === 0);
    expect(firstBlank).toBeGreaterThanOrEqual(0);
    withExtra[firstBlank] = gen.solution[firstBlank]!;
    expect(countSolutionsUpTo2(withExtra)).toBe(1);
  }, 120_000);
});
