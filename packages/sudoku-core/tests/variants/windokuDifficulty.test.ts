import {
  generateWindokuPuzzle,
  givensForWindokuDifficulty,
} from '../../src/engine/variants/windokuGenerator';
import { solveWindokuWithSingles } from '../../src/engine/variants/windokuSingles';
import { countWindokuSolutionsUpTo2 } from '../../src/engine/variants/windokuSolve';
import { isWindokuSolved } from '../../src/engine/variants/windokuConstraints';

/**
 * WHAT THE WINDOKU DIFFICULTY LABELS ACTUALLY MEAN.
 *
 * They are clue-count tiers with a guaranteed unique solution — NOT a technique
 * rating. This suite pins the one honest, measurable claim behind them: as the
 * tier gets harder, the share of puzzles that fall out to singles alone (naked
 * + hidden) drops monotonically towards zero.
 *
 * Population rates, measured Aug 2026 (40 seeds/tier top three, 100 bottom
 * three): novice 98%, skilled 88%, advanced 75%, expert 35%, fiendish 13%,
 * ultimate 1%. Note "towards zero", not "to zero": unlike Sudoku X's 20-clue
 * ultimate, a 17-clue Windoku board falls to singles about 1 time in 100 —
 * the claim is distributional, and no individual puzzle is certified.
 *
 * That is a lower bound on difficulty, not a full rating. It does not prove
 * any individual "expert" puzzle is harder than any individual "skilled" one.
 */

const SAMPLES = 16;

type Tier = Parameters<typeof givensForWindokuDifficulty>[0];

// Seeds are fixed, so these rates are deterministic — not flaky sampling.
const rateCache = new Map<Tier, number>();

function singlesSolvableRate(difficulty: Tier): number {
  const cached = rateCache.get(difficulty);
  if (cached !== undefined) return cached;

  let solved = 0;
  for (let s = 0; s < SAMPLES; s++) {
    const gen = generateWindokuPuzzle(difficulty, { seed: `rate-${s}`, maxAttempts: 12 });
    const r = solveWindokuWithSingles(gen.puzzle);
    expect(r.contradiction).toBe(false);
    if (r.solved) {
      // When singles do solve it, they must reach the real solution.
      expect(r.grid).toEqual(gen.solution);
      solved++;
    }
    // Whatever singles achieve, the puzzle is still uniquely solvable.
    expect(countWindokuSolutionsUpTo2(gen.puzzle)).toBe(1);
  }

  const rate = solved / SAMPLES;
  rateCache.set(difficulty, rate);
  return rate;
}

describe('solveWindokuWithSingles', () => {
  test('solves an easy puzzle and every step is a real placement', () => {
    const gen = generateWindokuPuzzle('novice', { seed: 'singles-easy', maxAttempts: 6 });
    const r = solveWindokuWithSingles(gen.puzzle);
    expect(r.solved).toBe(true);
    expect(isWindokuSolved(r.grid)).toBe(true);
    expect(r.grid).toEqual(gen.solution);
    expect(r.filled).toBe(81 - gen.givens);
    expect(r.steps).toHaveLength(r.filled);
    for (const step of r.steps) {
      expect(gen.solution[step.cell]).toBe(step.value);
      if (step.rule === 'hidden-single') expect(step.unit).toBeDefined();
    }
  }, 60_000);

  test('never fills a cell wrongly, even when it cannot finish', () => {
    const gen = generateWindokuPuzzle('ultimate', { seed: 'singles-hard', maxAttempts: 12 });
    const r = solveWindokuWithSingles(gen.puzzle);
    for (let i = 0; i < 81; i++) {
      if (r.grid[i]! !== 0) expect(r.grid[i]).toBe(gen.solution[i]);
    }
  }, 60_000);

  test('uses the windows — it reports hidden singles in wbox units', () => {
    let sawWindow = false;
    for (let s = 0; s < 8 && !sawWindow; s++) {
      const gen = generateWindokuPuzzle('skilled', { seed: `wbox-step-${s}`, maxAttempts: 6 });
      const r = solveWindokuWithSingles(gen.puzzle);
      if (r.steps.some((st) => st.unit?.kind === 'wbox')) sawWindow = true;
    }
    expect(sawWindow).toBe(true);
  }, 120_000);

  test('flags a contradictory grid', () => {
    const gen = generateWindokuPuzzle('novice', { seed: 'contradiction', maxAttempts: 6 });
    const bad: number[] = Array.from(gen.puzzle);
    // Force a wrong digit into a blank cell.
    const blank = bad.findIndex((v) => v === 0);
    bad[blank] = (gen.solution[blank]! % 9) + 1;
    const r = solveWindokuWithSingles(bad);
    // Either singles hit a dead end, or they simply stall — but they must never
    // claim a solved grid.
    expect(r.solved).toBe(false);
  }, 60_000);
});

describe('difficulty tiers mean something (measured, not asserted)', () => {
  test('the easiest tier is nearly always singles-solvable; the hardest almost never is', () => {
    // Population rates: 98% at 32 clues, 1% at 17. Thresholds carry margin.
    expect(singlesSolvableRate('novice')).toBeGreaterThanOrEqual(0.9);
    // On these 16 pinned seeds no 17-clue puzzle falls to singles. This is a
    // property of the pinned seeds, not a "never" claim — the measured
    // population rate at 17 clues is about 1%.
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
    expect(givensForWindokuDifficulty('novice')).toBe(32);
    expect(givensForWindokuDifficulty('skilled')).toBe(28);
    expect(givensForWindokuDifficulty('advanced')).toBe(25);
    expect(givensForWindokuDifficulty('expert')).toBe(22);
    expect(givensForWindokuDifficulty('fiendish')).toBe(20);
    expect(givensForWindokuDifficulty('ultimate')).toBe(17);
  });
});
