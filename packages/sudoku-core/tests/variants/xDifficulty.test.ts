import { generateXPuzzle, givensForXDifficulty } from '../../src/engine/variants/xGenerator';
import { solveXWithSingles } from '../../src/engine/variants/xSingles';
import { countXSolutionsUpTo2 } from '../../src/engine/variants/xSolve';
import { isXSolved } from '../../src/engine/variants/xConstraints';

/**
 * WHAT THE SUDOKU X DIFFICULTY LABELS ACTUALLY MEAN.
 *
 * They are clue-count tiers with a guaranteed unique solution — NOT a technique
 * rating. This suite pins the one honest, measurable claim behind them: as the
 * tier gets harder, the share of puzzles that fall out to singles alone (naked
 * + hidden) drops monotonically to zero.
 *
 * That is a lower bound on difficulty, not a full rating. It does not prove any
 * individual "expert" puzzle is harder than any individual "skilled" one.
 */

const SAMPLES = 16;

type Tier = Parameters<typeof givensForXDifficulty>[0];

// Seeds are fixed, so these rates are deterministic — not flaky sampling.
const rateCache = new Map<Tier, number>();

function singlesSolvableRate(difficulty: Tier): number {
  const cached = rateCache.get(difficulty);
  if (cached !== undefined) return cached;

  let solved = 0;
  for (let s = 0; s < SAMPLES; s++) {
    const gen = generateXPuzzle(difficulty, { seed: `rate-${s}`, maxAttempts: 12 });
    const r = solveXWithSingles(gen.puzzle);
    expect(r.contradiction).toBe(false);
    if (r.solved) {
      // When singles do solve it, they must reach the real solution.
      expect(r.grid).toEqual(gen.solution);
      solved++;
    }
    // Whatever singles achieve, the puzzle is still uniquely solvable.
    expect(countXSolutionsUpTo2(gen.puzzle)).toBe(1);
  }

  const rate = solved / SAMPLES;
  rateCache.set(difficulty, rate);
  return rate;
}

describe('solveXWithSingles', () => {
  test('solves an easy puzzle and every step is a real placement', () => {
    const gen = generateXPuzzle('novice', { seed: 'singles-easy', maxAttempts: 6 });
    const r = solveXWithSingles(gen.puzzle);
    expect(r.solved).toBe(true);
    expect(isXSolved(r.grid)).toBe(true);
    expect(r.grid).toEqual(gen.solution);
    expect(r.filled).toBe(81 - gen.givens);
    expect(r.steps).toHaveLength(r.filled);
    for (const step of r.steps) {
      expect(gen.solution[step.cell]).toBe(step.value);
      if (step.rule === 'hidden-single') expect(step.unit).toBeDefined();
    }
  }, 60_000);

  test('never fills a cell wrongly, even when it cannot finish', () => {
    const gen = generateXPuzzle('ultimate', { seed: 'singles-hard', maxAttempts: 12 });
    const r = solveXWithSingles(gen.puzzle);
    for (let i = 0; i < 81; i++) {
      if (r.grid[i]! !== 0) expect(r.grid[i]).toBe(gen.solution[i]);
    }
  }, 60_000);

  test('uses the diagonals — it reports hidden singles in diagonal units', () => {
    let sawDiagonal = false;
    for (let s = 0; s < 8 && !sawDiagonal; s++) {
      const gen = generateXPuzzle('skilled', { seed: `diag-step-${s}`, maxAttempts: 6 });
      const r = solveXWithSingles(gen.puzzle);
      if (r.steps.some((st) => st.unit?.kind === 'diagonal-main' || st.unit?.kind === 'diagonal-anti')) {
        sawDiagonal = true;
      }
    }
    expect(sawDiagonal).toBe(true);
  }, 120_000);

  test('flags a contradictory grid', () => {
    const gen = generateXPuzzle('novice', { seed: 'contradiction', maxAttempts: 6 });
    const bad: number[] = Array.from(gen.puzzle);
    // Force a wrong digit into a blank cell.
    const blank = bad.findIndex((v) => v === 0);
    bad[blank] = (gen.solution[blank]! % 9) + 1;
    const r = solveXWithSingles(bad);
    // Either singles hit a dead end, or they simply stall — but they must never
    // claim a solved grid.
    expect(r.solved).toBe(false);
  }, 60_000);
});

describe('difficulty tiers mean something (measured, not asserted)', () => {
  test('the easiest tier is nearly always singles-solvable; the hardest never is', () => {
    // Measured over 40 puzzles per tier: 98% / 88% / 75% / 35% / 8% / 0%.
    // Thresholds below carry margin against that.
    expect(singlesSolvableRate('novice')).toBeGreaterThanOrEqual(0.9);
    // At 20 clues singles are never enough — real technique is always required.
    expect(singlesSolvableRate('ultimate')).toBe(0);
  }, 300_000);

  test('singles-solvability never increases as the tier gets harder', () => {
    const rates = (['novice', 'skilled', 'advanced', 'expert', 'fiendish', 'ultimate'] as const).map(
      (d) => singlesSolvableRate(d),
    );
    for (let i = 1; i < rates.length; i++) {
      expect(rates[i]!).toBeLessThanOrEqual(rates[i - 1]!);
    }
    // The ladder spans the range rather than being flat, so the labels are not
    // cosmetic. Adjacent tiers may tie; the ends must not.
    expect(rates[0]! - rates[rates.length - 1]!).toBeGreaterThanOrEqual(0.75);
  }, 600_000);

  test('the hard tiers really do need more than singles', () => {
    // The distributional claim behind "expert" and above.
    expect(singlesSolvableRate('expert')).toBeLessThanOrEqual(0.6);
    expect(singlesSolvableRate('fiendish')).toBeLessThanOrEqual(0.3);
  }, 300_000);

  test('the documented clue targets are what the code returns', () => {
    expect(givensForXDifficulty('novice')).toBe(34);
    expect(givensForXDifficulty('skilled')).toBe(30);
    expect(givensForXDifficulty('advanced')).toBe(27);
    expect(givensForXDifficulty('expert')).toBe(24);
    expect(givensForXDifficulty('fiendish')).toBe(22);
    expect(givensForXDifficulty('ultimate')).toBe(20);
  });
});
