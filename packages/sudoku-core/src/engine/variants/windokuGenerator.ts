/**
 * Windoku puzzle generation with unconditional unique-solution enforcement.
 *
 * Same construction as `generateUnique` in `generator.ts` and
 * `generateXPuzzle` in `xGenerator.ts`: build a full solution, then dig clues
 * out one at a time, re-checking "exactly one solution" after EVERY removal
 * and restoring the clue when the removal would break uniqueness. The
 * invariant therefore holds at every step, not just at the end.
 *
 * One dig pass per attempt is enough: removing a clue can only ever add
 * solutions, so a cell that cannot be removed now can never become removable
 * after further removals.
 */

import { assertGrid, type CellValue, type Grid } from '../grid';
import { DIFFICULTIES, type Difficulty } from '../difficulty';
import { createRng, rngSeedStringFromNumber } from '../rng';
import { countWindokuSolutionsUpTo2, generateWindokuSolutionGrid } from './windokuSolve';
import { rateW, type RateResult } from '../techniqueSolver/rate';
import {
  TIER_SIGNATURE_TECHNIQUES,
  TIERS_WITH_CERTIFIABLE_SIGNATURE,
  tierRank,
} from '../techniqueSolver/contract';

/** Windoku uses the same locked difficulty names as classic. */
export const WINDOKU_DIFFICULTIES = DIFFICULTIES;

/** A numeric seed (bridged onto the string RNG) or a string seed. */
export type WindokuSeed = number | string;

export type GeneratedWindokuPuzzle = {
  /** The playable grid; 0 = empty. */
  puzzle: Grid;
  /** The unique solution. */
  solution: Grid;
  /** Length 81, true where `puzzle` holds a fixed given. */
  givensMask: ReadonlyArray<boolean>;
  /** Marks this as a window puzzle so a consumer cannot mistake it for classic. */
  variant: 'windoku';
  difficulty: Difficulty;
  /** Clue count actually achieved. */
  givens: number;
  /** True when the dig reached the tier's clue target. */
  metClueTarget: boolean;
};

/**
 * Clue targets for Windoku.
 *
 * WHY THESE DIFFER FROM CLASSIC (`givensForDifficulty`, 40/34/30/26/24/22)
 * AND FROM SUDOKU X (`givensForXDifficulty`, 34/30/27/24/22/20): the four
 * windows are four extra units — twice the extra constraint the X diagonals
 * carry — so the same clue count produces an even more forced puzzle, and
 * uniqueness survives digging deeper still.
 *
 * HOW THESE NUMBERS WERE CHOSEN (measured on this machine, Aug 2026):
 *
 * 1. Achievable floor. Running the identical dig algorithm — same solution
 *    grids, same removal orders — with the window constraint vs without it,
 *    over 30 seeds, unbounded target:
 *       classic oracle:  min 21, median 25, max 27
 *       windoku oracle:  min 14, median 16, max 18
 *    The windows buy roughly 8-9 clues of extra depth (the X diagonals buy
 *    5-6), so classic AND X clue targets are both wrong for this variant.
 *
 * 2. Tier shape. Each tier was then measured against
 *    `solveWindokuWithSingles` (naked + hidden singles only) — a lower bound
 *    on difficulty. Share of puzzles that fall out to singles alone
 *    (40 puzzles per tier for the top three, 100 for the bottom three):
 *       novice    32 clues   98%
 *       skilled   28 clues   88%
 *       advanced  25 clues   75%
 *       expert    22 clues   35%
 *       fiendish  20 clues   13%
 *       ultimate  17 clues    1%
 *    The ladder is monotone and spans the whole range, so each step is a real
 *    change in how forced the puzzle is. Every tier reached its target on the
 *    first dig attempt in every measured run (16 clues is where misses start:
 *    97/100). The hardest tier stays 3 above the observed floor.
 *
 * READ THE HONEST MEANING: these are clue-count tiers with a guaranteed unique
 * solution, characterised STATISTICALLY against singles-solvability. They are
 * NOT technique-rated. An individual "expert" puzzle is not proven to be
 * harder than an individual "skilled" one — the claim is only distributional:
 * at 22 clues about two thirds of puzzles need more than singles, while at 32
 * clues almost none do. Unlike X's ultimate (0% at 20 clues), Windoku's
 * ultimate is "almost never": 1 of 100 measured 17-clue boards still fell to
 * singles. Nor is there any claim that a Windoku tier is equivalent in
 * difficulty to the classic or X tier of the same name.
 *
 * A technique rater for the variant exists (`rateW`), and `generateRatedWindoku`
 * below uses it to certify tiers by solve log. `generateWindokuPuzzle` output
 * stays clue-count-tiered and unrated — measured (Aug 2026, 24 seeds per tier,
 * rating every ladder puzzle with `rateW`): the easy tiers mostly rate novice
 * (novice 24/24, skilled 22/24, advanced 17/24, expert 11/24), while the hard
 * tiers spread wide (fiendish: 10 fiendish / 5 skilled / 4 advanced / 3 stall
 * / 2 novice; ultimate: 14 stall past implemented techniques / 4 fiendish /
 * 3 advanced / 2 skilled / 1 ultimate). The clue ladder is monotone in
 * aggregate but an individual puzzle's clue count says little about its
 * technique tier.
 */
export function givensForWindokuDifficulty(difficulty: Difficulty): number {
  if (difficulty === 'novice') return 32;
  if (difficulty === 'skilled') return 28;
  if (difficulty === 'advanced') return 25;
  if (difficulty === 'expert') return 22;
  if (difficulty === 'fiendish') return 20;
  return 17; // ultimate
}

export type GenerateWindokuOptions = {
  /** Number or string. Same seed always yields the same puzzle. */
  seed?: WindokuSeed;
  /** Fresh removal orders to try before giving up on the clue target. */
  maxAttempts?: number;
  /** Overrides the tier clue target. Mainly for calibration and tests. */
  targetGivens?: number;
};

function seedString(seed: WindokuSeed | undefined): string {
  if (typeof seed === 'string') return seed;
  if (typeof seed === 'number') return rngSeedStringFromNumber(seed, 'w');
  return rngSeedStringFromNumber(Date.now(), 'w');
}

/**
 * Generates a Windoku puzzle with EXACTLY ONE solution, guaranteed — the
 * uniqueness check runs after every clue removal, so the returned puzzle is
 * unique no matter which tier or seed was asked for.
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
 * SEED NAMESPACE: the RNG stream is `windoku|<seed>|<difficulty>#<attempt>`
 * and numeric seeds bridge through the `w:` namespace, so no Windoku puzzle
 * can share an RNG stream with the classic, Sudoku X (`x:`/`...|tier#n`
 * without the prefix) or daily seed spaces.
 */
export function generateWindokuPuzzle(
  difficulty: Difficulty,
  opts?: GenerateWindokuOptions,
): GeneratedWindokuPuzzle {
  const base = seedString(opts?.seed);
  const maxAttempts = Math.max(1, Math.min(200, Math.floor(opts?.maxAttempts ?? 12)));
  const targetGivens = Math.max(
    0,
    Math.min(81, Math.floor(opts?.targetGivens ?? givensForWindokuDifficulty(difficulty))),
  );

  let best: GeneratedWindokuPuzzle | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    // Difficulty is part of the stream so each tier is an independent puzzle;
    // the "windoku|" prefix keeps the stream out of every other seed space.
    const rng = createRng(`windoku|${base}|${difficulty}#${attempt}`);

    const solution = generateWindokuSolutionGrid(rng);
    assertGrid(solution);

    const puzzleArr = solution.slice() as CellValue[];
    let givens = 81;

    for (const i of rng.shuffle(Array.from({ length: 81 }, (_, k) => k))) {
      if (givens <= targetGivens) break;
      const backup = puzzleArr[i]!;
      puzzleArr[i] = 0;

      // Unconditional: a removal that admits a second solution is undone.
      if (countWindokuSolutionsUpTo2(puzzleArr) !== 1) {
        puzzleArr[i] = backup;
        continue;
      }
      givens--;
    }

    const puzzle = puzzleArr as unknown as Grid;
    const candidate: GeneratedWindokuPuzzle = {
      puzzle,
      solution,
      givensMask: puzzle.map((v) => v !== 0),
      variant: 'windoku',
      difficulty,
      givens,
      metClueTarget: givens <= targetGivens,
    };

    if (candidate.metClueTarget) return candidate;
    if (best === null || givens < best.givens) best = candidate;
  }

  // `best` is always set: the loop runs at least once and every iteration
  // produces a candidate.
  if (best === null) throw new Error(`Failed to generate Windoku puzzle for ${difficulty}`);
  return best;
}

// ---------------------------------------------------------------------------
// Technique-rated Windoku generation
// ---------------------------------------------------------------------------

export type RatedWindokuPuzzle = {
  /** The playable grid; 0 = empty. */
  puzzle: Grid;
  /** The unique (under Windoku rules) solution. */
  solution: Grid;
  /** Length 81, true where `puzzle` holds a fixed given. */
  givensMask: ReadonlyArray<boolean>;
  variant: 'windoku';
  requestedDifficulty: Difficulty;
  /**
   * Clue count actually reached. REPORTED, NOT PROMISED: as with Sudoku X
   * there is no per-tier clue range for Windoku (the classic ranges are
   * calibrated for 27-unit boards and are simply wrong here), so the
   * certification is the solve log alone and the clue count is informational.
   */
  clueCount: number;
  /** The exact string seed used; feeding it back reproduces this puzzle. */
  seedString: string;
  /** Rating from `rateW` (31 units; see `techniqueSolver/geometry.ts`). */
  rating: RateResult;
  /** True when the puzzle rates exactly at the tier with a signature technique in its log. */
  tierGateSatisfied: boolean;
  /** True when a signature technique for the requested tier appears in the solve log. */
  signatureSatisfied: boolean;
  /** True when this engine can certify a signature for the requested tier at all. */
  signatureCertifiable: boolean;
  attempts: number;
};

export type GenerateRatedWindokuOptions = {
  /** Preferred: deterministic string seed. */
  seedString?: string;
  /** Legacy numeric seed; bridged onto the string-seeded RNG. */
  seed?: number;
  /** Fresh solution grids to try; defaults are measured per tier (see below). */
  maxAttempts?: number;
};

/**
 * Attempts per tier — measured Aug 2026 on the same Windows laptop the classic
 * and X budgets were measured on, over fixed seeds (`wbench-<tier>-<n>`;
 * 24 seeds for novice/skilled/advanced/fiendish, 12 for ultimate, 8 for
 * expert — expert is minutes-per-batch territory, so its sample is smaller):
 *
 *   tier      certified   time med / p90 / max     attempts med   clues min/med/max
 *   novice      24/24        2ms /    6ms /   13ms       1            34/34/34
 *   skilled     24/24        7ms /   29ms /   49ms       1            18/22/30
 *   advanced    24/24       37ms /  104ms /  576ms       2            16/22/26
 *   expert        8/8     2277ms / 7206ms / 7206ms      24            17/21/23
 *   fiendish    24/24       32ms /  193ms /  337ms       1            16/19/22
 *   ultimate    12/12      903ms / 2203ms / 9805ms       7            16/18/19
 *
 * Expert is expensive for the same reason classic and X Expert are: its only
 * implemented signatures are the fish, and a board that genuinely REQUIRES an
 * X-Wing or swordfish is rare — rarer still under 31 units, where the windows
 * hand the colouring and chain techniques even more material first. All bench
 * seeds still certified inside the 512-attempt budget; a seed that missed
 * would fail honestly (`tierGateSatisfied: false`, real rating attached).
 *
 * Ultimate is HEAVIER than X Ultimate (median ~0.9s vs ~0.5s, with a ~10s
 * worst case in the bench): 16-19 clue Windoku boards stall beyond the
 * implemented techniques very often (14/24 in the ladder measurement), the
 * dig loop treats a stall as an overshoot and backs up a clue, and more
 * backing-up is needed before an exactly-Ultimate board surfaces.
 *
 * The clue spread is the honest cost of promising no clue range: a certified
 * "skilled" Windoku board can carry anywhere from 18 to 30 clues.
 */
const DEFAULT_WINDOKU_ATTEMPTS: Readonly<Record<Difficulty, number>> = {
  novice: 12,
  skilled: 32,
  advanced: 64,
  expert: 512,
  fiendish: 32,
  ultimate: 64,
};

/**
 * Digging deeper than this is pointless: measured floor for uniqueness-
 * preserving digs on Windoku boards is 14 clues (see
 * `givensForWindokuDifficulty`).
 */
const WINDOKU_RATED_DIG_FLOOR = 14;

function windokuCluesOf(grid: ReadonlyArray<number>): number {
  let n = 0;
  for (const v of grid) if (v !== 0) n++;
  return n;
}

function wHasSignature(rating: RateResult, difficulty: Difficulty): boolean {
  const signatures = TIER_SIGNATURE_TECHNIQUES[difficulty];
  return rating.techniquesUsed.some((id) => signatures.has(id));
}

/** Exactly at tier, with the tier's signature present (contract 6.1-6.6). */
function wMeetsCertifiableGate(rating: RateResult, difficulty: Difficulty): boolean {
  if (!rating.ok || rating.tier === null) return false;
  if (rating.tier !== difficulty) return false;
  return wHasSignature(rating, difficulty);
}

/** Honest floor gate for tiers whose signatures are not implemented. */
function wMeetsFloorGate(rating: RateResult, difficulty: Difficulty): boolean {
  if (rating.reason !== 'beyond_implemented_techniques') return false;
  return tierRank(rating.tierFloor) <= tierRank(difficulty);
}

function toRatedWindoku(
  puzzleArr: readonly number[],
  solution: Grid,
  requestedDifficulty: Difficulty,
  seedStr: string,
  rating: RateResult,
  tierGateSatisfied: boolean,
  signatureCertifiable: boolean,
  attempts: number,
): RatedWindokuPuzzle {
  const puzzle = Array.from(puzzleArr) as CellValue[];
  return {
    puzzle,
    solution,
    givensMask: puzzle.map((v) => v !== 0),
    variant: 'windoku',
    requestedDifficulty,
    clueCount: windokuCluesOf(puzzle),
    seedString: seedStr,
    rating,
    tierGateSatisfied,
    signatureSatisfied: wHasSignature(rating, requestedDifficulty),
    signatureCertifiable,
    attempts,
  };
}

/**
 * Honestly-rated Windoku generation — `generateRatedX`'s guarantees on the
 * window variant, certified by `rateW`:
 *
 *  - Always: exactly one solution UNDER WINDOKU RULES (re-checked after every
 *    single clue removal), every given equal to the solution cell, and a
 *    technique rating attached to the result.
 *  - On a gate hit (`tierGateSatisfied: true`): the puzzle is solved entirely
 *    inside the tier's allowed technique set and its log contains a signature
 *    technique for the tier — the same certification classic rated generation
 *    makes, under the Windoku geometry documented in
 *    `techniqueSolver/geometry.ts`.
 *  - If no attempt satisfies the gate, the closest candidate is returned with
 *    `tierGateSatisfied: false` and its true (uncapped) rating attached.
 *
 * What it deliberately does NOT promise: a clue-count range. `clueCount` is
 * reported so a caller can build one honestly later.
 *
 * The dig loop rates with `maxTier` capped at the requested tier — a pure cost
 * control, exact for any board the tier can solve, because the shared pipeline
 * is a tier-prefix (see `generatorRated.ts`). The fallback is re-rated
 * uncapped before it is returned.
 */
export function generateRatedWindoku(
  difficulty: Difficulty,
  opts?: GenerateRatedWindokuOptions,
): RatedWindokuPuzzle {
  const seedStr =
    opts?.seedString ??
    (opts?.seed !== undefined
      ? rngSeedStringFromNumber(opts.seed, 'wrated')
      : `wrated:${Date.now().toString(36)}:${Math.floor(Math.random() * 0xffffffff).toString(36)}`);

  const maxAttempts = Math.max(
    1,
    Math.min(512, Math.floor(opts?.maxAttempts ?? DEFAULT_WINDOKU_ATTEMPTS[difficulty])),
  );
  // Start rating a little above the tier's clue-ladder target; above that
  // there is nothing to evaluate yet.
  const ratingCeiling = givensForWindokuDifficulty(difficulty) + 2;
  const signatureCertifiable = TIERS_WITH_CERTIFIABLE_SIGNATURE.includes(difficulty);

  let best: RatedWindokuPuzzle | null = null;

  const considerBest = (candidate: RatedWindokuPuzzle) => {
    if (best === null) {
      best = candidate;
      return;
    }
    // Prefer the rating closest to the ask; break ties toward fewer clues.
    const score = (c: RatedWindokuPuzzle) => {
      const observed =
        c.rating.ok && c.rating.tier ? tierRank(c.rating.tier) : tierRank(c.rating.tierFloor);
      return Math.abs(observed - tierRank(difficulty)) * 10_000 + c.clueCount;
    };
    if (score(candidate) < score(best)) best = candidate;
  };

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const rng = createRng(`${seedStr}#w${attempt}`);
    const solution = generateWindokuSolutionGrid(rng);

    const puzzleArr = solution.slice() as number[];
    let clues = 81;
    const order = rng.shuffle(Array.from({ length: 81 }, (_, i) => i));

    for (const i of order) {
      if (puzzleArr[i] === 0) continue;
      if (clues <= WINDOKU_RATED_DIG_FLOOR) break;

      const backup = puzzleArr[i]!;
      puzzleArr[i] = 0;

      // Invariant: exactly one Windoku solution after every removal.
      if (countWindokuSolutionsUpTo2(puzzleArr) !== 1) {
        puzzleArr[i] = backup;
        continue;
      }
      clues--;

      if (clues > ratingCeiling) continue;

      const rating = rateW(puzzleArr, { checkUniqueness: false, maxTier: difficulty });
      const gate = signatureCertifiable
        ? wMeetsCertifiableGate(rating, difficulty)
        : wMeetsFloorGate(rating, difficulty);

      if (gate) {
        return toRatedWindoku(
          puzzleArr,
          solution,
          difficulty,
          seedStr,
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
        toRatedWindoku(
          puzzleArr,
          solution,
          difficulty,
          seedStr,
          rating,
          false,
          signatureCertifiable,
          attempt + 1,
        ),
      );
    }

    const finalRating = rateW(puzzleArr, { checkUniqueness: false, maxTier: difficulty });
    considerBest(
      toRatedWindoku(
        puzzleArr,
        solution,
        difficulty,
        seedStr,
        finalRating,
        false,
        signatureCertifiable,
        attempt + 1,
      ),
    );
  }

  // The fallback is returned precisely because it did NOT meet the tier, so
  // the caller deserves its real, uncapped rating.
  const fallback = best as RatedWindokuPuzzle | null;
  if (fallback !== null) {
    return { ...fallback, rating: rateW(fallback.puzzle, { checkUniqueness: false }) };
  }

  // Unreachable in practice: every attempt produces at least one candidate.
  throw new Error(`Failed to generate a rated Windoku puzzle for difficulty=${difficulty}`);
}
