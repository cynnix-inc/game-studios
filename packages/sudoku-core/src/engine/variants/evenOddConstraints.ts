/**
 * Even/Odd Sudoku geometry and rules.
 *
 * HOW THIS VARIANT DIFFERS IN KIND FROM SUDOKU X AND WINDOKU. Those two add
 * extra UNITS (diagonals, windows): more groups of nine cells that must each
 * hold 1-9. Even/Odd adds no unit and no peer at all. It restricts WHICH DIGIT
 * a cell may hold: a marked cell takes an even digit (2,4,6,8), an unmarked one
 * takes an odd digit (1,3,5,7,9). Two consequences run through every file here:
 *
 * 1. The constraint is per-cell data, not fixed geometry. A Windoku window is
 *    the same 36 cells in every Windoku puzzle, so `WBOX_OF` is a module
 *    constant; the even-marked cells differ from puzzle to puzzle, so the mark
 *    set travels as an argument (`EvenOddMarks`) beside the grid everywhere —
 *    including into the solution counter, which is why the counter here takes
 *    two arguments where every other variant's takes one.
 * 2. Peers, units and every classic technique are UNCHANGED. Even/Odd is
 *    classic Sudoku plus a candidate filter, so `PEERS`/`UNITS` from
 *    `../bitboard` are reused verbatim rather than re-derived.
 *
 * WHERE THE MARKS COME FROM. They are derived from the solution
 * (`marksFromSolution`): a cell is marked exactly when its solved digit is
 * even. Two properties fall out and are relied on throughout:
 * - the marks are always satisfiable (the solution itself satisfies them), so
 *   there is no such thing as an unsolvable Even/Odd marking from this engine;
 * - every valid Sudoku solution has exactly 36 even cells (four even digits,
 *   nine times each), so a board always shows 36 marks and 45 blanks.
 *
 * The rule is the full biconditional — marked cells are even AND unmarked cells
 * are odd — not merely "marked cells are even". That is what the derived marks
 * mean, it is what the player-facing copy states, and it is what makes the
 * variant bite: it halves the candidate set of all 81 cells rather than 36.
 */

import { assertGrid, type CellValue, type Grid } from '../grid';
import { ALL_DIGITS_MASK, BOX_OF, COL_OF, PEERS, ROW_OF } from '../bitboard';

/**
 * Which cells must hold an even digit. Length 81, `true` = even, `false` = odd.
 * Always derived from a solution by `marksFromSolution`; never hand-built.
 */
export type EvenOddMarks = ReadonlyArray<boolean>;

/** Candidate bits for the even digits 2,4,6,8. */
export const EVEN_DIGITS_MASK = 0b010101010;

/** Candidate bits for the odd digits 1,3,5,7,9. */
export const ODD_DIGITS_MASK = 0b101010101;

/** How many cells any valid Even/Odd board marks: four even digits x nine. */
export const EVEN_CELL_COUNT = 36;

export function isEvenDigit(value: number): boolean {
  return value % 2 === 0;
}

/** The digit mask a cell is allowed to draw from, before any peer elimination. */
export function allowedMaskForCell(marks: EvenOddMarks, cell: number): number {
  return marks[cell] ? EVEN_DIGITS_MASK : ODD_DIGITS_MASK;
}

/** True when `value` has the parity `marks` demands of `cell`. */
export function parityAllows(marks: EvenOddMarks, cell: number, value: number): boolean {
  if (value === 0) return true;
  return marks[cell] === isEvenDigit(value);
}

function assert81(gridIn: ReadonlyArray<number>): void {
  if (gridIn.length !== 81) throw new Error('Even/Odd rules need a length-81 grid');
}

function assertMarks(marks: EvenOddMarks): void {
  if (marks.length !== 81) throw new Error('Even/Odd marks must be length 81');
}

function assertCellIndex(cell: number): void {
  if (!Number.isInteger(cell) || cell < 0 || cell > 80) {
    throw new Error(`Cell index out of range: ${cell}`);
  }
}

function toCellValue(value: number): CellValue {
  if (!Number.isInteger(value) || value < 0 || value > 9) {
    throw new Error(`Cell value out of range: ${value}`);
  }
  return value as CellValue;
}

/**
 * THE source of marks: a cell is marked exactly when its solved digit is even.
 *
 * Deliberately the only way to build an `EvenOddMarks`. Marks invented
 * independently of a solution could be unsatisfiable (e.g. a row asked for six
 * even cells when only four even digits exist), and nothing downstream — the
 * generator, the counter, the app — is prepared for an unsolvable marking.
 */
export function marksFromSolution(solution: ReadonlyArray<number>): EvenOddMarks {
  assert81(solution);
  return solution.map((v) => {
    if (v === 0) throw new Error('Even/Odd marks must come from a complete solution');
    return isEvenDigit(v);
  });
}

export type EvenOddCellConflicts = {
  /** Peers (row/col/box) already holding this digit. */
  peers: number[];
  /** True when the digit's parity is wrong for the cell — the variant's own rule. */
  parity: boolean;
};

/**
 * What would go wrong if `value` were written into `cell`.
 *
 * Hypothetical, exactly like the other variants' equivalents: the cell's own
 * current content is ignored, so "what if I put a 4 here" is answerable without
 * mutating the grid. The two failure kinds are reported separately because the
 * UI treats them differently — a peer clash highlights the cells it clashes
 * with, while a parity break has no other cell to point at.
 */
export function evenOddConflictsForPlacement(
  gridIn: ReadonlyArray<number>,
  marks: EvenOddMarks,
  cell: number,
  value: number,
): EvenOddCellConflicts {
  assert81(gridIn);
  assertMarks(marks);
  assertCellIndex(cell);
  const v = toCellValue(value);
  if (v === 0) return { peers: [], parity: false };

  const peers: number[] = [];
  for (const p of PEERS[cell]!) {
    if (gridIn[p] === v) peers.push(p);
  }

  return { peers, parity: !parityAllows(marks, cell, v) };
}

export function isEvenOddPlacementLegal(
  gridIn: ReadonlyArray<number>,
  marks: EvenOddMarks,
  cell: number,
  value: number,
): boolean {
  const c = evenOddConflictsForPlacement(gridIn, marks, cell, value);
  return c.peers.length === 0 && !c.parity;
}

export type EvenOddBoardConflicts = {
  ok: boolean;
  /** Every cell involved in a peer clash. */
  cells: Set<number>;
  /** Cells whose digit has the wrong parity for their mark. */
  parityCells: Set<number>;
};

/**
 * Every rule break currently on the board.
 *
 * Parity breaks are kept in their own set so the UI can mark a lone cell whose
 * digit is simply the wrong kind — there is no partner cell to highlight, and
 * showing one would be a lie about why the entry is wrong.
 */
export function findEvenOddConflicts(
  gridIn: ReadonlyArray<number>,
  marks: EvenOddMarks,
): EvenOddBoardConflicts {
  assert81(gridIn);
  assertMarks(marks);

  const cells = new Set<number>();
  const parityCells = new Set<number>();

  for (let i = 0; i < 81; i++) {
    const v = gridIn[i]!;
    if (v === 0) continue;
    if (!parityAllows(marks, i, v)) parityCells.add(i);
    for (const p of PEERS[i]!) {
      if (gridIn[p] === v) {
        cells.add(i);
        cells.add(p);
      }
    }
  }

  return { ok: cells.size === 0 && parityCells.size === 0, cells, parityCells };
}

/** The digits that could legally go in an empty cell right now. */
export function evenOddCandidatesForCell(
  gridIn: ReadonlyArray<number>,
  marks: EvenOddMarks,
  cell: number,
): CellValue[] {
  assert81(gridIn);
  assertMarks(marks);
  assertCellIndex(cell);

  let mask = allowedMaskForCell(marks, cell) & ALL_DIGITS_MASK;
  for (const p of PEERS[cell]!) {
    const v = gridIn[p]!;
    if (v !== 0) mask &= ~(1 << (v - 1));
  }

  const out: CellValue[] = [];
  for (let d = 1; d <= 9; d++) {
    if ((mask & (1 << (d - 1))) !== 0) out.push(d as CellValue);
  }
  return out;
}

/**
 * True when the board is finished under Even/Odd rules: full, classically
 * valid, and every digit of the parity its cell demands.
 *
 * Checks the rules rather than comparing against a stored solution, for the
 * reason `isWindokuSolved` does: a differently-sourced board must not be able
 * to win with a parity-invalid grid.
 */
export function isEvenOddSolved(
  gridIn: ReadonlyArray<number>,
  marks: EvenOddMarks,
): gridIn is Grid {
  assert81(gridIn);
  assertMarks(marks);
  for (let i = 0; i < 81; i++) {
    if (gridIn[i] === 0) return false;
  }
  return findEvenOddConflicts(gridIn, marks).ok;
}

/** Row/col/box index helpers, re-exported for callers that build UI labels. */
export function unitsOfCell(cell: number): { row: number; col: number; box: number } {
  assertCellIndex(cell);
  return { row: ROW_OF[cell]!, col: COL_OF[cell]!, box: BOX_OF[cell]! };
}
