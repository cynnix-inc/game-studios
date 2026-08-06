import {
  BOX_CELLS,
  BOX_OF,
  COL_CELLS,
  COL_OF,
  PEERS,
  ROW_CELLS,
  ROW_OF,
  UNITS,
} from '../bitboard';
import {
  ANTI_DIAGONAL_CELLS,
  MAIN_DIAGONAL_CELLS,
  ON_ANTI_DIAGONAL,
  ON_MAIN_DIAGONAL,
  X_PEERS,
} from '../variants/xConstraints';
import {
  IN_WINDOKU_BOX,
  WBOX_OF,
  WINDOKU_BOX_CELLS,
  WINDOKU_PEERS,
} from '../variants/windokuConstraints';
import { countSolutionsUpTo2Fast } from '../fastSolve';
import { countXSolutionsUpTo2 } from '../variants/xSolve';
import { countWindokuSolutionsUpTo2 } from '../variants/windokuSolve';

/**
 * Board geometry for the technique-rating solver.
 *
 * `rate.ts` was written against the classic 27-unit / 20-peer model as module
 * constants. Sudoku X adds two units (the diagonals) and widens the peer sets,
 * so the tables are bundled here into a value the solver is handed instead.
 * Two instances exist — classic and Sudoku X — and BOTH are frozen module
 * constants, so this is a parameterisation, not configurability: there is no
 * way to rate against a geometry that has not been reasoned about.
 *
 * BYTE-STABILITY. The classic instance reuses the exact tables `rate.ts` used
 * to reach directly (`UNITS`, `PEERS`, the row/col/box cell lists) and its
 * `sees` is the same three-comparison check, so `rate()` scans the same cells
 * in the same order and produces the identical log it always has. The existing
 * rating suite (fixtures, free-play seed pins, daily pinning) is the proof.
 *
 * WHAT THE DIAGONALS CHANGE, technique by technique — this table is the
 * contract for what "technique-rated" means for Sudoku X (`rateX`):
 *
 *   diagonal-AWARE (reason over 29 units / X peers):
 *     FULL_HOUSE, NAKED_SINGLE, HIDDEN_SINGLE — a digit can be forced by a
 *       diagonal alone;
 *     NAKED/HIDDEN PAIR, TRIPLE, QUAD — subsets can live on a diagonal;
 *     POINTING_PAIR_TRIPLE — box->line, plus box->diagonal (a digit confined
 *       to one diagonal inside a box goes from the rest of that diagonal);
 *     CLAIMING_BOX_LINE — line->box, plus diagonal->box (a digit confined to
 *       one box within a diagonal goes from the rest of that box). Row/col ×
 *       diagonal interactions do not exist: those units share at most one cell;
 *     SIMPLE_COLORING — conjugate pairs can form on a diagonal, and "sees"
 *       includes shared diagonals for both trap and wrap;
 *     XY_WING, XYZ_WING, W_WING — pincers/pivots reach along diagonals, and
 *       W-wing bridges can be diagonal conjugate pairs;
 *     FORCING_CHAIN — split sources include diagonal conjugate pairs, and both
 *       arms propagate singles through all 29 units;
 *     AIC — strong links from diagonal conjugate pairs, weak links through X
 *       peers, eliminations against X "sees".
 *
 *   NOT diagonal-aware, deliberately:
 *     X_WING, SWORDFISH — fish are row/column cover constructs; a diagonal
 *       intersects each row and column exactly once and cannot serve as a base
 *       or cover line in the basic fish argument, so fish stay row/col-only.
 *       (Classic row/col fish remain sound on an X board: extra constraints
 *       never invalidate an elimination.)
 *
 *   RESTRICTED:
 *     UNIQUE_RECTANGLE — the deadly-pattern argument swaps the two digits
 *       around the rectangle and claims the result is a second solution. On a
 *       diagonal corner the swap changes that diagonal's contents, so the
 *       second arrangement is NOT automatically legal and the whole inference
 *       collapses. `urBarredCorner` therefore bars the 17 diagonal cells from
 *       being corners in X rating; classic rating bars nothing.
 *
 * WHAT THE WINDOWS CHANGE for Windoku (`rateW`, 31 units: rows, cols, boxes
 * and the four extra 3x3 windows) — this table is the contract for what
 * "technique-rated" means for the variant:
 *
 *   window-AWARE (reason over 31 units / Windoku peers):
 *     FULL_HOUSE, NAKED_SINGLE, HIDDEN_SINGLE — a digit can be forced by a
 *       window alone;
 *     NAKED/HIDDEN PAIR, TRIPLE, QUAD — subsets can live in a window;
 *     POINTING_PAIR_TRIPLE — box->line, plus box->window (a digit confined to
 *       one window inside a classic box goes from the rest of that window; a
 *       box and a window overlap in up to a 2x2 block of four cells);
 *     CLAIMING_BOX_LINE — line->box, plus window->box (a digit confined to
 *       one classic box within a window goes from the rest of that box);
 *     SIMPLE_COLORING — conjugate pairs can form in a window, and "sees"
 *       includes shared windows for both trap and wrap;
 *     XY_WING, XYZ_WING, W_WING — pincers/pivots reach through windows, and
 *       W-wing bridges can be window conjugate pairs;
 *     FORCING_CHAIN — split sources include window conjugate pairs, and both
 *       arms propagate singles through all 31 units;
 *     AIC — strong links from window conjugate pairs, weak links through
 *       Windoku peers, eliminations against Windoku "sees".
 *
 *   NOT window-aware, deliberately:
 *     X_WING, SWORDFISH — fish stay row/column cover constructs, exactly as
 *       in X rating. (Classic row/col fish remain sound on a Windoku board:
 *       extra constraints never invalidate an elimination.)
 *     ROW/COL <-> WINDOW INTERSECTIONS — a row or column meets a window in 0
 *       or 3 cells, so "digit confined to a window inside a row" (and the
 *       reverse) is a real technique family this pipeline does NOT implement:
 *       the parameterization only wires the extra units as lines that classic
 *       BOXES point into and that claim into classic boxes. Omitting a
 *       technique never makes a rating unsound — a puzzle needing one of
 *       these simply rates by whatever harder step the pipeline finds, or
 *       stalls honestly. Box<->box interactions between a classic box and a
 *       window with more than 3 shared cells are likewise conservatively
 *       limited to 2..3 confined candidates (the pair/triple grammar).
 *
 *   RESTRICTED:
 *     UNIQUE_RECTANGLE — a corner inside a window means the digit swap
 *       changes that window's contents, so the second arrangement is not
 *       automatically legal and the inference collapses, exactly as with the
 *       X diagonals. `urBarredCorner` bars all 36 window cells from being
 *       corners in Windoku rating. (Conservative: a rectangle whose window
 *       corners pair up inside one window would still be sound, but the
 *       simple per-cell bar mirrors the X rule and is provably safe.)
 */
export type RateVariant = 'classic' | 'sudoku-x' | 'windoku';

/**
 * Unit kinds as they appear in step-note tokens (`dmain:0 d:7`, `wbox:2 d:5`).
 * The classic kinds match `bitboard.ts`; the diagonal and window kinds are new
 * tokens that the app's note parser (which ignores tokens it does not
 * recognise) can adopt later. `wbox` indices run 0..3.
 */
export type RateUnitKind = 'row' | 'col' | 'box' | 'dmain' | 'danti' | 'wbox';

export type RateUnit = {
  kind: RateUnitKind;
  index: number;
  cells: readonly number[];
};

/**
 * A line-like EXTRA unit plus an O(1) membership table for confinement checks.
 * For Sudoku X these are the two diagonals; for Windoku, the four windows.
 * The solver treats them uniformly: units classic boxes can point into, and
 * units that can claim into classic boxes. (The name predates Windoku and is
 * kept for additive stability.)
 */
export type DiagonalRateUnit = RateUnit & {
  member: readonly boolean[];
};

export type RateGeometry = {
  variant: RateVariant;
  /** Scan-ordered units: rows 0..8, cols 0..8, boxes 0..8 (+ dmain, danti). */
  units: readonly RateUnit[];
  /** Peer lists per cell (20 classic; 20/26/32 for Sudoku X). */
  peers: readonly (readonly number[])[];
  /** True when two distinct cells share any unit of this geometry. */
  sees(a: number, b: number): boolean;
  /**
   * Per cell, the cell lists of every unit containing it, in row/col/box
   * (+ diagonal) order. Used by forcing-chain propagation.
   */
  cellUnits: readonly (readonly (readonly number[])[])[];
  /**
   * The extra line-like units for box<->extra-unit reductions: the diagonals
   * for Sudoku X, the four windows for Windoku; empty for classic.
   */
  diagonals: readonly DiagonalRateUnit[];
  /**
   * Cells that may not serve as UNIQUE_RECTANGLE corners (see the table
   * above), or null when every cell may.
   */
  urBarredCorner: readonly boolean[] | null;
  /** Uniqueness oracle under this geometry's rules (counts up to 2). */
  countSolutionsUpTo2(grid: ReadonlyArray<number>): number;
};

const CLASSIC_CELL_UNITS: readonly (readonly (readonly number[])[])[] = Array.from(
  { length: 81 },
  (_, c) => [ROW_CELLS[ROW_OF[c]!]!, COL_CELLS[COL_OF[c]!]!, BOX_CELLS[BOX_OF[c]!]!],
);

/** Same row, column or box — the classic "sees". */
function classicSees(a: number, b: number): boolean {
  return a !== b && (ROW_OF[a] === ROW_OF[b] || COL_OF[a] === COL_OF[b] || BOX_OF[a] === BOX_OF[b]);
}

export const CLASSIC_GEOMETRY: RateGeometry = {
  variant: 'classic',
  units: UNITS,
  peers: PEERS,
  sees: classicSees,
  cellUnits: CLASSIC_CELL_UNITS,
  diagonals: [],
  urBarredCorner: null,
  countSolutionsUpTo2: countSolutionsUpTo2Fast,
};

const MAIN_DIAGONAL_UNIT: DiagonalRateUnit = {
  kind: 'dmain',
  index: 0,
  cells: MAIN_DIAGONAL_CELLS,
  member: ON_MAIN_DIAGONAL,
};

const ANTI_DIAGONAL_UNIT: DiagonalRateUnit = {
  kind: 'danti',
  index: 0,
  cells: ANTI_DIAGONAL_CELLS,
  member: ON_ANTI_DIAGONAL,
};

/** The 29 Sudoku X units in scan order: rows, cols, boxes, then the diagonals. */
const X_RATE_UNITS: readonly RateUnit[] = [...UNITS, MAIN_DIAGONAL_UNIT, ANTI_DIAGONAL_UNIT];

/** Classic "sees" plus shared diagonals. */
function xSees(a: number, b: number): boolean {
  return (
    a !== b &&
    (ROW_OF[a] === ROW_OF[b] ||
      COL_OF[a] === COL_OF[b] ||
      BOX_OF[a] === BOX_OF[b] ||
      (ON_MAIN_DIAGONAL[a]! && ON_MAIN_DIAGONAL[b]!) ||
      (ON_ANTI_DIAGONAL[a]! && ON_ANTI_DIAGONAL[b]!))
  );
}

const X_CELL_UNITS: readonly (readonly (readonly number[])[])[] = Array.from(
  { length: 81 },
  (_, c) => {
    const out: (readonly number[])[] = [
      ROW_CELLS[ROW_OF[c]!]!,
      COL_CELLS[COL_OF[c]!]!,
      BOX_CELLS[BOX_OF[c]!]!,
    ];
    if (ON_MAIN_DIAGONAL[c]!) out.push(MAIN_DIAGONAL_CELLS);
    if (ON_ANTI_DIAGONAL[c]!) out.push(ANTI_DIAGONAL_CELLS);
    return out;
  },
);

const X_UR_BARRED: readonly boolean[] = Array.from(
  { length: 81 },
  (_, c) => ON_MAIN_DIAGONAL[c]! || ON_ANTI_DIAGONAL[c]!,
);

export const SUDOKU_X_GEOMETRY: RateGeometry = {
  variant: 'sudoku-x',
  units: X_RATE_UNITS,
  peers: X_PEERS,
  sees: xSees,
  cellUnits: X_CELL_UNITS,
  diagonals: [MAIN_DIAGONAL_UNIT, ANTI_DIAGONAL_UNIT],
  urBarredCorner: X_UR_BARRED,
  countSolutionsUpTo2: countXSolutionsUpTo2,
};

// ---------------------------------------------------------------------------
// Windoku (hyper Sudoku): four extra 3x3 windows, 31 units.
// ---------------------------------------------------------------------------

const WINDOKU_WBOX_UNITS: readonly DiagonalRateUnit[] = WINDOKU_BOX_CELLS.map((cells, index) => ({
  kind: 'wbox' as const,
  index,
  cells,
  member: Array.from({ length: 81 }, (_, c) => WBOX_OF[c]! === index),
}));

/** The 31 Windoku units in scan order: rows, cols, boxes, then the windows. */
const WINDOKU_RATE_UNITS: readonly RateUnit[] = [...UNITS, ...WINDOKU_WBOX_UNITS];

/** Classic "sees" plus shared windows (the four windows are disjoint). */
function windokuSees(a: number, b: number): boolean {
  return (
    a !== b &&
    (ROW_OF[a] === ROW_OF[b] ||
      COL_OF[a] === COL_OF[b] ||
      BOX_OF[a] === BOX_OF[b] ||
      (WBOX_OF[a]! >= 0 && WBOX_OF[a]! === WBOX_OF[b]!))
  );
}

const WINDOKU_CELL_UNITS: readonly (readonly (readonly number[])[])[] = Array.from(
  { length: 81 },
  (_, c) => {
    const out: (readonly number[])[] = [
      ROW_CELLS[ROW_OF[c]!]!,
      COL_CELLS[COL_OF[c]!]!,
      BOX_CELLS[BOX_OF[c]!]!,
    ];
    const w = WBOX_OF[c]!;
    if (w >= 0) out.push(WINDOKU_BOX_CELLS[w]!);
    return out;
  },
);

export const WINDOKU_GEOMETRY: RateGeometry = {
  variant: 'windoku',
  units: WINDOKU_RATE_UNITS,
  peers: WINDOKU_PEERS,
  sees: windokuSees,
  cellUnits: WINDOKU_CELL_UNITS,
  diagonals: WINDOKU_WBOX_UNITS,
  urBarredCorner: IN_WINDOKU_BOX,
  countSolutionsUpTo2: countWindokuSolutionsUpTo2,
};

export function geometryOf(variant: RateVariant): RateGeometry {
  if (variant === 'sudoku-x') return SUDOKU_X_GEOMETRY;
  if (variant === 'windoku') return WINDOKU_GEOMETRY;
  return CLASSIC_GEOMETRY;
}
