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
  WBOX_OF,
  candidatesForCell,
  evenOddCandidatesForCell,
  findEvenOddConflicts,
  findWindokuConflicts,
  findXConflicts,
  generateEvenOddPuzzle,
  generateWindokuPuzzle,
  generateXPuzzle,
  findKillerConflicts,
  givensForEvenOddDifficulty,
  givensForWindokuDifficulty,
  givensForXDifficulty,
  isEvenOddSolved,
  isKillerSolved,
  isWindokuSolved,
  isXSolved,
  killerCandidatesForCell,
  marksFromSolution,
  windokuCandidatesForCell,
  xCandidatesForCell,
  type Difficulty,
  type KillerCages,
} from '@cynnix-studios/sudoku-core';

import { computeGridConflicts } from '../../../components/gridConflicts';

/**
 * The variants that are genuinely playable end to end today.
 *
 * This is deliberately NOT `UltimateVariant` (the catalogue of variants the product wants to build
 * one day). A value only belongs here once the engine can generate it, enforce its rules and
 * detect its win state.
 */
export type PlayVariant = 'classic' | 'sudoku-x' | 'windoku' | 'even-odd' | 'killer';

/**
 * The per-puzzle data a variant needs beyond the grid itself.
 *
 * Sudoku X and Windoku need none — their extra units are fixed geometry. Even/Odd needs parity
 * marks (derivable from the solution) and Killer needs its cage layout (NOT derivable from
 * anything: the cages are the puzzle). Rather than grow a fourth and fifth positional argument on
 * every rules function, both travel in one optional bag. Absent or partial is always safe: each
 * branch falls back to the classic answer, which under-reports rather than inventing a rule break.
 */
export type VariantContext = {
  /** Even/Odd: true where the cell must hold an even digit. See `parityMarksFor`. */
  parityMarks?: ReadonlyArray<boolean> | null;
  /** Killer: the cage layout. */
  cages?: KillerCages | null;
  /** Killer: cage index per cell, precomputed alongside `cages`. */
  cageOf?: ReadonlyArray<number> | null;
};

/** Stats/analytics bucket for a Sudoku X run. Names the rule that is actually implemented. */
export const SUDOKU_X_SUB_VARIANT_ID = 'sudoku-x:double-diagonal';

/** Stats/analytics bucket for a Windoku run. Names the rule that is actually implemented. */
export const WINDOKU_SUB_VARIANT_ID = 'windoku:four-windows';

/** Stats/analytics bucket for an Even/Odd run. Names the rule that is actually implemented. */
export const EVEN_ODD_SUB_VARIANT_ID = 'even-odd:parity';

/** Stats/analytics bucket for a Killer run. Names the rule that is actually implemented. */
export const KILLER_SUB_VARIANT_ID = 'killer:cages';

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
  if (variantId === 'sudoku-x') return 'sudoku-x';
  if (variantId === 'windoku') return 'windoku';
  if (variantId === 'even-odd') return 'even-odd';
  if (variantId === 'killer') return 'killer';
  return 'classic';
}

/** The sub-variant bucket that belongs with a play variant. */
export function subVariantIdForVariant(variant: PlayVariant): string {
  if (variant === 'sudoku-x') return SUDOKU_X_SUB_VARIANT_ID;
  if (variant === 'windoku') return WINDOKU_SUB_VARIANT_ID;
  if (variant === 'even-odd') return EVEN_ODD_SUB_VARIANT_ID;
  if (variant === 'killer') return KILLER_SUB_VARIANT_ID;
  return CLASSIC_SUB_VARIANT_ID;
}

/**
 * The Even/Odd parity marks for a board, or null for every other variant.
 *
 * DERIVED, never stored. A cell is marked exactly when its SOLVED digit is even
 * (`marksFromSolution`), so the marks are a pure function of the solution — which the store
 * already holds and the save format already persists. Deriving them here rather than threading a
 * second array through state, saves and the sync payload means there is no migration, no save
 * format change, and no way for the marks and the solution to ever disagree. Saves written before
 * this variant existed reload correctly for the same reason.
 *
 * Returns null (not an all-false array) off Even/Odd, so a caller that forgets to branch gets a
 * type error rather than a board silently marked "all odd".
 */
export function parityMarksFor(
  variant: PlayVariant,
  solution: ReadonlyArray<number>,
): ReadonlyArray<boolean> | null {
  if (variant !== 'even-odd') return null;
  if (solution.length !== 81 || solution.some((v) => v === 0)) return null;
  return marksFromSolution(solution);
}

// ---------------------------------------------------------------------------
// Player-facing rule copy
// ---------------------------------------------------------------------------

/**
 * The one sentence of classic rules every surface shares. Kept here — next to
 * the code that enforces them — so the setup screen, the in-game menu and the
 * first-play rule card can never drift apart or from the rules themselves.
 */
export const CLASSIC_RULE_LINE = 'Fill every row, column, and 3×3 box with 1–9 — no repeats.';

/**
 * The variant's ADDITIONAL rule, phrased to follow CLASSIC_RULE_LINE, or null
 * for classic. "Marked diagonals" / "shaded boxes" is the same vocabulary the
 * board marking, the Logic hints and the screen-reader phrases use, so the
 * player reads one name for one thing everywhere.
 */
export function extraRuleLine(variant: PlayVariant): string | null {
  if (variant === 'sudoku-x') return 'Both marked diagonals must also each contain 1–9.';
  if (variant === 'windoku') return 'The four shaded 3×3 boxes must also each contain 1–9.';
  // Both halves stated: the rule is the biconditional, and a player told only half of it would
  // think the unmarked cells were free.
  if (variant === 'even-odd') {
    return 'Circled cells hold an even digit (2, 4, 6, 8); every other cell holds an odd one (1, 3, 5, 7, 9).';
  }
  // Both halves again: the sum is the famous part, but "no repeats inside a cage" is the rule that
  // actually does the work, and a player told only about sums will get stuck wondering why 4+4 is
  // rejected for an 8.
  if (variant === 'killer') {
    return 'Each dotted cage adds up to the small number in its corner, and no digit repeats inside a cage.';
  }
  return null;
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
  ctx?: VariantContext;
}): boolean {
  // Killer: the cages are the rule, so without them there is nothing to check but the solution
  // match — and a Killer board reached without its cages is a bug, not a game.
  if (args.variant === 'killer' && args.ctx?.cages) {
    return isKillerSolved(args.puzzle, args.ctx.cages);
  }
  if (args.variant === 'sudoku-x') return isXSolved(args.puzzle);
  // Same reasoning as Sudoku X: check the rule the player was asked to follow (all 31 units,
  // the four windows included), not the coincidence that a full valid board equals the solution.
  if (args.variant === 'windoku') return isWindokuSolved(args.puzzle);
  // Even/Odd: same reasoning again, and here the rule check is doing real work. A full board that
  // matches every row, column and box can still put an odd digit in a circled cell, and the marks
  // needed to catch that come free from the solution.
  if (args.variant === 'even-odd') {
    const marks = parityMarksFor('even-odd', args.solution);
    if (marks) return isEvenOddSolved(args.puzzle, marks);
  }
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
export function conflictCellsForVariant(
  variant: PlayVariant,
  puzzle: ReadonlyArray<number>,
  ctx?: VariantContext,
): ReadonlySet<number> {
  const marks = ctx?.parityMarks;
  // Killer: three kinds of break — a peer clash, a repeat inside a cage, and a cage whose total can
  // no longer come out right. All merged into one red, because the board paints one "this is
  // wrong" look; which rule broke is what the cage outline and its corner sum already show.
  if (variant === 'killer' && ctx?.cages) {
    const found = findKillerConflicts(puzzle, ctx.cages);
    return new Set<number>([...found.cells, ...found.cageSumCells]);
  }
  if (variant === 'sudoku-x') return new Set<number>(findXConflicts(puzzle).cells);
  // Windoku: a repeat inside a shaded window is a rule break exactly like a row repeat — two 7s
  // in one window must go as red as two 7s in one row, even when they share no row/column/box.
  if (variant === 'windoku') return new Set<number>(findWindokuConflicts(puzzle).cells);
  // Even/Odd: a wrong-parity digit is a rule break with NO partner cell — the only thing to mark
  // is the offending cell itself. Both kinds are merged into one set because the board paints one
  // "this is wrong" look; which rule was broken is what the circle on the cell already tells you.
  // Without marks (a caller that could not supply them) only the classic clashes are reported —
  // under-reporting is the safe direction, since marking a correct cell red would be a lie.
  if (variant === 'even-odd' && marks) {
    const found = findEvenOddConflicts(puzzle, marks);
    return new Set<number>([...found.cells, ...found.parityCells]);
  }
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
  ctx?: VariantContext,
): number[] {
  const marks = ctx?.parityMarks;
  // Killer candidates do the cage arithmetic too: in a 17-in-two cage the only options are 8 and 9,
  // and offering anything else would be a hint the player pays for that walks them into a mistake.
  if (variant === 'killer' && ctx?.cages && ctx?.cageOf) {
    return killerCandidatesForCell(puzzle, ctx.cages, ctx.cageOf, cell);
  }
  if (variant === 'sudoku-x') return xCandidatesForCell(puzzle, cell);
  if (variant === 'windoku') return windokuCandidatesForCell(puzzle, cell);
  // Offering a digit the parity forbids would be the same defect the diagonals had: a hint the
  // player PAYS for that then walks them into a mistake.
  if (variant === 'even-odd' && marks) return evenOddCandidatesForCell(puzzle, marks, cell);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return candidatesForCell(puzzle as any, cell);
}

// ---------------------------------------------------------------------------
// Logic hint availability
// ---------------------------------------------------------------------------
//
// There is no longer anything to decide here. This module used to carry `supportsLogicHint` and a
// `logicHintUnsupportedForVariant` refusal, because the engine's technique solver reasoned over
// rows, columns and boxes only and would have taught Sudoku X players steps for a different puzzle.
// The engine now has `rateX`, which rates over all 29 houses, so `logicHint.ts` takes the variant
// as an argument and every board goes down the same path. Both helpers were deleted rather than
// left returning "yes": a permanently-true capability check is a claim nothing verifies.
//
// What DID survive the change is honesty about coverage, and it moved to where the copy lives —
// `logicHint.ts`'s `beyond_engine` text differs per variant, because fish and unique rectangles do
// not read the diagonals and the trainer therefore stalls sooner on Sudoku X.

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
// Windoku windows (geometry the player has to be able to perceive)
// ---------------------------------------------------------------------------

/**
 * Which of the four shaded 3x3 windows a cell belongs to: 0..3, or -1 for none.
 *
 * Windows are disjoint (they never overlap each other), so unlike the diagonals there is no
 * "both" case. The indices come straight from the engine's `WBOX_OF` table — the same table the
 * rules enforce — so the board can never shade a window the rules are not checking.
 */
export function windowBoxForCell(variant: PlayVariant, index: number): number {
  if (variant !== 'windoku') return -1;
  if (index < 0 || index > 80) return -1;
  const w = WBOX_OF[index];
  return typeof w === 'number' ? w : -1;
}

/**
 * Whether a cell should actually be painted with the window shade.
 *
 * `cellShowsState` is true when the cell's background already carries a GAME-STATE look — error,
 * conflict peer, selection, same-digit or row/column/box highlight. Any of those replaces the
 * shade outright rather than blending with it: the first shipped version tinted THROUGH the
 * highlights and every combination produced a new meaningless in-between grey (owner-raised,
 * fixed 2026-08-07). A player loses nothing — the window is still announced to screen readers,
 * its perimeter outline stays visible (see `windowEdgeFlags`), and the window's other cells keep
 * their shade, so the region stays legible while a highlight sweeps across it.
 */
export function shouldTintWindow(windowBox: number, cellShowsState: boolean): boolean {
  return windowBox >= 0 && !cellShowsState;
}

export type WindowEdgeFlags = {
  top: boolean;
  right: boolean;
  bottom: boolean;
  left: boolean;
};

/**
 * Which sides of this cell lie on its window's perimeter — the outline that keeps a window's
 * shape readable even while interactive highlights replace the shading of the cells they cross.
 * A side is a perimeter side when the orthogonal neighbour is not in the same window; the four
 * windows are disjoint and never touch the board edge, so that reduces to "the neighbour is in
 * no window". Null when the cell is in no window (including every non-Windoku board).
 */
export function windowEdgeFlags(variant: PlayVariant, index: number): WindowEdgeFlags | null {
  const own = windowBoxForCell(variant, index);
  if (own < 0) return null;
  const row = Math.floor(index / 9);
  const col = index % 9;
  const inSame = (r: number, c: number): boolean =>
    r >= 0 && r <= 8 && c >= 0 && c <= 8 && windowBoxForCell(variant, r * 9 + c) === own;
  return {
    top: !inSame(row - 1, col),
    right: !inSame(row, col + 1),
    bottom: !inSame(row + 1, col),
    left: !inSame(row, col - 1),
  };
}

/**
 * What a screen reader is told about a cell's window membership.
 *
 * Mirrors `diagonalAccessibilityPhrase`: load-bearing rule information a sighted player gets from
 * the shading, and the only way a screen-reader player can learn why a digit was rejected. Empty
 * string when there is nothing to say, so callers can append unconditionally. The phrase uses the
 * same "shaded box" vocabulary the Logic hint uses, so a player hears one name for one thing.
 */
export function windowAccessibilityPhrase(variant: PlayVariant, index: number): string {
  return windowBoxForCell(variant, index) >= 0 ? 'in a shaded box' : '';
}

// ---------------------------------------------------------------------------
// Even/Odd parity marks (geometry the player has to be able to perceive)
// ---------------------------------------------------------------------------

/**
 * Whether this cell is circled, i.e. must hold an even digit.
 *
 * Note what this does NOT do: suppress itself on a conflicting or selected cell, the way the
 * diagonal line and the window shading both do. Those markings identify a REGION, so a player who
 * loses one cell's marking can still read the region from its neighbours. Parity is per-cell and
 * unshareable — hide the circle on the cell the player is working in and they have lost the one
 * fact they need to choose a digit. So it is drawn as a foreground shape rather than a background
 * tint (backgrounds carry game state; see SudokuGrid) and it is drawn always.
 */
export function isEvenCell(
  variant: PlayVariant,
  marks: ReadonlyArray<boolean> | null | undefined,
  index: number,
): boolean {
  if (variant !== 'even-odd' || !marks) return false;
  if (index < 0 || index > 80) return false;
  return marks[index] === true;
}

/**
 * What a screen reader is told about a cell's parity.
 *
 * Load-bearing rule information, exactly as the diagonal and window phrases are: a sighted player
 * reads it off the circle, and without it a screen-reader player has no way to know why a digit was
 * rejected. Unlike those two, BOTH states are announced — "odd" is a real constraint here, not the
 * mere absence of one, so silence would be wrong.
 */
export function parityAccessibilityPhrase(
  variant: PlayVariant,
  marks: ReadonlyArray<boolean> | null | undefined,
  index: number,
): string {
  if (variant !== 'even-odd' || !marks) return '';
  if (index < 0 || index > 80) return '';
  return marks[index] ? 'even digits only' : 'odd digits only';
}

// ---------------------------------------------------------------------------
// Killer cages (geometry the player has to be able to perceive)
// ---------------------------------------------------------------------------

export type CageEdgeFlags = {
  top: boolean;
  right: boolean;
  bottom: boolean;
  left: boolean;
};

/**
 * Which sides of this cell lie on its cage's boundary.
 *
 * A side is a boundary when the orthogonal neighbour is in a DIFFERENT cage (or off the board).
 * Drawing per-cell rather than tracing each cage's outline is what keeps this simple and correct
 * for the awkward shapes — L-bends, S-bends and cages that wrap a corner all fall out of the same
 * four comparisons, with no path-following and no special cases.
 *
 * Null when the cell has no cage, which is every cell of every non-Killer board.
 */
export function cageEdgeFlags(
  variant: PlayVariant,
  cageOf: ReadonlyArray<number> | null | undefined,
  index: number,
): CageEdgeFlags | null {
  if (variant !== 'killer' || !cageOf) return null;
  if (index < 0 || index > 80) return null;
  const own = cageOf[index];
  if (own == null || own < 0) return null;

  const row = Math.floor(index / 9);
  const col = index % 9;
  const differs = (r: number, c: number): boolean => {
    if (r < 0 || r > 8 || c < 0 || c > 8) return true;
    return cageOf[r * 9 + c] !== own;
  };

  return {
    top: differs(row - 1, col),
    right: differs(row, col + 1),
    bottom: differs(row + 1, col),
    left: differs(row, col - 1),
  };
}

/**
 * The cage total to print in this cell, or null.
 *
 * Shown once per cage, in its top-left-most cell — the lowest cell index, since indices run
 * left-to-right then top-to-bottom. That is the universal convention for Killer, and it matters
 * that it is deterministic rather than "wherever the cage was seeded": the same puzzle must always
 * print its sums in the same places.
 */
export function cageSumLabelForCell(
  variant: PlayVariant,
  cages: KillerCages | null | undefined,
  cageOf: ReadonlyArray<number> | null | undefined,
  index: number,
): number | null {
  if (variant !== 'killer' || !cages || !cageOf) return null;
  const ci = cageOf[index];
  if (ci == null || ci < 0) return null;
  const cage = cages[ci];
  if (!cage || cage.cells.length === 0) return null;
  let anchor = cage.cells[0]!;
  for (const cell of cage.cells) if (cell < anchor) anchor = cell;
  return anchor === index ? cage.sum : null;
}

/**
 * What a screen reader is told about a cell's cage.
 *
 * Load-bearing, exactly as the diagonal, window and parity phrases are — and more so here, because
 * a cage is invisible without it. The phrase names the total and the size, which together are what
 * a sighted player reads off the outline and its corner number.
 */
export function cageAccessibilityPhrase(
  variant: PlayVariant,
  cages: KillerCages | null | undefined,
  cageOf: ReadonlyArray<number> | null | undefined,
  index: number,
): string {
  if (variant !== 'killer' || !cages || !cageOf) return '';
  const ci = cageOf[index];
  if (ci == null || ci < 0) return '';
  const cage = cages[ci];
  if (!cage) return '';
  const size = cage.cells.length;
  return size === 1
    ? `in a cage of 1 totalling ${cage.sum}`
    : `in a cage of ${size} totalling ${cage.sum}`;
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

/**
 * Builds a fresh Windoku board. Same shape and same reasoning as `generateSudokuXPuzzle`:
 * Windoku has no pre-validated packs, so it always generates, and generation is fast enough to
 * call synchronously (measured on this machine Aug 2026: 2-6ms median per tier, 32ms median at
 * ultimate, 343ms worst case — all far under the 2s budget).
 */
export function generateWindokuPuzzleForPlay(difficulty: Difficulty, seed?: number | string): VariantPuzzle {
  const generated = generateWindokuPuzzle(difficulty, seed === undefined ? undefined : { seed });
  return {
    puzzle: [...generated.puzzle],
    solution: [...generated.solution],
    givensMask: [...generated.givensMask],
  };
}

/**
 * Builds a fresh Even/Odd board. Same shape and reasoning as the two above — no packs, so it always
 * generates, and generation is fast enough to call synchronously (measured Aug 2026: 1ms median at
 * novice rising to 10ms at ultimate, 86ms worst observed, all far under the 2s budget).
 *
 * The marks are not returned: they are `marksFromSolution(solution)` and every consumer derives
 * them with `parityMarksFor`, so there is exactly one place that decides what a mark is.
 */
export function generateEvenOddPuzzleForPlay(difficulty: Difficulty, seed?: number | string): VariantPuzzle {
  const generated = generateEvenOddPuzzle(difficulty, seed === undefined ? undefined : { seed });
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
 * Windoku's ladder (32/28/25/22/20/17) is lower still: four whole extra boxes are a much stronger
 * constraint than two diagonals (measured on this machine: the windows buy roughly eight to nine
 * clues of digging room where the diagonals buy five to six).
 */
export function exactCluesForVariantDifficulty(variant: PlayVariant, difficulty: Difficulty): number | null {
  if (variant === 'sudoku-x') return givensForXDifficulty(difficulty);
  if (variant === 'windoku') return givensForWindokuDifficulty(difficulty);
  // Even/Odd's ladder (26/22/19/16/14/12) is the lowest of all, and for a different reason than the
  // others: X and Windoku add extra units, which constrain some cells, while parity constrains
  // every cell before a single clue is read.
  if (variant === 'even-odd') return givensForEvenOddDifficulty(difficulty);
  // Killer deliberately returns null: its boards have NO given digits at all, so a clue count is
  // not a smaller number here, it is a meaningless one. The setup screen shows cage shape instead.
  return null;
}
