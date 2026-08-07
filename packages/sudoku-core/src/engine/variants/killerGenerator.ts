/**
 * Killer puzzle generation with unconditional unique-solution enforcement.
 *
 * The construction is NOT the dig used by every other variant, because there is nothing to dig: the
 * puzzle is the cage layout itself. Instead:
 *
 *   build a solution -> partition it into cages -> sum each cage from the solution ->
 *   ask whether those cages alone admit exactly one solution -> keep it or throw the whole
 *   layout away and partition again.
 *
 * Uniqueness is therefore enforced by CONSTRUCTION-AND-TEST rather than by re-checking after each
 * removal, but the guarantee delivered to the caller is identical and just as absolute: a returned
 * puzzle has exactly one solution, or the function does not return it. A layout whose count is
 * unknown (the counter hit its node cap) is discarded exactly like an ambiguous one — the one
 * outcome that must never happen is shipping a puzzle with two solutions because the search was
 * truncated.
 *
 * Cage repeats are impossible by construction too: `partitionIntoCages` only ever grows a cage
 * into a neighbour whose solution digit the cage does not already hold.
 *
 * The easier tiers then REVEAL some digits on top of the finished layout (see
 * `givensForKillerDifficulty`). Uniqueness is proven on the empty grid before anything is revealed,
 * so the head start can never be what makes a board solvable.
 */

import { assertGrid, type Grid } from '../grid';
import { DIFFICULTIES, type Difficulty } from '../difficulty';
import { generateSolutionGrid } from '../fastSolve';
import { createRng, rngSeedStringFromNumber } from '../rng';
import {
  cageOfCell,
  cageSumsFromSolution,
  validateCages,
  type KillerCages,
} from './killerConstraints';
import { countKillerSolutionsUpTo2, partitionIntoCages } from './killerSolve';

/** Killer uses the same locked difficulty names as classic. */
export const KILLER_DIFFICULTIES = DIFFICULTIES;

/** A numeric seed (bridged onto the string RNG) or a string seed. */
export type KillerSeed = number | string;

export type GeneratedKillerPuzzle = {
  /**
   * The playable grid. Zero where the player must work it out, and the solved digit where the
   * tier reveals one. The hardest tier reveals nothing, so its grid is all zeros.
   */
  puzzle: Grid;
  /** The unique solution. */
  solution: Grid;
  /** The cage layout — this IS the puzzle. */
  cages: KillerCages;
  /** Cage index per cell, precomputed so consumers need not rebuild it. */
  cageOf: ReadonlyArray<number>;
  /** Length 81, true where `puzzle` holds a revealed digit. */
  givensMask: ReadonlyArray<boolean>;
  variant: 'killer';
  difficulty: Difficulty;
  /** How many cages the accepted layout has. */
  cageCount: number;
  /** How many partition attempts it took. Diagnostic; not part of the contract. */
  attempts: number;
};

/**
 * The largest cage a tier will build.
 *
 * WHY MAXIMUM CAGE SIZE IS THE DIFFICULTY LEVER. Every other variant tiers on clue count, which
 * Killer has none of. What it has instead is cage structure, and the smaller the cages the more
 * arithmetic is pinned down for free: a two-cell cage summing to 17 is {8,9} before you place
 * anything, while a five-cell cage summing to 25 is barely a constraint at all. So the ladder runs
 * from small, informative cages to large, loose ones.
 *
 * HOW THESE WERE CHOSEN (measured on this machine, Aug 2026, with the committed
 * `scripts/probe-killer.ts` and `scripts/probe-killer-shapes.ts`), and TWO FINDINGS THAT DO NOT
 * MATCH THE OTHER VARIANTS AT ALL:
 *
 * 1. Viability and cost, per (min, max) cage size, generating until 12 unique puzzles or 20s:
 *       min 1 max 2:  67% of layouts unique,  36 singletons/puzzle,  instant
 *       min 1 max 3:  55%,                    22 singletons,         instant
 *       min 2 max 3:  31%,                     7 singletons,         ~7ms each
 *       min 2 max 4:  16%,                     6 singletons,         ~90ms each
 *       min 3 max 4:  13%,                     7 singletons,         ~3.5s each
 *       min 2 max 5:  11%,                     7 singletons,         ~2.5s each
 *       min 3 max 5:   9%,                     6 singletons,         ~6.7s each
 *       min 4 max 5:   0% in 13 tries         — not generatable at all in the budget
 *
 * 2. **The singles probe is useless as a ladder instrument here.** Singles alone solve 100% of
 *    (1,2) boards and 92% of (1,3) boards — and then 0% of everything from (2,3) onward. There is
 *    no gradient: the moment one-cell cages stop dominating, the easiest reasoning stops finishing
 *    boards entirely. So unlike Sudoku X, Windoku and Even/Odd, the Killer tiers CANNOT be
 *    characterised as "x% fall out to singles", and no such claim is made anywhere.
 *
 * WHAT THE TIERS ACTUALLY DIFFER BY, therefore, is cage STRUCTURE, which is objective and
 * describable without a difficulty claim: how large the cages get, how many one-cell giveaways
 * remain, and how many cages there are. That is what the player-facing copy says.
 *
 * THE CONSEQUENCE FOR SHIPPING: the last two tiers cost seconds per puzzle, so they cannot be
 * generated synchronously while a player waits the way X, Windoku and Even/Odd are. Killer needs
 * PRE-GENERATED PACKS, exactly as classic Free Play already uses and for exactly the same reason.
 * This generator is the right thing to build those packs with; it is not the right thing to call
 * from a screen.
 *
 * NOTE ON THE CAGE-SIZE FIGURES BELOW: they were measured when the easy tiers used one-cell cages
 * to be easy. They no longer do — every tier now uses proper multi-cell cages and the easier ones
 * reveal digits instead — so the ladder here starts at (2,3) rather than (1,2). The per-shape
 * viability and cost numbers are unchanged, since they describe the shapes themselves.
 */
export function maxCageSizeForDifficulty(difficulty: Difficulty): number {
  if (difficulty === 'novice') return 3;
  if (difficulty === 'skilled') return 3;
  if (difficulty === 'advanced') return 4;
  if (difficulty === 'expert') return 4;
  if (difficulty === 'fiendish') return 4;
  return 5; // ultimate
}

/**
 * The smallest cage size a tier aims for — the ladder's second lever, and the one that separates
 * the tiers that share a maximum size.
 *
 * A one-cell cage is a given digit wearing a cage's clothes: its sum IS the answer. Two-cell cages
 * are nearly as generous. So raising the FLOOR removes free information without touching the
 * ceiling, which is how `expert` differs from `advanced` (same max of 4) and `ultimate` from
 * `fiendish` (same max of 5).
 *
 * This is a target, not a guarantee: a cell whose every neighbour is already taken has to become a
 * singleton whatever the tier asks for. `singletonBudgetForDifficulty` is what actually bounds
 * those, and the two work together — the floor makes singletons rare, the budget rejects a layout
 * that still ended up with too many.
 */
export function minCageSizeForDifficulty(difficulty: Difficulty): number {
  if (difficulty === 'novice') return 2;
  if (difficulty === 'skilled') return 2;
  if (difficulty === 'advanced') return 2;
  if (difficulty === 'expert') return 2;
  if (difficulty === 'fiendish') return 3;
  return 3; // ultimate — (4,5) was not generatable at all in the measured budget
}

/**
 * How many one-cell cages a tier will tolerate in an accepted layout.
 *
 * Not zero even at the top: the partition cannot always avoid a stranded cell, and rejecting every
 * such layout would cost far more attempts than the free given is worth. The budgets below are set
 * from the measured singleton counts each floor actually produces.
 */
export function singletonBudgetForDifficulty(difficulty: Difficulty): number {
  if (difficulty === 'novice') return 10;
  if (difficulty === 'skilled') return 10;
  // Measured: raising the floor to 2 already drops singletons from ~22 per puzzle to ~7, and
  // rejecting below that costs far more attempts than the free given is worth.
  if (difficulty === 'advanced') return 10;
  if (difficulty === 'expert') return 8;
  if (difficulty === 'fiendish') return 8;
  return 8; // ultimate
}

/**
 * How many digits a tier reveals up front.
 *
 * WHY KILLER HAS GIVENS AT ALL (owner decision 2026-08-07, from a side-by-side with the market
 * leader). The first pass made the easy tiers easy by shrinking cages to one or two cells, which
 * hands over the same information but produces a board of ~58 tiny boxes: it does not look like
 * Killer, and no amount of redrawing fixes that. The reference implementations do the opposite —
 * cages stay a normal size at every level, and the easier levels simply start with some digits
 * already filled in, with only the very hardest board completely blank. That is what this is.
 *
 * THE SAFETY PROPERTY THAT MAKES THIS FREE: the cages ALONE already pin down exactly one solution
 * (that is what the generator proves before it reveals anything). Revealing a digit can only ever
 * remove solutions, and there is only one to begin with, so no amount of revealing can make a
 * puzzle ambiguous, and a player who ignores the given digits entirely still has a sound puzzle.
 * The revealed digits are a head start, never a crutch the uniqueness depends on.
 */
export function givensForKillerDifficulty(difficulty: Difficulty): number {
  if (difficulty === 'novice') return 26;
  if (difficulty === 'skilled') return 20;
  if (difficulty === 'advanced') return 14;
  if (difficulty === 'expert') return 8;
  if (difficulty === 'fiendish') return 3;
  return 0; // ultimate — completely blank, the purist Killer board
}

export type GenerateKillerOptions = {
  /** Number or string. Same seed always yields the same puzzle. */
  seed?: KillerSeed;
  /** Fresh cage layouts to try before giving up. */
  maxAttempts?: number;
  /** Overrides the tier's maximum cage size. Mainly for calibration and tests. */
  maxCageSize?: number;
  /** Overrides the tier's minimum cage size. Mainly for calibration and tests. */
  minCageSize?: number;
  /** Overrides the tier's singleton budget. Mainly for calibration and tests. */
  singletonBudget?: number;
  /** Overrides how many digits are revealed. Mainly for calibration and tests. */
  givens?: number;
};

/** Attempts before giving up. Sized from the measured per-size success rates above. */
export const DEFAULT_KILLER_ATTEMPTS = 60;

function seedString(seed: KillerSeed | undefined): string {
  if (typeof seed === 'string') return seed;
  if (typeof seed === 'number') return rngSeedStringFromNumber(seed, 'k');
  return rngSeedStringFromNumber(Date.now(), 'k');
}

/**
 * Generates a Killer puzzle whose cages admit EXACTLY ONE solution.
 *
 * Unlike the other variants' generators this one CAN fail: a tier's cage-size and singleton
 * constraints are not always satisfiable inside `maxAttempts`, and returning an ambiguous puzzle
 * instead is not an option. Failure throws, so a caller cannot mistake it for success — the app
 * treats that the way it treats any generation failure.
 *
 * Determinism is per (seed, difficulty): the difficulty is folded into the RNG stream.
 *
 * SEED NAMESPACE: the stream is `killer|<seed>|<difficulty>#<attempt>` and numeric seeds bridge
 * through the `k:` namespace, so no Killer puzzle can share an RNG stream with classic, Sudoku X
 * (`x:`), Windoku (`w:`), Even/Odd (`eo:`) or the daily seed space.
 */
export function generateKillerPuzzle(
  difficulty: Difficulty,
  opts?: GenerateKillerOptions,
): GeneratedKillerPuzzle {
  const base = seedString(opts?.seed);
  const maxAttempts = Math.max(1, Math.min(500, Math.floor(opts?.maxAttempts ?? DEFAULT_KILLER_ATTEMPTS)));
  const maxCageSize = Math.max(1, Math.min(6, Math.floor(opts?.maxCageSize ?? maxCageSizeForDifficulty(difficulty))));
  const minCageSize = Math.max(
    1,
    Math.min(maxCageSize, Math.floor(opts?.minCageSize ?? minCageSizeForDifficulty(difficulty))),
  );
  const singletonBudget = opts?.singletonBudget ?? singletonBudgetForDifficulty(difficulty);

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const rng = createRng(`killer|${base}|${difficulty}#${attempt}`);

    const solution = generateSolutionGrid(rng);
    assertGrid(solution);

    const groups = partitionIntoCages(solution, rng, maxCageSize, minCageSize);
    const singletons = groups.filter((g) => g.length === 1).length;
    if (singletons > singletonBudget) continue;

    const cages = cageSumsFromSolution(groups, solution);
    const valid = validateCages(cages);
    if (!valid.ok) continue;

    const cageOf = cageOfCell(cages);
    const empty = Array.from({ length: 81 }, () => 0);

    // 'unknown' (search truncated) is discarded exactly like 'ambiguous'. Never ship a maybe.
    if (countKillerSolutionsUpTo2(empty, cages, cageOf) !== 1) continue;

    // Reveal the tier's head-start digits. Uniqueness was proven on the EMPTY grid above, so this
    // cannot affect it — see givensForKillerDifficulty.
    const revealed = empty.slice();
    const wanted = Math.max(0, Math.min(81, Math.floor(opts?.givens ?? givensForKillerDifficulty(difficulty))));
    for (const cell of rng.shuffle(Array.from({ length: 81 }, (_, k) => k)).slice(0, wanted)) {
      revealed[cell] = solution[cell]!;
    }

    return {
      puzzle: revealed as unknown as Grid,
      solution,
      cages,
      cageOf,
      givensMask: revealed.map((v) => v !== 0),
      variant: 'killer',
      difficulty,
      cageCount: cages.length,
      attempts: attempt + 1,
    };
  }

  throw new Error(
    `Failed to generate a unique Killer puzzle for ${difficulty} in ${maxAttempts} attempts`,
  );
}
