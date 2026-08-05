/**
 * Sudoku X (diagonal Sudoku) geometry and conflict detection.
 *
 * Sudoku X is standard Sudoku plus two extra units: both main diagonals must
 * each contain 1..9 exactly once.
 *
 *   - main diagonal ("\"): cells 0, 10, 20, 30, 40, 50, 60, 70, 80   (row === col)
 *   - anti diagonal ("/"): cells 8, 16, 24, 32, 40, 48, 56, 64, 72   (row + col === 8)
 *
 * Cell 40 (the centre) sits on both diagonals, so it has 32 peers instead of
 * the classic 20.
 *
 * Everything here is pure geometry + read-only queries. Nothing in this file
 * mutates a grid.
 */

import type { CellValue, Grid } from '../grid';
import { BOX_CELLS, BOX_OF, COL_CELLS, COL_OF, ROW_CELLS, ROW_OF } from '../bitboard';

/** Cells on the "\" diagonal, top-left to bottom-right. */
export const MAIN_DIAGONAL_CELLS: readonly number[] = Array.from({ length: 9 }, (_, k) => k * 10);

/** Cells on the "/" diagonal, top-right to bottom-left. */
export const ANTI_DIAGONAL_CELLS: readonly number[] = Array.from({ length: 9 }, (_, k) => 8 + k * 8);

/** True where the cell lies on the "\" diagonal. */
export const ON_MAIN_DIAGONAL: readonly boolean[] = Array.from(
  { length: 81 },
  (_, i) => ROW_OF[i]! === COL_OF[i]!,
);

/** True where the cell lies on the "/" diagonal. */
export const ON_ANTI_DIAGONAL: readonly boolean[] = Array.from(
  { length: 81 },
  (_, i) => ROW_OF[i]! + COL_OF[i]! === 8,
);

/** The kinds of unit a Sudoku X conflict can arise in. */
export type XUnitKind = 'row' | 'col' | 'box' | 'diagonal-main' | 'diagonal-anti';

export type XUnit = {
  kind: XUnitKind;
  /** 0..8 for rows/cols/boxes; always 0 for the two diagonals. */
  index: number;
  cells: readonly number[];
};

/**
 * The 29 Sudoku X units in a stable scan order: rows 0..8, columns 0..8,
 * boxes 0..8, main diagonal, anti diagonal.
 */
export const X_UNITS: readonly XUnit[] = [
  ...ROW_CELLS.map((cells, index) => ({ kind: 'row' as const, index, cells })),
  ...COL_CELLS.map((cells, index) => ({ kind: 'col' as const, index, cells })),
  ...BOX_CELLS.map((cells, index) => ({ kind: 'box' as const, index, cells })),
  { kind: 'diagonal-main' as const, index: 0, cells: MAIN_DIAGONAL_CELLS },
  { kind: 'diagonal-anti' as const, index: 0, cells: ANTI_DIAGONAL_CELLS },
];

/**
 * Peers of each cell under Sudoku X rules: same row, column, box, or shared
 * diagonal. 20 peers for an off-diagonal cell, 26 for a diagonal cell, 32 for
 * the centre (which is on both diagonals).
 */
export const X_PEERS: readonly (readonly number[])[] = Array.from({ length: 81 }, (_, i) => {
  const set = new Set<number>();
  for (const j of ROW_CELLS[ROW_OF[i]!]!) set.add(j);
  for (const j of COL_CELLS[COL_OF[i]!]!) set.add(j);
  for (const j of BOX_CELLS[BOX_OF[i]!]!) set.add(j);
  if (ON_MAIN_DIAGONAL[i]!) for (const j of MAIN_DIAGONAL_CELLS) set.add(j);
  if (ON_ANTI_DIAGONAL[i]!) for (const j of ANTI_DIAGONAL_CELLS) set.add(j);
  set.delete(i);
  return Array.from(set).sort((a, b) => a - b);
});

/**
 * Every unit two distinct cells share, in canonical order
 * (row, col, box, diagonal-main, diagonal-anti). Empty when they are not peers.
 */
export function sharedXUnits(a: number, b: number): XUnitKind[] {
  if (a === b) return [];
  const out: XUnitKind[] = [];
  if (ROW_OF[a]! === ROW_OF[b]!) out.push('row');
  if (COL_OF[a]! === COL_OF[b]!) out.push('col');
  if (BOX_OF[a]! === BOX_OF[b]!) out.push('box');
  if (ON_MAIN_DIAGONAL[a]! && ON_MAIN_DIAGONAL[b]!) out.push('diagonal-main');
  if (ON_ANTI_DIAGONAL[a]! && ON_ANTI_DIAGONAL[b]!) out.push('diagonal-anti');
  return out;
}

/** One conflicting peer cell, and every unit it shares with the checked cell. */
export type XConflict = {
  /** Index 0..80 of the peer that already holds the same digit. */
  cell: number;
  /** The digit both cells hold. */
  value: CellValue;
  /** Every unit the two cells share. Always at least one entry. */
  units: readonly XUnitKind[];
};

/** The answer to "what conflicts with putting `value` in `cell`?". */
export type XCellConflicts = {
  /** The cell that was checked. */
  cell: number;
  /** The digit that was checked (0 means "cleared", which never conflicts). */
  value: CellValue;
  /** True when the placement breaks no Sudoku X rule. */
  ok: boolean;
  /** Conflicting peers, ascending by cell index. Empty when `ok`. */
  conflicts: readonly XConflict[];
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
 * Sudoku X rules (row, column, box, and both diagonals).
 *
 * This is the API the live-conflict UI consumes. It is hypothetical: whatever
 * `grid[cell]` currently holds is ignored, so it answers the same way whether
 * the player is about to type the digit or has already typed it.
 *
 * `value === 0` (erasing) never conflicts.
 *
 * Example:
 *   const r = conflictsForPlacement(board, 40, 7);
 *   if (!r.ok) highlight(r.cells);              // peers to paint red
 *   r.conflicts[0].units;                       // e.g. ['box', 'diagonal-main']
 */
export function conflictsForPlacement(
  gridIn: ReadonlyArray<number>,
  cell: number,
  value: number,
): XCellConflicts {
  assert81(gridIn);
  assertCellIndex(cell);
  const v = toCellValue(value);

  if (v === 0) return { cell, value: v, ok: true, conflicts: [], cells: [] };

  const conflicts: XConflict[] = [];
  for (const peer of X_PEERS[cell]!) {
    if (gridIn[peer]! !== v) continue;
    conflicts.push({ cell: peer, value: v, units: sharedXUnits(cell, peer) });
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
export function isXPlacementLegal(
  gridIn: ReadonlyArray<number>,
  cell: number,
  value: number,
): boolean {
  return conflictsForPlacement(gridIn, cell, value).ok;
}

/** A deduplicated pair of cells that break a Sudoku X rule against each other. */
export type XConflictPair = {
  /** Lower cell index. */
  a: number;
  /** Higher cell index. */
  b: number;
  value: CellValue;
  units: readonly XUnitKind[];
};

/** Board-wide conflict report. */
export type XBoardConflicts = {
  /** True when the whole board breaks no rule (it may still be incomplete). */
  ok: boolean;
  /** Every distinct cell involved in at least one conflict, ascending. */
  cells: readonly number[];
  /** Every conflicting pair once (a < b), ascending by `a` then `b`. */
  pairs: readonly XConflictPair[];
};

/**
 * Scans the whole board for Sudoku X rule breaks. Empty cells are ignored, so
 * a partially filled board can be `ok`.
 *
 * Use this for a "check board" action; use `conflictsForPlacement` for live
 * per-keystroke highlighting.
 */
export function findXConflicts(gridIn: ReadonlyArray<number>): XBoardConflicts {
  assert81(gridIn);

  const pairs: XConflictPair[] = [];
  const cells = new Set<number>();

  for (let a = 0; a < 81; a++) {
    const v = toCellValue(gridIn[a]!);
    if (v === 0) continue;
    for (const b of X_PEERS[a]!) {
      if (b <= a) continue;
      if (gridIn[b]! !== v) continue;
      pairs.push({ a, b, value: v, units: sharedXUnits(a, b) });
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
export function xCandidatesForCell(gridIn: ReadonlyArray<number>, cell: number): CellValue[] {
  assert81(gridIn);
  assertCellIndex(cell);
  if (gridIn[cell]! !== 0) return [];

  const out: CellValue[] = [];
  for (const v of [1, 2, 3, 4, 5, 6, 7, 8, 9] as const) {
    let ok = true;
    for (const peer of X_PEERS[cell]!) {
      if (gridIn[peer]! === v) {
        ok = false;
        break;
      }
    }
    if (ok) out.push(v);
  }
  return out;
}

/** True when both diagonals hold 1..9 exactly once each. */
export function diagonalsAreComplete(gridIn: ReadonlyArray<number>): boolean {
  assert81(gridIn);
  for (const cellsOfDiagonal of [MAIN_DIAGONAL_CELLS, ANTI_DIAGONAL_CELLS]) {
    let mask = 0;
    for (const i of cellsOfDiagonal) {
      const v = gridIn[i]!;
      if (v < 1 || v > 9) return false;
      const bit = 1 << (v - 1);
      if ((mask & bit) !== 0) return false;
      mask |= bit;
    }
  }
  return true;
}

/** True when the board is completely filled and breaks no Sudoku X rule. */
export function isXSolved(gridIn: ReadonlyArray<number>): gridIn is Grid {
  assert81(gridIn);
  for (let i = 0; i < 81; i++) if (gridIn[i]! === 0) return false;
  return findXConflicts(gridIn).ok;
}
