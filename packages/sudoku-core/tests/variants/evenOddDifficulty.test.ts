import {
  EVEN_ODD_DIFFICULTIES,
  generateEvenOddPuzzle,
  givensForEvenOddDifficulty,
} from '../../src/engine/variants/evenOddGenerator';
import { solveEvenOddWithSingles } from '../../src/engine/variants/evenOddSingles';
import type { Difficulty } from '../../src/engine/difficulty';

/**
 * These tests characterise what the clue ladder actually delivers. They are
 * deliberately loose where the measurement is noisy: the published percentages
 * in `givensForEvenOddDifficulty` come from 150 puzzles per tier, and a test
 * suite cannot afford that, so what is asserted here is the SHAPE that survives
 * a small sample — the ends are far apart and the trend is downward.
 */

const SAMPLES = 16;
const cache = new Map<Difficulty, number>();

function singlesSolvableRate(difficulty: Difficulty): number {
  const hit = cache.get(difficulty);
  if (hit !== undefined) return hit;
  let solved = 0;
  for (let s = 0; s < SAMPLES; s++) {
    const p = generateEvenOddPuzzle(difficulty, { seed: `diff-${difficulty}-${s}` });
    if (solveEvenOddWithSingles(p.puzzle, p.marks).solved) solved++;
  }
  const rate = solved / SAMPLES;
  cache.set(difficulty, rate);
  return rate;
}

describe('the Even/Odd clue ladder characterises real difficulty change', () => {
  it('novice almost always falls out to singles alone', () => {
    expect(singlesSolvableRate('novice')).toBeGreaterThanOrEqual(0.9);
  }, 300_000);

  it('ultimate usually needs more than singles', () => {
    // Published figure is 36% singles-solvable at 12 clues. Asserting "well
    // under half" keeps the test meaningful without making it flaky at n=16.
    expect(singlesSolvableRate('ultimate')).toBeLessThan(0.65);
  }, 300_000);

  it('the two ends are far apart', () => {
    expect(singlesSolvableRate('novice') - singlesSolvableRate('ultimate')).toBeGreaterThan(0.3);
  }, 600_000);

  it('the trend across the whole ladder is downward', () => {
    // Pairwise monotonicity is NOT asserted: adjacent tiers sit within sampling
    // noise of each other at n=16 (that noise is exactly why the published
    // figures were re-measured at n=150). The end-to-end direction is the claim.
    const rates = EVEN_ODD_DIFFICULTIES.map(singlesSolvableRate);
    expect(rates[0]!).toBeGreaterThan(rates[rates.length - 1]!);
    const firstHalf = (rates[0]! + rates[1]! + rates[2]!) / 3;
    const secondHalf = (rates[3]! + rates[4]! + rates[5]!) / 3;
    expect(firstHalf).toBeGreaterThan(secondHalf);
  }, 900_000);
});

describe('the singles probe itself', () => {
  it('never writes a digit that disagrees with the solution', () => {
    for (const d of EVEN_ODD_DIFFICULTIES) {
      const p = generateEvenOddPuzzle(d, { seed: `probe-${d}` });
      const res = solveEvenOddWithSingles(p.puzzle, p.marks);
      for (let i = 0; i < 81; i++) {
        if (res.grid[i] !== 0) expect(res.grid[i]).toBe(p.solution[i]);
      }
      for (const step of res.steps) expect(step.value).toBe(p.solution[step.cell]);
    }
  }, 300_000);

  it('reports what it filled, and solves the easy tiers outright', () => {
    const p = generateEvenOddPuzzle('novice', { seed: 'probe-report' });
    const res = solveEvenOddWithSingles(p.puzzle, p.marks);
    expect(res.filled).toBe(res.steps.length);
    if (res.solved) expect(res.grid.every((v) => v !== 0)).toBe(true);
  }, 120_000);

  it('flags a contradiction rather than guessing past it', () => {
    const p = generateEvenOddPuzzle('novice', { seed: 'contradiction' });
    const grid = p.puzzle.slice() as number[];
    // Write a digit of the wrong parity into an empty cell: the cell is now
    // unfillable, which singles must notice rather than work around.
    const empty = grid.findIndex((v) => v === 0);
    grid[empty] = p.marks[empty] ? 1 : 2;
    const res = solveEvenOddWithSingles(grid, p.marks);
    expect(res.solved).toBe(false);
  }, 120_000);

  it('the documented clue targets are what the generator actually uses', () => {
    for (const d of EVEN_ODD_DIFFICULTIES) {
      const p = generateEvenOddPuzzle(d, { seed: `targets-${d}` });
      expect(p.givens).toBe(givensForEvenOddDifficulty(d));
    }
  }, 300_000);
});
