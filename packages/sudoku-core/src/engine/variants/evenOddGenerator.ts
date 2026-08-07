/**
 * Even/Odd puzzle generation with unconditional unique-solution enforcement.
 *
 * Same construction as `generateUnique` in `generator.ts`, `generateXPuzzle` in
 * `xGenerator.ts` and `generateWindokuPuzzle` in `windokuGenerator.ts`: build a
 * full solution, then dig clues out one at a time, re-checking "exactly one
 * solution" after EVERY removal and restoring the clue when the removal would
 * break uniqueness. The invariant therefore holds at every step, not just at
 * the end.
 *
 * One dig pass per attempt is enough: removing a clue can only ever add
 * solutions, so a cell that cannot be removed now can never become removable
 * after further removals.
 *
 * The one structural difference from the other variants: the parity marks are
 * derived from the solution BEFORE digging and then held fixed. They are part
 * of the puzzle the player receives — the board is unsolvable without them —
 * so they travel in the result and into the uniqueness oracle on every check.
 */

import { assertGrid, type CellValue, type Grid } from '../grid';
import { DIFFICULTIES, type Difficulty } from '../difficulty';
import { createRng, rngSeedStringFromNumber } from '../rng';
import type { EvenOddMarks } from './evenOddConstraints';
import { countEvenOddSolutionsUpTo2, generateEvenOddSolution } from './evenOddSolve';

/** Even/Odd uses the same locked difficulty names as classic. */
export const EVEN_ODD_DIFFICULTIES = DIFFICULTIES;

/** A numeric seed (bridged onto the string RNG) or a string seed. */
export type EvenOddSeed = number | string;

export type GeneratedEvenOddPuzzle = {
  /** The playable grid; 0 = empty. */
  puzzle: Grid;
  /** The unique solution. */
  solution: Grid;
  /**
   * Which cells must hold an even digit. Length 81. NOT cosmetic: the puzzle
   * has no unique solution — usually no solution at all as clues come out —
   * without these, so a consumer that drops them has not got the puzzle.
   */
  marks: EvenOddMarks;
  /** Length 81, true where `puzzle` holds a fixed given. */
  givensMask: ReadonlyArray<boolean>;
  /** Marks this as a parity puzzle so a consumer cannot mistake it for classic. */
  variant: 'even-odd';
  difficulty: Difficulty;
  /** Clue count actually achieved. */
  givens: number;
  /** True when the dig reached the tier's clue target. */
  metClueTarget: boolean;
};

/**
 * Clue targets for Even/Odd.
 *
 * WHY THESE ARE THE LOWEST LADDER IN THE GAME (classic 40/34/30/26/24/22,
 * Sudoku X 34/30/27/24/22/20, Windoku 32/28/25/22/20/17): the other variants
 * add extra UNITS, which constrain some cells. Parity constrains EVERY cell,
 * and it does so before a single clue is read — each cell starts from four or
 * five candidates instead of nine. That is far more information than four extra
 * windows carry, so uniqueness survives digging much deeper.
 *
 * HOW THESE NUMBERS WERE CHOSEN (measured on this machine, Aug 2026, with
 * `scripts/calibrate-evenodd.ts` — re-runnable, seeds fixed):
 *
 * 1. Achievable floor. Running the identical dig algorithm — same solution
 *    grids, same removal orders — with the parity constraint vs without it,
 *    over 30 seeds, unbounded target:
 *       classic oracle:   min 23, median 24, max 26
 *       even/odd oracle:  min 11, median 14, max 16
 *    Parity buys about 10 clues of extra depth, so every existing ladder is too
 *    high for this variant: a 22-clue Even/Odd board is not an "expert"
 *    anything — measured, 93% of them fall out to singles alone.
 *
 * 2. Tier shape. Each candidate target was then measured against
 *    `solveEvenOddWithSingles` (naked + hidden singles only) — a lower bound on
 *    difficulty. Share of puzzles that fall out to singles alone, 150 puzzles
 *    per tier, counting ONLY puzzles that actually reached the target (a missed
 *    target returns a board with MORE clues, i.e. an easier one, which would
 *    inflate the figure exactly where the ladder is weakest):
 *       novice    26 clues   99%
 *       skilled   22 clues   93%
 *       advanced  19 clues   91%
 *       expert    16 clues   72%
 *       fiendish  14 clues   60%
 *       ultimate  12 clues   36%
 *    Monotone, 0/150 targets missed at every tier, median generation 1ms
 *    (novice) to 10ms (ultimate), worst observed 86ms — fast enough to stay on
 *    the synchronous path the other variants use. The hardest tier sits 1 above
 *    the observed floor of 11, which is why it needs the raised attempt budget
 *    below.
 *
 * WHY THE DEFAULT ATTEMPT BUDGET IS 24, NOT 12 (the other variants' number):
 * at 12 attempts the ultimate tier missed its target 12 times in 150 and
 * returned 13-clue boards. Raising the budget took that to 0/150. Nothing else
 * needs it — every other tier hits its target on the first attempt.
 *
 * READ THE HONEST MEANING, AND ONE CAVEAT THE OTHER VARIANTS DO NOT HAVE:
 * these are clue-count tiers with a guaranteed unique solution, characterised
 * STATISTICALLY against singles-solvability. They are NOT technique-rated, and
 * unlike Sudoku X and Windoku, Even/Odd has NO technique rater at all yet
 * (`rate.ts` is unit-and-peer shaped; a parity variant needs a per-cell
 * allowed-digit mask threaded through candidate initialisation — a real change
 * to that engine, deliberately not in this release). An individual "expert"
 * puzzle is therefore not proven harder than an individual "skilled" one; the
 * claim is only distributional.
 *
 * The caveat: this ladder SEPARATES LESS than the other variants'. Windoku runs
 * 98% down to 1% singles-solvable across its six tiers and Sudoku X reaches 0%;
 * Even/Odd only reaches 36%, because parity makes naked singles abundant no
 * matter how few clues are left. Even at the hardest tier, about a third of
 * boards still fall out to the two easiest techniques. That is a property of
 * the variant, not a bug in the ladder — but it means the tier names carry less
 * information here, and the player-facing copy says so rather than implying a
 * spread the boards do not have.
 */
export function givensForEvenOddDifficulty(difficulty: Difficulty): number {
  if (difficulty === 'novice') return 26;
  if (difficulty === 'skilled') return 22;
  if (difficulty === 'advanced') return 19;
  if (difficulty === 'expert') return 16;
  if (difficulty === 'fiendish') return 14;
  return 12; // ultimate
}

/**
 * Fresh removal orders tried before giving up on the clue target. Higher than
 * the other variants' 12 because the ultimate tier sits one clue above the
 * observed floor — see the measurement in `givensForEvenOddDifficulty`.
 */
export const DEFAULT_EVEN_ODD_ATTEMPTS = 24;

export type GenerateEvenOddOptions = {
  /** Number or string. Same seed always yields the same puzzle. */
  seed?: EvenOddSeed;
  /** Fresh removal orders to try before giving up on the clue target. */
  maxAttempts?: number;
  /** Overrides the tier clue target. Mainly for calibration and tests. */
  targetGivens?: number;
};

function seedString(seed: EvenOddSeed | undefined): string {
  if (typeof seed === 'string') return seed;
  if (typeof seed === 'number') return rngSeedStringFromNumber(seed, 'eo');
  return rngSeedStringFromNumber(Date.now(), 'eo');
}

/**
 * Generates an Even/Odd puzzle with EXACTLY ONE solution, guaranteed — the
 * uniqueness check runs after every clue removal, so the returned puzzle is
 * unique no matter which tier or seed was asked for. "Unique" here always means
 * unique UNDER THE RETURNED MARKS; the same grid without them would usually
 * have many solutions, which is precisely why they are not optional.
 *
 * The clue target is best-effort: a random removal order cannot always be dug
 * all the way down while keeping the solution unique. Each attempt uses a fresh
 * order; the first attempt that reaches the target wins, otherwise the attempt
 * that got closest is returned with `metClueTarget: false`. Uniqueness is never
 * traded away to hit a clue count. This function does not throw for any tier.
 *
 * Determinism is per (seed, difficulty): the difficulty is folded into the RNG
 * stream, so `seed: 'abc'` at `novice` and at `expert` are independent puzzles
 * on different solution grids, not the same dig stopped at two depths.
 *
 * SEED NAMESPACE: the RNG stream is `evenodd|<seed>|<difficulty>#<attempt>`
 * and numeric seeds bridge through the `eo:` namespace, so no Even/Odd puzzle
 * can share an RNG stream with the classic, Sudoku X (`x:`), Windoku (`w:`) or
 * daily seed spaces.
 */
export function generateEvenOddPuzzle(
  difficulty: Difficulty,
  opts?: GenerateEvenOddOptions,
): GeneratedEvenOddPuzzle {
  const base = seedString(opts?.seed);
  const maxAttempts = Math.max(
    1,
    Math.min(200, Math.floor(opts?.maxAttempts ?? DEFAULT_EVEN_ODD_ATTEMPTS)),
  );
  const targetGivens = Math.max(
    0,
    Math.min(81, Math.floor(opts?.targetGivens ?? givensForEvenOddDifficulty(difficulty))),
  );

  let best: GeneratedEvenOddPuzzle | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    // Difficulty is part of the stream so each tier is an independent puzzle;
    // the "evenodd|" prefix keeps the stream out of every other seed space.
    const rng = createRng(`evenodd|${base}|${difficulty}#${attempt}`);

    const { solution, marks } = generateEvenOddSolution(rng);
    assertGrid(solution);

    const puzzleArr = solution.slice() as CellValue[];
    let givens = 81;

    for (const i of rng.shuffle(Array.from({ length: 81 }, (_, k) => k))) {
      if (givens <= targetGivens) break;
      const backup = puzzleArr[i]!;
      puzzleArr[i] = 0;

      // Unconditional: a removal that admits a second solution is undone.
      if (countEvenOddSolutionsUpTo2(puzzleArr, marks) !== 1) {
        puzzleArr[i] = backup;
        continue;
      }
      givens--;
    }

    const puzzle = puzzleArr as unknown as Grid;
    const candidate: GeneratedEvenOddPuzzle = {
      puzzle,
      solution,
      marks,
      givensMask: puzzle.map((v) => v !== 0),
      variant: 'even-odd',
      difficulty,
      givens,
      metClueTarget: givens <= targetGivens,
    };

    if (candidate.metClueTarget) return candidate;
    if (best === null || givens < best.givens) best = candidate;
  }

  // `best` is always set: the loop runs at least once and every iteration
  // produces a candidate.
  if (best === null) throw new Error(`Failed to generate Even/Odd puzzle for ${difficulty}`);
  return best;
}
