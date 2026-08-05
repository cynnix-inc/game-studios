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
 *  - novice / skilled / advanced / expert: the returned puzzle is solvable using
 *    only the tier's allowed techniques AND its solve log contains at least one
 *    signature technique for that tier (contract 6.1-6.4). `tierGateSatisfied`
 *    is true. Advanced signatures are naked/hidden triples and simple colouring;
 *    Expert signatures are X-Wing and Swordfish (MULTI_COLORING is not
 *    implemented, so it can never be the certifying technique).
 *
 *  - fiendish / ultimate: their signatures (XY/XYZ/W wings, forcing chains, AIC,
 *    uniqueness logic, Nishio) are NOT implemented, so they cannot be certified
 *    and this code does not pretend otherwise. The gate used instead is an
 *    honest floor: the puzzle must be unsolvable by everything up to and
 *    including fish, which proves it is harder than Expert. The attached rating
 *    reports `tier: null`, `tierFloor: 'fiendish'`. `tierGateSatisfied` reflects
 *    that floor gate, never a signature claim.
 *
 * If no attempt satisfies the gate, the closest candidate is returned with
 * `tierGateSatisfied: false` and its true rating attached — the caller can then
 * label it honestly rather than receive a throw.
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
 * Attempts per tier, measured on this engine over 16 seeds per tier.
 *
 * Expert is by far the most expensive. Because contract section 7 runs simple
 * colouring (Advanced) BEFORE fish (Expert), any position a colour chain can
 * crack never reaches X-Wing, so a puzzle that genuinely requires a fish is
 * rare: roughly 1 in 100 random 22-26 clue digs. 512 attempts certified 16/16
 * seeds with a median of ~0.9s; smaller budgets miss. The other tiers hit their
 * gate in well under 100ms and their budgets are the tail-case ceiling only.
 */
const DEFAULT_ATTEMPTS: Readonly<Record<Difficulty, number>> = {
  novice: 12,
  skilled: 32,
  advanced: 384,
  expert: 512,
  fiendish: 40,
  ultimate: 64,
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
    // Prefer the candidate whose rating is closest to (but not above) the ask,
    // then the one with fewer clues.
    const score = (c: RatedPuzzle) => {
      const observed = c.rating.ok && c.rating.tier ? tierRank(c.rating.tier) : tierRank(c.rating.tierFloor);
      return Math.abs(observed - tierRank(difficulty)) * 100 + c.clueCount;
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

      const rating = rate(puzzleArr, { checkUniqueness: false });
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

    const finalRating = rate(puzzleArr, { checkUniqueness: false });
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

  if (tolerated !== null) return tolerated;
  if (best !== null) return best;

  // Unreachable in practice: every attempt produces at least one candidate.
  throw new Error(`Failed to generate a rated puzzle for difficulty=${difficulty}`);
}
