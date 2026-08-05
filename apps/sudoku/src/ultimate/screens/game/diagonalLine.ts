/**
 * Sudoku X diagonals are drawn as thin corner-to-corner LINE SEGMENTS, not cell shading.
 *
 * Owner decision 2026-08-05, following how every serious variant tool renders this
 * (SudokuPad/CTC, f-puzzles, sudoku.coach all draw lines — verified from their live
 * code). The reasoning: cell backgrounds are the PLAYER'S channel — selection, peer
 * highlighting and conflict tinting all live there. Shading the diagonals added a
 * fourth background meaning and the board turned to mottle. A line is geometry in
 * its own channel: it survives any combination of highlights and never competes
 * with the thing the player just tapped.
 *
 * Each diagonal cell draws its own 45° segment(s). Adjacent cells share exact
 * corner coordinates (borders paint inside the border-box), so segments join
 * point-to-point even at fractional cell sizes, and the 2px gaps between the 3×3
 * blocks are painted in the same `board.boxSeparator` token the line uses, so the
 * line reads as continuous straight through them.
 *
 * The line uses `board.boxSeparator` at full opacity — the token that already means
 * "structural boundary". A rule of the board is structure, so it borrows structure's
 * colour, and it stays legible on all four themes without a new colour.
 */

import type { CellDiagonal } from './variantRules';

/** Stroke width in px. Matches the 3×3 box separators, so the line reads structural. */
export const DIAGONAL_LINE_WIDTH = 2;

export type DiagonalSegment = 'main' | 'anti';

/**
 * Which 45° segments a cell draws. `main` runs top-left → bottom-right,
 * `anti` runs top-right → bottom-left; the centre cell draws both.
 */
export function diagonalSegments(diagonal: CellDiagonal): readonly DiagonalSegment[] {
  switch (diagonal) {
    case 'main':
      return ['main'];
    case 'anti':
      return ['anti'];
    case 'both':
      return ['main', 'anti'];
    case 'none':
      return [];
  }
}

/** Endpoints for a segment inside a cell of the given size (top-left origin). */
export function segmentEndpoints(
  segment: DiagonalSegment,
  cellSize: number,
): { x1: number; y1: number; x2: number; y2: number } {
  return segment === 'main'
    ? { x1: 0, y1: 0, x2: cellSize, y2: cellSize }
    : { x1: cellSize, y1: 0, x2: 0, y2: cellSize };
}
