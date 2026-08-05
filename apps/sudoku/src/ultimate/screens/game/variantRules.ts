/**
 * Variant-aware rules for the play surface.
 *
 * The app used to assume every board was Classic: conflicts, candidates and win detection all
 * called the classic engine directly. Sudoku X adds two units (both main diagonals), so every one
 * of those answers changes. This module is the single place that decides "which rule set applies",
 * so the screens and the store never branch on a variant string themselves.
 *
 * TWO RULES THIS MODULE EXISTS TO KEEP.
 *
 * 1. Classic behaviour is unchanged. Every classic branch delegates to exactly the function the
 *    app called before this module existed (`computeGridConflicts`, `candidatesForCell`, and the
 *    same "every cell equals the solution" win test). A classic run must not be able to tell that
 *    variant support was added.
 *
 * 2. Only variants the ENGINE actually implements are playable. `normalizePlayVariant` collapses
 *    everything it does not recognise to `'classic'`, so a save written by a future build (or a
 *    corrupted one) restores as a normal game instead of claiming to be a variant whose rules
 *    nothing here can enforce.
 */

import {
  ON_ANTI_DIAGONAL,
  ON_MAIN_DIAGONAL,
  candidatesForCell,
  findXConflicts,
  generateXPuzzle,
  givensForXDifficulty,
  isXSolved,
  xCandidatesForCell,
  type Difficulty,
} from '@cynnix-studios/sudoku-core';

import { computeGridConflicts } from '../../../components/gridConflicts';
import type { LogicHintUnavailable } from './logicHint';

/**
 * The variants that are genuinely playable end to end today.
 *
 * This is deliberately NOT `UltimateVariant` (the catalogue of variants the product wants to build
 * one day). A value only belongs here once the engine can generate it, enforce its rules and
 * detect its win state.
 */
export type PlayVariant = 'classic' | 'sudoku-x';

/** Stats/analytics bucket for a Sudoku X run. Names the rule that is actually implemented. */
export const SUDOKU_X_SUB_VARIANT_ID = 'sudoku-x:double-diagonal';

/** Stats/analytics bucket for a classic run. Unchanged from before variants existed. */
export const CLASSIC_SUB_VARIANT_ID = 'classic:9x9';

/**
 * Coerces any stored/incoming variant id to one this build can actually play.
 *
 * Unknown ids (a save from an older or newer build, a variant that is still `comingSoon`) become
 * `'classic'`. That is the safe direction: a classic board rendered as classic is always a valid
 * game, whereas treating an unknown id as a variant would mean enforcing rules we do not have.
 */
export function normalizePlayVariant(variantId: string | null | undefined): PlayVariant {
  return variantId === 'sudoku-x' ? 'sudoku-x' : 'classic';
}

/** The sub-variant bucket that belongs with a play variant. */
export function subVariantIdForVariant(variant: PlayVariant): string {
  return variant === 'sudoku-x' ? SUDOKU_X_SUB_VARIANT_ID : CLASSIC_SUB_VARIANT_ID;
}

// ---------------------------------------------------------------------------
// Win detection
// ---------------------------------------------------------------------------

/**
 * True when the board is finished under the variant's own rules.
 *
 * Classic keeps the original test (every cell filled and equal to the stored solution).
 *
 * Sudoku X uses `isXSolved`, which re-checks all 29 units including both diagonals. The classic
 * test would also have worked here (the generator guarantees a unique solution, so a diagonal-valid
 * full board can only be that solution) but it would have been a coincidence, not a rule check:
 * anything that ever put a differently-sourced board in the store would have been able to win with
 * a diagonal-invalid grid. This checks the rule the player was asked to follow.
 */
export function isVariantSolved(args: {
  variant: PlayVariant;
  puzzle: ReadonlyArray<number>;
  solution: ReadonlyArray<number>;
}): boolean {
  if (args.variant === 'sudoku-x') return isXSolved(args.puzzle);
  return args.puzzle.every((v, i) => v !== 0 && v === args.solution[i]);
}

// ---------------------------------------------------------------------------
// Conflicts
// ---------------------------------------------------------------------------

/**
 * Cells to paint as clashing, under the variant's rules.
 *
 * For Sudoku X this is a strict superset of the classic answer: the same row/column/box clashes,
 * plus any repeat along a diagonal. A player who puts two 7s on the main diagonal sees the same
 * red as a player who puts two 7s in a row, which is the point — the diagonal is a real rule, so
 * breaking it has to look like breaking a rule.
 */
export function conflictCellsForVariant(variant: PlayVariant, puzzle: ReadonlyArray<number>): ReadonlySet<number> {
  if (variant === 'sudoku-x') return new Set<number>(findXConflicts(puzzle).cells);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return computeGridConflicts(puzzle as any);
}

// ---------------------------------------------------------------------------
// Candidates
// ---------------------------------------------------------------------------

/**
 * Digits that may legally go in a cell, under the variant's rules.
 *
 * This backs both the auto-candidates display and the Assist hint. Using the classic function for
 * a Sudoku X board would offer digits the diagonals forbid — a hint the player PAYS a score
 * penalty for that then walks them into a mistake.
 */
export function candidatesForVariantCell(
  variant: PlayVariant,
  puzzle: ReadonlyArray<number>,
  cell: number,
): number[] {
  if (variant === 'sudoku-x') return xCandidatesForCell(puzzle, cell);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return candidatesForCell(puzzle as any, cell);
}

// ---------------------------------------------------------------------------
// Logic hint availability
// ---------------------------------------------------------------------------

/**
 * Whether the "explain the next technique" hint can be offered.
 *
 * The technique solver in the engine reasons over rows, columns and boxes only. Pointed at a
 * Sudoku X board it would still produce confident-sounding steps, but they would be steps for a
 * DIFFERENT puzzle: it cannot see the diagonals, so it can neither use them nor avoid contradicting
 * them. Rather than teach reasoning that does not hold, Sudoku X declines the hint and says why.
 */
export function supportsLogicHint(variant: PlayVariant): boolean {
  return variant === 'classic';
}

/** The honest refusal shown when Logic is pressed on a board the technique engine cannot read. */
export function logicHintUnsupportedForVariant(): LogicHintUnavailable {
  return {
    kind: 'unavailable',
    reason: 'beyond_engine',
    title: 'Not available for Sudoku X',
    body:
      'The technique coach only reasons about rows, columns and boxes, so it cannot explain a step on a board where the diagonals matter too. Nothing was charged for this. Direct and Assist hints still work.',
  };
}

// ---------------------------------------------------------------------------
// Diagonals (geometry the player has to be able to perceive)
// ---------------------------------------------------------------------------

/** Which diagonals a cell sits on. `'both'` is the centre cell, which is on each of them. */
export type CellDiagonal = 'none' | 'main' | 'anti' | 'both';

export function diagonalForCell(variant: PlayVariant, index: number): CellDiagonal {
  if (variant !== 'sudoku-x') return 'none';
  if (index < 0 || index > 80) return 'none';
  const main = ON_MAIN_DIAGONAL[index] === true;
  const anti = ON_ANTI_DIAGONAL[index] === true;
  if (main && anti) return 'both';
  if (main) return 'main';
  if (anti) return 'anti';
  return 'none';
}

/**
 * Whether a cell should actually be painted with the diagonal tint.
 *
 * Suppressed on a conflicting cell. The error look signals through HUE (a red ground and, for the
 * player's own wrong entry, a red digit), so laying a neutral tint over it would dilute the one
 * state on the board that means "this is wrong" in order to show background structure. A player
 * loses nothing: the diagonal is still announced to screen readers, and the cells either side of
 * the conflict still carry the tint, so the line stays legible.
 */
export function shouldTintDiagonal(diagonal: CellDiagonal, hasConflict: boolean): boolean {
  return diagonal !== 'none' && !hasConflict;
}

/**
 * What a screen reader is told about a cell's diagonal membership.
 *
 * This is load-bearing rule information: a sighted player gets it from the tint on the board, and
 * without it a screen-reader player has no way to know why a digit was rejected. Empty string when
 * there is nothing to say, so callers can append unconditionally.
 */
export function diagonalAccessibilityPhrase(variant: PlayVariant, index: number): string {
  switch (diagonalForCell(variant, index)) {
    case 'both':
      return 'on both diagonals';
    case 'main':
      return 'on the top-left to bottom-right diagonal';
    case 'anti':
      return 'on the top-right to bottom-left diagonal';
    default:
      return '';
  }
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

export type VariantPuzzle = {
  puzzle: number[];
  solution: number[];
  givensMask: boolean[];
};

/**
 * Builds a fresh Sudoku X board.
 *
 * Kept separate from the classic path on purpose: classic free play draws from the pre-validated
 * free-play packs (with a generator fallback), and that pipeline is entirely 9x9-classic. Sudoku X
 * has no packs, so it always generates. Measured on this machine, every tier lands its clue target
 * on the first attempt in 3-25ms, which is why this is safe to call synchronously while the player
 * waits.
 */
export function generateSudokuXPuzzle(difficulty: Difficulty, seed?: number | string): VariantPuzzle {
  const generated = generateXPuzzle(difficulty, seed === undefined ? undefined : { seed });
  return {
    puzzle: [...generated.puzzle],
    solution: [...generated.solution],
    givensMask: [...generated.givensMask],
  };
}

// ---------------------------------------------------------------------------
// Difficulty presentation
// ---------------------------------------------------------------------------

/**
 * The clue count a tier targets, for variants that have their own ladder.
 *
 * Returns null for classic: classic free play serves puzzles from packs whose clue counts sit in a
 * RANGE, and the setup screen already shows those ranges. Sudoku X generates to an exact target
 * (34/30/27/24/22/20), which is a different and much lower ladder — the two diagonals are extra
 * constraint, so classic clue counts would make a far easier puzzle than the tier name suggests.
 */
export function exactCluesForVariantDifficulty(variant: PlayVariant, difficulty: Difficulty): number | null {
  if (variant === 'sudoku-x') return givensForXDifficulty(difficulty);
  return null;
}
