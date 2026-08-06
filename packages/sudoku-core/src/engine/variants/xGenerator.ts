/**
 * Sudoku X puzzle generation with unconditional unique-solution enforcement.
 *
 * Same construction as `generateUnique` in `generator.ts`: build a full solution,
 * then dig clues out one at a time, re-checking "exactly one solution" after
 * EVERY removal and restoring the clue when the removal would break uniqueness.
 * The invariant therefore holds at every step, not just at the end.
 *
 * One dig pass per attempt is enough: removing a clue can only ever add
 * solutions, so a cell that cannot be removed now can never become removable
 * after further removals.
 */

import { assertGrid, type CellValue, type Grid } from '../grid';
import { DIFFICULTIES, type Difficulty } from '../difficulty';
import { createRng, rngSeedStringFromNumber } from '../rng';
import { countXSolutionsUpTo2, generateXSolutionGrid } from './xSolve';
import { rateX, type RateResult } from '../techniqueSolver/rate';
import {
  TIER_SIGNATURE_TECHNIQUES,
  TIERS_WITH_CERTIFIABLE_SIGNATURE,
  tierRank,
} from '../techniqueSolver/contract';

/** Sudoku X uses the same locked difficulty names as classic. */
export const X_DIFFICULTIES = DIFFICULTIES;

/** A numeric seed (bridged onto the string RNG) or a string seed. */
export type XSeed = number | string;

export type GeneratedXPuzzle = {
  /** The playable grid; 0 = empty. */
  puzzle: Grid;
  /** The unique solution. */
  solution: Grid;
  /** Length 81, true where `puzzle` holds a fixed given. */
  givensMask: ReadonlyArray<boolean>;
  /** Marks this as a diagonal puzzle so a consumer cannot mistake it for classic. */
  variant: 'sudoku-x';
  difficulty: Difficulty;
  /** Clue count actually achieved. */
  givens: number;
  /** True when the dig reached the tier's clue target. */
  metClueTarget: boolean;
};

/**
 * Clue targets for Sudoku X.
 *
 * WHY THESE DIFFER FROM CLASSIC (`givensForDifficulty` in `difficulty.ts`,
 * 40/34/30/26/24/22): the two diagonals are two extra units, so each grid
 * carries more constraint than a classic grid. The same clue count therefore
 * produces an easier, more forced puzzle in Sudoku X, and uniqueness survives
 * digging much deeper.
 *
 * HOW THESE NUMBERS WERE CHOSEN (measured on this machine, Aug 2026):
 *
 * 1. Achievable floor. Running the identical dig algorithm with the diagonal
 *    constraint vs without it, over 30 seeds, unbounded target:
 *       classic:  min 22, median 24, max 26
 *       sudoku X: min 17, median 19, max 20
 *    The diagonals buy roughly 5-6 clues of extra depth, so classic clue
 *    targets are simply wrong for the variant.
 *
 * 2. Tier shape. Each tier was then measured against `solveXWithSingles`
 *    (naked + hidden singles only) — a lower bound on difficulty. Share of
 *    puzzles that fall out to singles alone, 40 puzzles per tier:
 *       novice    34 clues   98%
 *       skilled   30 clues   88%
 *       advanced  27 clues   75%
 *       expert    24 clues   35%
 *       fiendish  22 clues    8%
 *       ultimate  20 clues    0%
 *    The ladder is monotone and spans the whole range, so each step is a real
 *    change in how forced the puzzle is. The hardest tier stays at/above the
 *    observed floor, so every tier is reached on the first dig attempt.
 *
 * READ THE HONEST MEANING: these are clue-count tiers with a guaranteed unique
 * solution, characterised STATISTICALLY against singles-solvability. They are
 * NOT technique-rated. An individual "expert" puzzle is not proven to be harder
 * than an individual "skilled" one — the claim is only distributional: at 24
 * clues about two thirds of puzzles need more than singles, while at 34 clues
 * almost none do. Nor is there any claim that Sudoku X "expert" is equivalent
 * in difficulty to classic "expert".
 *
 * A technique rater for the variant now exists (`rateX`), and `generateRatedX`
 * below uses it to certify tiers by solve log. `generateXPuzzle` output stays
 * clue-count-tiered and unrated — measured (Aug 2026, 24 seeds per tier,
 * rating every ladder puzzle with `rateX`): most boards at EVERY clue tier
 * fall to singles (novice 24/24, skilled 23/24, advanced 21/24, expert 9/24,
 * fiendish 7/24, ultimate 2/24 rate novice), so the clue ladder is monotone in
 * aggregate but an individual puzzle's clue count says little about its
 * technique tier.
 */
export function givensForXDifficulty(difficulty: Difficulty): number {
  if (difficulty === 'novice') return 34;
  if (difficulty === 'skilled') return 30;
  if (difficulty === 'advanced') return 27;
  if (difficulty === 'expert') return 24;
  if (difficulty === 'fiendish') return 22;
  return 20; // ultimate
}

export type GenerateXOptions = {
  /** Number or string. Same seed always yields the same puzzle. */
  seed?: XSeed;
  /** Fresh removal orders to try before giving up on the clue target. */
  maxAttempts?: number;
  /** Overrides the tier clue target. Mainly for calibration and tests. */
  targetGivens?: number;
};

function seedString(seed: XSeed | undefined): string {
  if (typeof seed === 'string') return seed;
  if (typeof seed === 'number') return rngSeedStringFromNumber(seed, 'x');
  return rngSeedStringFromNumber(Date.now(), 'x');
}

/**
 * Generates a Sudoku X puzzle with EXACTLY ONE solution, guaranteed — the
 * uniqueness check runs after every clue removal, so the returned puzzle is
 * unique no matter which tier or seed was asked for.
 *
 * The clue target is best-effort: a random removal order cannot always be dug
 * all the way down while keeping the solution unique. Each attempt uses a fresh
 * order; the first attempt that reaches the target wins, otherwise the attempt
 * that got closest is returned with `metClueTarget: false`. Uniqueness is never
 * traded away to hit a clue count. This function does not throw for any tier.
 * (Measured: every tier hits its target on the first attempt, so
 * `metClueTarget` is a safety net rather than a routine outcome.)
 *
 * Determinism is per (seed, difficulty): the difficulty is folded into the RNG
 * stream, so `seed: 'abc'` at `novice` and at `expert` are independent puzzles
 * on different solution grids, not the same dig stopped at two depths.
 */
export function generateXPuzzle(
  difficulty: Difficulty,
  opts?: GenerateXOptions,
): GeneratedXPuzzle {
  const base = seedString(opts?.seed);
  const maxAttempts = Math.max(1, Math.min(200, Math.floor(opts?.maxAttempts ?? 12)));
  const targetGivens = Math.max(
    0,
    Math.min(81, Math.floor(opts?.targetGivens ?? givensForXDifficulty(difficulty))),
  );

  let best: GeneratedXPuzzle | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    // Difficulty is part of the stream so each tier is an independent puzzle.
    const rng = createRng(`${base}|${difficulty}#${attempt}`);

    const solution = generateXSolutionGrid(rng);
    assertGrid(solution);

    const puzzleArr = solution.slice() as CellValue[];
    let givens = 81;

    for (const i of rng.shuffle(Array.from({ length: 81 }, (_, k) => k))) {
      if (givens <= targetGivens) break;
      const backup = puzzleArr[i]!;
      puzzleArr[i] = 0;

      // Unconditional: a removal that admits a second solution is undone.
      if (countXSolutionsUpTo2(puzzleArr) !== 1) {
        puzzleArr[i] = backup;
        continue;
      }
      givens--;
    }

    const puzzle = puzzleArr as unknown as Grid;
    const candidate: GeneratedXPuzzle = {
      puzzle,
      solution,
      givensMask: puzzle.map((v) => v !== 0),
      variant: 'sudoku-x',
      difficulty,
      givens,
      metClueTarget: givens <= targetGivens,
    };

    if (candidate.metClueTarget) return candidate;
    if (best === null || givens < best.givens) best = candidate;
  }

  // `best` is always set: the loop runs at least once and every iteration
  // produces a candidate.
  if (best === null) throw new Error(`Failed to generate Sudoku X puzzle for ${difficulty}`);
  return best;
}

// ---------------------------------------------------------------------------
// Technique-rated Sudoku X generation
// ---------------------------------------------------------------------------

export type RatedXPuzzle = {
  /** The playable grid; 0 = empty. */
  puzzle: Grid;
  /** The unique (under Sudoku X rules) solution. */
  solution: Grid;
  /** Length 81, true where `puzzle` holds a fixed given. */
  givensMask: ReadonlyArray<boolean>;
  variant: 'sudoku-x';
  requestedDifficulty: Difficulty;
  /**
   * Clue count actually reached. REPORTED, NOT PROMISED: unlike classic rated
   * generation there is no per-tier clue range for Sudoku X (the classic
   * ranges are calibrated for 27-unit boards and are simply wrong here), so
   * the certification is the solve log alone and the clue count is
   * informational.
   */
  clueCount: number;
  /** The exact string seed used; feeding it back reproduces this puzzle. */
  seedString: string;
  /** Rating from `rateX` (29 units; see `techniqueSolver/geometry.ts`). */
  rating: RateResult;
  /** True when the puzzle rates exactly at the tier with a signature technique in its log. */
  tierGateSatisfied: boolean;
  /** True when a signature technique for the requested tier appears in the solve log. */
  signatureSatisfied: boolean;
  /** True when this engine can certify a signature for the requested tier at all. */
  signatureCertifiable: boolean;
  attempts: number;
};

export type GenerateRatedXOptions = {
  /** Preferred: deterministic string seed. */
  seedString?: string;
  /** Legacy numeric seed; bridged onto the string-seeded RNG. */
  seed?: number;
  /** Fresh solution grids to try; defaults are measured per tier (see below). */
  maxAttempts?: number;
};

/**
 * Attempts per tier — measured Aug 2026 over 24 fixed seeds per tier
 * (`xbench-<tier>-0` to `-23`) on the same Windows laptop the classic budgets
 * were measured on:
 *
 *   tier      certified   time med / p90 / max    attempts med   clues min/med/max
 *   novice      24/24        2ms /    3ms /    8ms       1            36/36/36
 *   skilled     24/24        9ms /   29ms /   55ms       1            18/23/32
 *   advanced    24/24       14ms /   93ms /  167ms       1            18/22/29
 *   expert      24/24     1221ms / 5363ms / 6768ms      23            17/22/26
 *   fiendish    24/24       19ms /  165ms /  597ms       1            18/23/24
 *   ultimate    24/24      490ms / 1260ms / 1542ms       5            17/21/22
 *
 * Expert is expensive for the same reason classic Expert is: its only
 * implemented signatures are the fish, and a board that genuinely REQUIRES an
 * X-Wing or swordfish is rare — rarer still on an X board, where the
 * diagonals hand the colouring and chain techniques more material first. All
 * 24 bench seeds still certified inside the 512-attempt budget; a seed that
 * missed would fail honestly (`tierGateSatisfied: false`, real rating
 * attached).
 *
 * Ultimate is CHEAPER than classic Ultimate (median ~0.5s vs ~0.8s, far
 * smaller tail): 17-20 clue X boards stall beyond the implemented techniques
 * very often (14/24 in the ladder measurement), the dig loop treats a stall as
 * an overshoot and backs up a clue, and an exactly-Ultimate board surfaces
 * within a handful of attempts.
 *
 * The clue spread is the honest cost of promising no clue range: a certified
 * "skilled" X board can carry anywhere from 18 to 32 clues.
 */
const DEFAULT_X_ATTEMPTS: Readonly<Record<Difficulty, number>> = {
  novice: 12,
  skilled: 32,
  advanced: 64,
  expert: 512,
  fiendish: 32,
  ultimate: 64,
};

/**
 * Digging deeper than this is pointless: measured floor for uniqueness-
 * preserving digs on X boards is 17 clues (see `givensForXDifficulty`).
 */
const X_RATED_DIG_FLOOR = 17;

function xCluesOf(grid: ReadonlyArray<number>): number {
  let n = 0;
  for (const v of grid) if (v !== 0) n++;
  return n;
}

function xHasSignature(rating: RateResult, difficulty: Difficulty): boolean {
  const signatures = TIER_SIGNATURE_TECHNIQUES[difficulty];
  return rating.techniquesUsed.some((id) => signatures.has(id));
}

/** Exactly at tier, with the tier's signature present (contract 6.1-6.6). */
function xMeetsCertifiableGate(rating: RateResult, difficulty: Difficulty): boolean {
  if (!rating.ok || rating.tier === null) return false;
  if (rating.tier !== difficulty) return false;
  return xHasSignature(rating, difficulty);
}

/** Honest floor gate for tiers whose signatures are not implemented. */
function xMeetsFloorGate(rating: RateResult, difficulty: Difficulty): boolean {
  if (rating.reason !== 'beyond_implemented_techniques') return false;
  return tierRank(rating.tierFloor) <= tierRank(difficulty);
}

function toRatedX(
  puzzleArr: readonly number[],
  solution: Grid,
  requestedDifficulty: Difficulty,
  seedString: string,
  rating: RateResult,
  tierGateSatisfied: boolean,
  signatureCertifiable: boolean,
  attempts: number,
): RatedXPuzzle {
  const puzzle = Array.from(puzzleArr) as CellValue[];
  return {
    puzzle,
    solution,
    givensMask: puzzle.map((v) => v !== 0),
    variant: 'sudoku-x',
    requestedDifficulty,
    clueCount: xCluesOf(puzzle),
    seedString,
    rating,
    tierGateSatisfied,
    signatureSatisfied: xHasSignature(rating, requestedDifficulty),
    signatureCertifiable,
    attempts,
  };
}

/**
 * Honestly-rated Sudoku X generation — `generateRatedFreePlay`'s guarantees on
 * the diagonal variant, certified by `rateX`:
 *
 *  - Always: exactly one solution UNDER SUDOKU X RULES (re-checked after every
 *    single clue removal), every given equal to the solution cell, and a
 *    technique rating attached to the result.
 *  - On a gate hit (`tierGateSatisfied: true`): the puzzle is solved entirely
 *    inside the tier's allowed technique set and its log contains a signature
 *    technique for the tier — the same certification classic rated generation
 *    makes, under the X geometry documented in `techniqueSolver/geometry.ts`.
 *  - If no attempt satisfies the gate, the closest candidate is returned with
 *    `tierGateSatisfied: false` and its true (uncapped) rating attached.
 *
 * What it deliberately does NOT promise: a clue-count range. The classic
 * per-tier ranges are calibrated for 27-unit boards; on X boards the same
 * technique tier lives at very different clue counts (the diagonals carry
 * roughly 5-6 clues of extra constraint), and no measured X range exists yet.
 * `clueCount` is reported so a caller can build one honestly later.
 *
 * The dig loop rates with `maxTier` capped at the requested tier — a pure cost
 * control, exact for any board the tier can solve, because the shared pipeline
 * is a tier-prefix (see `generatorRated.ts`). The fallback is re-rated
 * uncapped before it is returned.
 */
export function generateRatedX(
  difficulty: Difficulty,
  opts?: GenerateRatedXOptions,
): RatedXPuzzle {
  const seedString =
    opts?.seedString ??
    (opts?.seed !== undefined
      ? rngSeedStringFromNumber(opts.seed, 'xrated')
      : `xrated:${Date.now().toString(36)}:${Math.floor(Math.random() * 0xffffffff).toString(36)}`);

  const maxAttempts = Math.max(
    1,
    Math.min(512, Math.floor(opts?.maxAttempts ?? DEFAULT_X_ATTEMPTS[difficulty])),
  );
  // Start rating a little above the tier's clue-ladder target; above that
  // there is nothing to evaluate yet.
  const ratingCeiling = givensForXDifficulty(difficulty) + 2;
  const signatureCertifiable = TIERS_WITH_CERTIFIABLE_SIGNATURE.includes(difficulty);

  let best: RatedXPuzzle | null = null;

  const considerBest = (candidate: RatedXPuzzle) => {
    if (best === null) {
      best = candidate;
      return;
    }
    // Prefer the rating closest to the ask; break ties toward fewer clues.
    const score = (c: RatedXPuzzle) => {
      const observed =
        c.rating.ok && c.rating.tier ? tierRank(c.rating.tier) : tierRank(c.rating.tierFloor);
      return Math.abs(observed - tierRank(difficulty)) * 10_000 + c.clueCount;
    };
    if (score(candidate) < score(best)) best = candidate;
  };

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const rng = createRng(`${seedString}#x${attempt}`);
    const solution = generateXSolutionGrid(rng);

    const puzzleArr = solution.slice() as number[];
    let clues = 81;
    const order = rng.shuffle(Array.from({ length: 81 }, (_, i) => i));

    for (const i of order) {
      if (puzzleArr[i] === 0) continue;
      if (clues <= X_RATED_DIG_FLOOR) break;

      const backup = puzzleArr[i]!;
      puzzleArr[i] = 0;

      // Invariant: exactly one Sudoku X solution after every removal.
      if (countXSolutionsUpTo2(puzzleArr) !== 1) {
        puzzleArr[i] = backup;
        continue;
      }
      clues--;

      if (clues > ratingCeiling) continue;

      const rating = rateX(puzzleArr, { checkUniqueness: false, maxTier: difficulty });
      const gate = signatureCertifiable
        ? xMeetsCertifiableGate(rating, difficulty)
        : xMeetsFloorGate(rating, difficulty);

      if (gate) {
        return toRatedX(
          puzzleArr,
          solution,
          difficulty,
          seedString,
          rating,
          true,
          signatureCertifiable,
          attempt + 1,
        );
      }

      const observedRank =
        rating.ok && rating.tier ? tierRank(rating.tier) : tierRank(rating.tierFloor);
      if (observedRank > tierRank(difficulty)) {
        // Overshot the tier: put the clue back and try removing a different one.
        puzzleArr[i] = backup;
        clues++;
        continue;
      }

      considerBest(
        toRatedX(
          puzzleArr,
          solution,
          difficulty,
          seedString,
          rating,
          false,
          signatureCertifiable,
          attempt + 1,
        ),
      );
    }

    const finalRating = rateX(puzzleArr, { checkUniqueness: false, maxTier: difficulty });
    considerBest(
      toRatedX(
        puzzleArr,
        solution,
        difficulty,
        seedString,
        finalRating,
        false,
        signatureCertifiable,
        attempt + 1,
      ),
    );
  }

  // The fallback is returned precisely because it did NOT meet the tier, so
  // the caller deserves its real, uncapped rating.
  const fallback = best as RatedXPuzzle | null;
  if (fallback !== null) {
    return { ...fallback, rating: rateX(fallback.puzzle, { checkUniqueness: false }) };
  }

  // Unreachable in practice: every attempt produces at least one candidate.
  throw new Error(`Failed to generate a rated Sudoku X puzzle for difficulty=${difficulty}`);
}
