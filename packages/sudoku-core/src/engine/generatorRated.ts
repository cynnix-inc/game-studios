import type { CellValue, Grid } from './grid';
import type { Difficulty } from './difficulty';
import type { GeneratedPuzzle } from './generator';
import { createRng, rngSeedStringFromNumber } from './rng';
import { countSolutionsUpTo2Fast, generateSolutionGrid } from './fastSolve';
import { rate, type RateResult } from './techniqueSolver/rate';
import {
  TIER_CLUE_RANGE,
  TIER_SIGNATURE_TECHNIQUES,
  TIERS_WITH_CERTIFIABLE_SIGNATURE,
  tierRank,
} from './techniqueSolver/contract';

/**
 * Honestly-rated Free Play generation.
 *
 * This is a NEW entry point. It does not touch `generateContractGated`, which
 * is frozen because every published daily puzzle depends on its exact output.
 *
 * What it guarantees, per tier:
 *
 *  - Always: exactly one solution (re-checked after every single clue removal),
 *    every given equals the corresponding solution cell, and a rating produced
 *    by the non-searching technique solver is attached to the result.
 *
 *  - every tier: the returned puzzle is solvable using only that tier's allowed
 *    techniques AND its solve log contains at least one signature technique for
 *    the tier (contract 6.1-6.6). `tierGateSatisfied` is true. Which techniques
 *    can actually do the certifying, per tier:
 *      novice    FULL_HOUSE, HIDDEN_SINGLE
 *      skilled   NAKED_PAIR, HIDDEN_PAIR, POINTING_PAIR_TRIPLE, CLAIMING_BOX_LINE
 *      advanced  NAKED_TRIPLE, HIDDEN_TRIPLE, SIMPLE_COLORING
 *      expert    X_WING, SWORDFISH          (MULTI_COLORING not implemented)
 *      fiendish  XY_WING, XYZ_WING, W_WING, FORCING_CHAIN
 *      ultimate  AIC, UNIQUE_RECTANGLE      (NISHIO, BUG_PLUS_ONE not implemented)
 *
 * There is no longer an honest-floor path in normal use, because every tier has
 * at least one implemented signature technique. The floor gate is kept, and is
 * selected automatically by `TIERS_WITH_CERTIFIABLE_SIGNATURE`, so that removing
 * a technique withdraws the claim rather than silently keeping it.
 *
 * If no attempt satisfies the gate, the closest candidate is returned with
 * `tierGateSatisfied: false` and its true rating attached — the caller can then
 * label it honestly rather than receive a throw.
 *
 * Cost note: the dig loop rates with `maxTier` set to the requested tier. That
 * is a pure cost control — for a puzzle the tier can solve, a capped rating and
 * an uncapped one are identical — but it matters a lot, because most of what
 * generation does is discover that a candidate is too hard, and it does not need
 * to learn HOW too hard. The fallback candidate is re-rated without the cap
 * before it is returned, so a caller never receives a deliberately blinkered
 * rating.
 */

export type RatedPuzzle = GeneratedPuzzle & {
  requestedDifficulty: Difficulty;
  clueCount: number;
  /** The exact string seed used; feeding it back reproduces this puzzle. */
  seedString: string;
  /** Rating from the technique solver (contract section 8). */
  rating: RateResult;
  /** True when the puzzle met the full gate described above for its tier. */
  tierGateSatisfied: boolean;
  /** True when a signature technique for the requested tier appears in the solve log. */
  signatureSatisfied: boolean;
  /** True when this engine is able to certify a signature for the requested tier at all. */
  signatureCertifiable: boolean;
  attempts: number;
};

export type GenerateRatedFreePlayOptions = {
  /** Preferred: deterministic string seed. */
  seedString?: string;
  /** Legacy numeric seed; bridged onto the string-seeded RNG. */
  seed?: number;
  /**
   * Fresh solution grids to try. The per-tier defaults below are measured, not
   * guessed — see the note on `DEFAULT_ATTEMPTS`.
   */
  maxAttempts?: number;
};

/**
 * Attempts per tier — fresh solution grids to dig. Measured on this engine over
 * 24 seeds per tier, on a 2026-era Windows laptop:
 *
 *   tier      generation median / p90 / max      certified
 *   novice          1ms /     2ms /     5ms        24/24
 *   skilled        35ms /    69ms /    85ms        22/24
 *   advanced       73ms /   213ms /   720ms        24/24
 *   expert        932ms /  2516ms /  3471ms        22/24
 *   fiendish       36ms /    87ms /   148ms        24/24
 *   ultimate      155ms /   553ms /   709ms        24/24
 *
 * Expert is by far the most expensive, and the reason is the priority order,
 * not the technique. Contract section 7 runs simple colouring (Advanced) BEFORE
 * fish (Expert), so any position a colour chain can crack never reaches X-Wing:
 * a puzzle that genuinely REQUIRES a fish is roughly 1 in 100 random 22-26 clue
 * digs, and finding one takes many attempts.
 *
 * Fiendish and Ultimate are cheap by comparison, which is counter-intuitive
 * until you look at where they sit. Wings and chains are what a 20-24 clue
 * puzzle usually needs, so the tier is easy to hit; the cost is per-rating, not
 * per-attempt, and a single rating stays in single-digit milliseconds.
 *
 * Ultimate needs the large budget for a different reason: its clue window is
 * 17-22 and random digging seldom gets that low, so most attempts never reach a
 * board the gate can even look at. 64 attempts certified 19/24 seeds; 256
 * certifies 24/24 for about 10ms more at the median.
 */
const DEFAULT_ATTEMPTS: Readonly<Record<Difficulty, number>> = {
  novice: 12,
  skilled: 32,
  advanced: 384,
  expert: 512,
  fiendish: 96,
  ultimate: 256,
};

/**
 * Contract check C1 allows a clue count one outside the tier's target range as
 * long as the puzzle still rates correctly by solver. That tolerance is what
 * makes the tightest tiers reachable at all by random digging.
 */
const CLUE_TOLERANCE = 1;

function cluesOf(grid: ReadonlyArray<number>): number {
  let n = 0;
  for (const v of grid) if (v !== 0) n++;
  return n;
}

function toResult(
  puzzleArr: readonly number[],
  solution: Grid,
  requestedDifficulty: Difficulty,
  seedString: string,
  rating: RateResult,
  tierGateSatisfied: boolean,
  signatureSatisfied: boolean,
  signatureCertifiable: boolean,
  attempts: number,
): RatedPuzzle {
  const puzzle = Array.from(puzzleArr) as CellValue[];
  return {
    puzzle,
    solution,
    givensMask: puzzle.map((v) => v !== 0),
    requestedDifficulty,
    clueCount: cluesOf(puzzle),
    seedString,
    rating,
    tierGateSatisfied,
    signatureSatisfied,
    signatureCertifiable,
    attempts,
  };
}

function hasSignature(rating: RateResult, difficulty: Difficulty): boolean {
  const signatures = TIER_SIGNATURE_TECHNIQUES[difficulty];
  return rating.techniquesUsed.some((id) => signatures.has(id));
}

/**
 * True when `rating` shows the puzzle is exactly at `difficulty`: fully solved
 * inside the tier's allowed technique set, with the tier's signature present.
 */
function meetsCertifiableGate(rating: RateResult, difficulty: Difficulty): boolean {
  if (!rating.ok || rating.tier === null) return false;
  if (rating.tier !== difficulty) return false;
  return hasSignature(rating, difficulty);
}

/** Honest floor gate for tiers whose signatures are not implemented. */
function meetsFloorGate(rating: RateResult, difficulty: Difficulty): boolean {
  if (rating.reason !== 'beyond_implemented_techniques') return false;
  return tierRank(rating.tierFloor) <= tierRank(difficulty);
}

export function generateRatedFreePlay(
  difficulty: Difficulty,
  opts?: GenerateRatedFreePlayOptions,
): RatedPuzzle {
  const seedString =
    opts?.seedString ??
    (opts?.seed !== undefined
      ? rngSeedStringFromNumber(opts.seed, 'freeplay')
      : `freeplay:${Date.now().toString(36)}:${Math.floor(Math.random() * 0xffffffff).toString(36)}`);

  const maxAttempts = Math.max(
    1,
    Math.min(512, Math.floor(opts?.maxAttempts ?? DEFAULT_ATTEMPTS[difficulty])),
  );
  const target = TIER_CLUE_RANGE[difficulty];
  const range = { min: target.min - CLUE_TOLERANCE, max: target.max + CLUE_TOLERANCE };
  const signatureCertifiable = TIERS_WITH_CERTIFIABLE_SIGNATURE.includes(difficulty);

  let best: RatedPuzzle | null = null;
  // A gate-passing puzzle whose clue count is outside the tier's target range
  // but inside the +/-1 tolerance (contract check C1). Kept as a fallback while
  // we spend a bounded number of extra attempts looking for a strict-range hit.
  let tolerated: RatedPuzzle | null = null;
  let attemptsSinceTolerated = 0;
  const EXTRA_ATTEMPTS_AFTER_TOLERATED = 8;

  const considerBest = (candidate: RatedPuzzle) => {
    if (best === null) {
      best = candidate;
      return;
    }
    // Prefer, in order: the candidate whose rating is closest to the ask; then
    // one whose clue count is inside the contract's C1 tolerance; then fewer
    // clues. The middle term matters because the last candidate of an attempt
    // is offered up whatever its clue count — it is the safety net that
    // guarantees something is always returned — and without the penalty a
    // right-tier-but-too-many-clues board would beat a slightly-wrong-tier board
    // that is actually inside the range.
    const score = (c: RatedPuzzle) => {
      const observed = c.rating.ok && c.rating.tier ? tierRank(c.rating.tier) : tierRank(c.rating.tierFloor);
      const outsideRange = Math.max(0, c.clueCount - range.max, range.min - c.clueCount);
      return Math.abs(observed - tierRank(difficulty)) * 10_000 + outsideRange * 100 + c.clueCount;
    };
    if (score(candidate) < score(best)) best = candidate;
  };

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const rng = createRng(`${seedString}#a${attempt}`);
    const solution = generateSolutionGrid(rng);

    const puzzleArr = solution.slice() as number[];
    let clues = 81;
    const order = rng.shuffle(Array.from({ length: 81 }, (_, i) => i));

    for (const i of order) {
      if (puzzleArr[i] === 0) continue;
      if (clues <= range.min) break;

      const backup = puzzleArr[i]!;
      puzzleArr[i] = 0;

      // Invariant: exactly one solution after every removal.
      if (countSolutionsUpTo2Fast(puzzleArr) !== 1) {
        puzzleArr[i] = backup;
        continue;
      }
      clues--;

      // Above the tier's clue ceiling there is nothing to evaluate yet.
      if (clues > range.max) continue;

      const rating = rate(puzzleArr, { checkUniqueness: false, maxTier: difficulty });
      const gate = signatureCertifiable
        ? meetsCertifiableGate(rating, difficulty)
        : meetsFloorGate(rating, difficulty);

      if (gate) {
        const hit = toResult(
          puzzleArr,
          solution,
          difficulty,
          seedString,
          rating,
          true,
          hasSignature(rating, difficulty),
          signatureCertifiable,
          attempt + 1,
        );
        // Inside the contract's target clue range: done.
        if (hit.clueCount >= target.min && hit.clueCount <= target.max) return hit;
        // Otherwise it is only within the C1 tolerance — hold it and keep looking.
        if (tolerated === null || hit.clueCount < tolerated.clueCount) {
          tolerated = hit;
          attemptsSinceTolerated = 0;
        }
      }

      const observedRank = rating.ok && rating.tier ? tierRank(rating.tier) : tierRank(rating.tierFloor);
      if (observedRank > tierRank(difficulty)) {
        // Overshot the tier: put the clue back and try removing a different one.
        puzzleArr[i] = backup;
        clues++;
        continue;
      }

      considerBest(
        toResult(
          puzzleArr,
          solution,
          difficulty,
          seedString,
          rating,
          false,
          hasSignature(rating, difficulty),
          signatureCertifiable,
          attempt + 1,
        ),
      );
    }

    const finalRating = rate(puzzleArr, { checkUniqueness: false, maxTier: difficulty });
    considerBest(
      toResult(
        puzzleArr,
        solution,
        difficulty,
        seedString,
        finalRating,
        false,
        hasSignature(finalRating, difficulty),
        signatureCertifiable,
        attempt + 1,
      ),
    );

    if (tolerated !== null) {
      attemptsSinceTolerated++;
      if (attemptsSinceTolerated >= EXTRA_ATTEMPTS_AFTER_TOLERATED) break;
    }
  }

  // A gate hit rates identically capped or uncapped, so `tolerated` needs no
  // rework. The fallback does: it is returned precisely because it did NOT meet
  // the tier, and the caller deserves its real rating rather than "at least
  // harder than what I bothered to try".
  if (tolerated !== null) return tolerated;
  // `best` is only ever assigned inside `considerBest`, which the compiler
  // cannot see through, so it needs re-widening before use.
  const fallback = best as RatedPuzzle | null;
  if (fallback !== null) {
    return { ...fallback, rating: rate(fallback.puzzle, { checkUniqueness: false }) };
  }

  // Unreachable in practice: every attempt produces at least one candidate.
  throw new Error(`Failed to generate a rated puzzle for difficulty=${difficulty}`);
}
