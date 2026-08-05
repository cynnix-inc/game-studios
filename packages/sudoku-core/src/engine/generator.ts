import type { CellValue, Grid } from './grid';
import { assertGrid, emptyGrid } from './grid';
import { givensForDifficulty, type Difficulty } from './difficulty';
import { solve } from './solver';
import { countSolutionsUpTo2 } from './uniqueness';
import { countSolutionsUpTo2Fast } from './fastSolve';
import { solveWithTechniquesSubset } from './techniqueSolver/subset';

export type GeneratedPuzzle = {
  puzzle: Grid; // 0 = empty
  solution: Grid;
  givensMask: ReadonlyArray<boolean>; // length 81, true where puzzle has fixed given
};

function shuffle<T>(arr: T[], rnd: () => number) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

export function generate(difficulty: Difficulty, opts?: { seed?: number }): GeneratedPuzzle {
  const seed = opts?.seed ?? Date.now();
  // xorshift32 RNG
  let s = seed >>> 0;
  const rnd = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };

  // Step 1: get a full solved grid from an empty grid with randomized solve order
  const solved = solve(emptyGrid(), { random: true, seed });
  if (!solved.ok) {
    // extremely unlikely
    throw new Error('Failed to generate a solved grid');
  }

  const solution = solved.solution;
  assertGrid(solution);

  // Step 2: remove cells until we reach target givens count (no uniqueness enforcement yet)
  const targetGivens = givensForDifficulty(difficulty);
  const puzzleArr = solution.slice() as CellValue[];

  const indices = shuffle(Array.from({ length: 81 }, (_, i) => i), rnd);
  let removed = 0;
  const maxRemove = 81 - targetGivens;
  for (const i of indices) {
    if (removed >= maxRemove) break;
    const backup = puzzleArr[i]!;
    puzzleArr[i] = 0;

    // Ensure still solvable; we don't enforce uniqueness for v0.
    const check = solve(puzzleArr);
    if (!check.ok) {
      puzzleArr[i] = backup;
      continue;
    }
    removed++;
  }

  const puzzle = puzzleArr as unknown as Grid;
  const givensMask = puzzle.map((v) => v !== 0);
  return { puzzle, solution, givensMask };
}

/**
 * Uniqueness-gated generation: ensures
 * - givens are consistent with the generated solution
 * - the puzzle has exactly one solution (checked after every single removal,
 *   so the invariant holds at every step rather than being hoped for at the end)
 *
 * Intended for use as a non-blocking fallback when pack content is unavailable.
 *
 * NOT on the daily-puzzle path: `scripts/generate-daily-static.ts` only reaches
 * this as a `catch` fallback behind `generateContractGated`, which provably
 * cannot throw. `tests/dailyPipelinePinning.test.ts` asserts that the fallback
 * is never taken for the pinned dates, which is what makes it safe for this
 * function's per-seed output to change.
 *
 * Best-effort clue target: a random removal order cannot always be dug all the
 * way down to the tier's clue target while keeping the solution unique. Each
 * attempt uses a fresh order; the first attempt that reaches the target wins,
 * otherwise the attempt that got closest is returned. This function does not
 * throw for any reachable difficulty.
 */
export function generateUnique(
  difficulty: Difficulty,
  opts?: { seed?: number; maxAttempts?: number },
): GeneratedPuzzle {
  const baseSeed = opts?.seed ?? Date.now();
  const maxAttempts = Math.max(1, Math.min(200, Math.floor(opts?.maxAttempts ?? 50)));
  const targetGivens = givensForDifficulty(difficulty);

  let best: GeneratedPuzzle | null = null;
  let bestGivens = Number.POSITIVE_INFINITY;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const seed = (baseSeed + attempt) >>> 0;

    // xorshift32 RNG
    let s = seed >>> 0;
    const rnd = () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return ((s >>> 0) % 1_000_000) / 1_000_000;
    };

    // Step 1: get a full solved grid from an empty grid with randomized solve order
    const solved = solve(emptyGrid(), { random: true, seed });
    if (!solved.ok) continue;

    const solution = solved.solution;
    assertGrid(solution);

    // Step 2: dig cells out one at a time, keeping "exactly one solution" true
    // after every removal. A removal that would create a second solution is
    // undone and the cell stays a given.
    //
    // One pass is enough: removing a clue can only ever add solutions, so a cell
    // that cannot be removed now can never become removable after further
    // removals. Re-passing the same order would be pure wasted work.
    const puzzleArr = solution.slice() as CellValue[];
    let givens = 81;

    const indices = shuffle(Array.from({ length: 81 }, (_, i) => i), rnd);
    for (const i of indices) {
      if (givens <= targetGivens) break;
      const backup = puzzleArr[i]!;
      puzzleArr[i] = 0;

      // `countSolutionsUpTo2Fast` gives the identical 0/1/2 answer as
      // `countSolutionsUpTo2` but is fast enough to run after every removal.
      // (`tests/fastSolve.test.ts` pins that the two agree.)
      if (countSolutionsUpTo2Fast(puzzleArr) !== 1) {
        puzzleArr[i] = backup;
        continue;
      }
      givens--;
    }

    const puzzle = puzzleArr as unknown as Grid;
    const givensMask = puzzle.map((v) => v !== 0);
    const candidate: GeneratedPuzzle = { puzzle, solution, givensMask };

    if (givens <= targetGivens) return candidate;
    if (givens < bestGivens) {
      bestGivens = givens;
      best = candidate;
    }
  }

  if (best) return best;
  throw new Error(`Failed to generate unique puzzle for difficulty=${difficulty}`);
}

/**
 * Contract-gated generation (subset): ensures
 * - givens are consistent with the generated solution
 * - the puzzle is solvable by the deterministic technique subset solver
 * - the puzzle has exactly one solution
 *
 * This is intended only as a Free Play fallback when packs are exhausted.
 *
 * DO NOT MODIFY — daily puzzle stability depends on this exact behaviour.
 * Every published daily under policyVersion v1 is
 * `generateContractGated(difficulty, { seed: seedForDateKey(...), maxAttempts: 50 })`.
 * Any change to the RNG, the digit order, the removal order or the gating logic
 * silently rewrites every already-published daily on the next deploy and breaks
 * production leaderboards. `tests/dailyPipelinePinning.test.ts` pins this.
 * New behaviour belongs in a new function.
 *
 * Known limitation (tracked): because removals are gated on the singles-only
 * technique solver, output is always singles-solvable regardless of the
 * requested difficulty — the tier only affects clue count. See
 * `generateRatedFreePlay` for honestly rated generation.
 */
export function generateContractGated(
  difficulty: Difficulty,
  opts?: { seed?: number; maxAttempts?: number },
): GeneratedPuzzle {
  const baseSeed = opts?.seed ?? Date.now();
  const maxAttempts = Math.max(1, Math.min(50, Math.floor(opts?.maxAttempts ?? 10)));

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const seed = (baseSeed + attempt) >>> 0;
    // xorshift32 RNG (deterministic per attempt)
    let s = seed >>> 0;
    const rnd = () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return ((s >>> 0) % 1_000_000) / 1_000_000;
    };

    // Step 1: get a full solved grid from an empty grid with randomized solve order
    const solved = solve(emptyGrid(), { random: true, seed });
    if (!solved.ok) continue;
    const solution = solved.solution;
    assertGrid(solution);

    // Step 2: remove cells while keeping the puzzle solvable by the technique subset solver.
    const targetGivens = givensForDifficulty(difficulty);
    const puzzleArr = solution.slice() as CellValue[];

    const indices = shuffle(Array.from({ length: 81 }, (_, i) => i), rnd);
    let removed = 0;
    const maxRemove = 81 - targetGivens;
    for (const i of indices) {
      if (removed >= maxRemove) break;
      const backup = puzzleArr[i]!;
      puzzleArr[i] = 0;

      const logicCheck = solveWithTechniquesSubset(puzzleArr);
      if (!logicCheck.ok) {
        puzzleArr[i] = backup;
        continue;
      }
      removed++;
    }

    // Step 3: enforce uniqueness (exactly one solution).
    const uniqueness = countSolutionsUpTo2(puzzleArr);
    if (uniqueness !== 1) continue;

    const puzzle = puzzleArr as unknown as Grid;
    const givensMask = puzzle.map((v) => v !== 0);
    return { puzzle, solution, givensMask };
  }

  throw new Error(`Failed to generate contract-gated puzzle for difficulty=${difficulty}`);
}


