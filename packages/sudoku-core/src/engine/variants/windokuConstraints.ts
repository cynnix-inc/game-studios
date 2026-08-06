/**
 * Windoku (hyper Sudoku) geometry and conflict detection.
 *
 * Windoku is standard Sudoku plus four extra 3x3 boxes ("windows", "wboxes")
 * that must each contain 1..9 exactly once. Zero-indexed, the windows sit at:
 *
 *   wbox 0: rows 1..3, cols 1..3   (top-left)
 *   wbox 1: rows 1..3, cols 5..7   (top-right)
 *   wbox 2: rows 5..7, cols 1..3   (bottom-left)
 *   wbox 3: rows 5..7, cols 5..7   (bottom-right)
 *
 * The four windows are pairwise disjoint (rows 1..3 vs 5..7, cols 1..3 vs
 * 5..7), so every cell belongs to at most ONE window — unlike Sudoku X, where
 * the centre cell sits on both diagonals. 36 of the 81 cells are in a window;
 * the other 45 (row 0, row 4, row 8, col 0, col 4, col 8) are not. A window
 * cell has 23 or 24 peers instead of the classic 20: 23 for the four cells
 * that share a 2x2 overlap with the window's "corner" classic box, 24 for the
 * other five.
 *
 * Everything here is pure geometry + read-only queries. Nothing in this file
 * mutates a grid.
 */

import type { CellValue, Grid } from '../grid';
import { BOX_CELLS, BOX_OF, COL_CELLS, COL_OF, ROW_CELLS, ROW_OF } from '../bitboard';

/** Top-left corner (row, col) of each window, in index order 0..3. */
const WBOX_ORIGIN: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [1, 5],
  [5, 1],
  [5, 5],
];

/** Cells of each of the four windows, row-major within each window. */
export const WINDOKU_BOX_CELLS: readonly (readonly number[])[] = WBOX_ORIGIN.map(([r0, c0]) => {
  const out: number[] = [];
  for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) out.push((r0 + dr) * 9 + (c0 + dc));
  return out;
});

/**
 * Window index (0..3) of each cell, or -1 for the 45 cells outside every
 * window. Well-defined because the windows are disjoint.
 */
export const WBOX_OF: readonly number[] = (() => {
  const out = Array.from({ length: 81 }, () => -1);
  WINDOKU_BOX_CELLS.forEach((cells, w) => {
    for (const i of cells) out[i] = w;
  });
  return out;
})();

/** True where the cell lies inside one of the four windows. */
export const IN_WINDOKU_BOX: readonly boolean[] = Array.from(
  { length: 81 },
  (_, i) => WBOX_OF[i]! >= 0,
);

/** The kinds of unit a Windoku conflict can arise in. */
export type WindokuUnitKind = 'row' | 'col' | 'box' | 'wbox';

export type WindokuUnit = {
  kind: WindokuUnitKind;
  /** 0..8 for rows/cols/boxes; 0..3 for the four windows. */
  index: number;
  cells: readonly number[];
};

/**
 * The 31 Windoku units in a stable scan order: rows 0..8, columns 0..8,
 * boxes 0..8, windows 0..3.
 */
export const WINDOKU_UNITS: readonly WindokuUnit[] = [
  ...ROW_CELLS.map((cells, index) => ({ kind: 'row' as const, index, cells })),
  ...COL_CELLS.map((cells, index) => ({ kind: 'col' as const, index, cells })),
  ...BOX_CELLS.map((cells, index) => ({ kind: 'box' as const, index, cells })),
  ...WINDOKU_BOX_CELLS.map((cells, index) => ({ kind: 'wbox' as const, index, cells })),
];

/**
 * Peers of each cell under Windoku rules: same row, column, box, or shared
 * window. 20 peers outside the windows; 23 or 24 inside (see file header).
 */
export const WINDOKU_PEERS: readonly (readonly number[])[] = Array.from({ length: 81 }, (_, i) => {
  const set = new Set<number>();
  for (const j of ROW_CELLS[ROW_OF[i]!]!) set.add(j);
  for (const j of COL_CELLS[COL_OF[i]!]!) set.add(j);
  for (const j of BOX_CELLS[BOX_OF[i]!]!) set.add(j);
  const w = WBOX_OF[i]!;
  if (w >= 0) for (const j of WINDOKU_BOX_CELLS[w]!) set.add(j);
  set.delete(i);
  return Array.from(set).sort((a, b) => a - b);
});

/**
 * Every unit two distinct cells share, in canonical order
 * (row, col, box, wbox). Empty when they are not peers.
 */
export function sharedWindokuUnits(a: number, b: number): WindokuUnitKind[] {
  if (a === b) return [];
  const out: WindokuUnitKind[] = [];
  if (ROW_OF[a]! === ROW_OF[b]!) out.push('row');
  if (COL_OF[a]! === COL_OF[b]!) out.push('col');
  if (BOX_OF[a]! === BOX_OF[b]!) out.push('box');
  if (WBOX_OF[a]! >= 0 && WBOX_OF[a]! === WBOX_OF[b]!) out.push('wbox');
  return out;
}

/** One conflicting peer cell, and every unit it shares with the checked cell. */
export type WindokuConflict = {
  /** Index 0..80 of the peer that already holds the same digit. */
  cell: number;
  /** The digit both cells hold. */
  value: CellValue;
  /** Every unit the two cells share. Always at least one entry. */
  units: readonly WindokuUnitKind[];
};

/** The answer to "what conflicts with putting `value` in `cell`?". */
export type WindokuCellConflicts = {
  /** The cell that was checked. */
  cell: number;
  /** The digit that was checked (0 means "cleared", which never conflicts). */
  value: CellValue;
  /** True when the placement breaks no Windoku rule. */
  ok: boolean;
  /** Conflicting peers, ascending by cell index. Empty when `ok`. */
  conflicts: readonly WindokuConflict[];
  /**
   * Just the conflicting cell indices, ascending — the list a UI normally
   * paints red. Does NOT include `cell` itself.
   */
  cells: readonly number[];
};

function toCellValue(v: number): CellValue {
  if (!Number.isInteger(v) || v < 0 || v > 9) throw new Error(`Not a cell value: ${v}`);
  return v as CellValue;
}

function assertCellIndex(cell: number): void {
  if (!Number.isInteger(cell) || cell < 0 || cell > 80) {
    throw new Error(`Cell index out of range: ${cell}`);
  }
}

function assert81(grid: ReadonlyArray<number>): void {
  if (grid.length !== 81) throw new Error('Grid must have length 81');
}

/**
 * Reports every cell that conflicts with placing `value` at `cell`, under full
 * Windoku rules (row, column, box, and the four windows).
 *
 * This is the API the live-conflict UI consumes. It is hypothetical: whatever
 * `grid[cell]` currently holds is ignored, so it answers the same way whether
 * the player is about to type the digit or has already typed it.
 *
 * `value === 0` (erasing) never conflicts.
 *
 * Example:
 *   const r = windokuConflictsForPlacement(board, 20, 7);
 *   if (!r.ok) highlight(r.cells);              // peers to paint red
 *   r.conflicts[0].units;                       // e.g. ['box', 'wbox']
 */
export function windokuConflictsForPlacement(
  gridIn: ReadonlyArray<number>,
  cell: number,
  value: number,
): WindokuCellConflicts {
  assert81(gridIn);
  assertCellIndex(cell);
  const v = toCellValue(value);

  if (v === 0) return { cell, value: v, ok: true, conflicts: [], cells: [] };

  const conflicts: WindokuConflict[] = [];
  for (const peer of WINDOKU_PEERS[cell]!) {
    if (gridIn[peer]! !== v) continue;
    conflicts.push({ cell: peer, value: v, units: sharedWindokuUnits(cell, peer) });
  }

  return {
    cell,
    value: v,
    ok: conflicts.length === 0,
    conflicts,
    cells: conflicts.map((c) => c.cell),
  };
}

/** Convenience: true when `value` may legally go in `cell`. */
export function isWindokuPlacementLegal(
  gridIn: ReadonlyArray<number>,
  cell: number,
  value: number,
): boolean {
  return windokuConflictsForPlacement(gridIn, cell, value).ok;
}

/** A deduplicated pair of cells that break a Windoku rule against each other. */
export type WindokuConflictPair = {
  /** Lower cell index. */
  a: number;
  /** Higher cell index. */
  b: number;
  value: CellValue;
  units: readonly WindokuUnitKind[];
};

/** Board-wide conflict report. */
export type WindokuBoardConflicts = {
  /** True when the whole board breaks no rule (it may still be incomplete). */
  ok: boolean;
  /** Every distinct cell involved in at least one conflict, ascending. */
  cells: readonly number[];
  /** Every conflicting pair once (a < b), ascending by `a` then `b`. */
  pairs: readonly WindokuConflictPair[];
};

/**
 * Scans the whole board for Windoku rule breaks. Empty cells are ignored, so
 * a partially filled board can be `ok`.
 *
 * Use this for a "check board" action; use `windokuConflictsForPlacement` for
 * live per-keystroke highlighting.
 */
export function findWindokuConflicts(gridIn: ReadonlyArray<number>): WindokuBoardConflicts {
  assert81(gridIn);

  const pairs: WindokuConflictPair[] = [];
  const cells = new Set<number>();

  for (let a = 0; a < 81; a++) {
    const v = toCellValue(gridIn[a]!);
    if (v === 0) continue;
    for (const b of WINDOKU_PEERS[a]!) {
      if (b <= a) continue;
      if (gridIn[b]! !== v) continue;
      pairs.push({ a, b, value: v, units: sharedWindokuUnits(a, b) });
      cells.add(a);
      cells.add(b);
    }
  }

  return {
    ok: pairs.length === 0,
    cells: Array.from(cells).sort((x, y) => x - y),
    pairs,
  };
}

/** Digits that may legally go in `cell` right now. Empty for a filled cell. */
export function windokuCandidatesForCell(
  gridIn: ReadonlyArray<number>,
  cell: number,
): CellValue[] {
  assert81(gridIn);
  assertCellIndex(cell);
  if (gridIn[cell]! !== 0) return [];

  const out: CellValue[] = [];
  for (const v of [1, 2, 3, 4, 5, 6, 7, 8, 9] as const) {
    let ok = true;
    for (const peer of WINDOKU_PEERS[cell]!) {
      if (gridIn[peer]! === v) {
        ok = false;
        break;
      }
    }
    if (ok) out.push(v);
  }
  return out;
}

/** True when all four windows hold 1..9 exactly once each. */
export function windokuBoxesAreComplete(gridIn: ReadonlyArray<number>): boolean {
  assert81(gridIn);
  for (const cellsOfWindow of WINDOKU_BOX_CELLS) {
    let mask = 0;
    for (const i of cellsOfWindow) {
      const v = gridIn[i]!;
      if (v < 1 || v > 9) return false;
      const bit = 1 << (v - 1);
      if ((mask & bit) !== 0) return false;
      mask |= bit;
    }
  }
  return true;
}

/** True when the board is completely filled and breaks no Windoku rule. */
export function isWindokuSolved(gridIn: ReadonlyArray<number>): gridIn is Grid {
  assert81(gridIn);
  for (let i = 0; i < 81; i++) if (gridIn[i]! === 0) return false;
  return findWindokuConflicts(gridIn).ok;
}
