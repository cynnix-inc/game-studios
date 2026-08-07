/**
 * Killer Sudoku geometry and rules.
 *
 * HOW THIS VARIANT DIFFERS FROM THE THREE BEFORE IT. Sudoku X and Windoku add extra UNITS.
 * Even/Odd restricts which digits a cell may hold. Killer does something neither does: it
 * partitions the whole board into CAGES, each carrying a target sum, and the digits in a cage must
 * be distinct AND add up to that sum. Three consequences shape every file here:
 *
 * 1. The cages are the puzzle. A standard Killer board has NO given digits at all — every scrap of
 *    information is in the cage shapes and their sums. So there is nothing to "dig": difficulty is
 *    controlled by how the board is partitioned, not by how many clues are removed.
 * 2. A cage constrains through arithmetic, not just exclusion. Knowing a two-cell cage sums to 17
 *    tells you it is {8,9} — a far stronger statement than "these two differ". That reasoning is
 *    what `COMBINATIONS` below makes cheap, and it is what makes uniqueness checkable at all on a
 *    board with no givens.
 * 3. Cage membership is per-puzzle data of a much richer kind than Even/Odd's parity marks: a list
 *    of cell groups with sums, which the app has to draw and the solver has to carry everywhere.
 *
 * WHAT IS NOT RE-DERIVED: rows, columns, boxes and peers are the classic ones. A cage is an
 * additional group that happens to overlap them, so `PEERS`/`UNITS` from `../bitboard` are reused
 * verbatim and a cage's own exclusion is applied on top.
 */

import { type CellValue } from '../grid';
import { ALL_DIGITS_MASK, COL_OF, PEERS, ROW_OF, popcount } from '../bitboard';

/** One cage: a connected group of cells whose digits are distinct and sum to `sum`. */
export type KillerCage = {
  /** Cell indices, ascending. Always non-empty, always connected orthogonally. */
  cells: readonly number[];
  /** The advertised total. Always achievable by nine distinct-digit rules for `cells.length`. */
  sum: number;
};

/**
 * A complete cage layout: every one of the 81 cells belongs to exactly one cage.
 *
 * Partition, not a selection — a board with uncaged cells would be a different (and much weaker)
 * puzzle type, and nothing here is written to handle one.
 */
export type KillerCages = readonly KillerCage[];

/** The largest cage this engine will build or reason about. */
export const MAX_CAGE_SIZE = 6;

// ---------------------------------------------------------------------------
// Digit-combination tables — the heart of cage reasoning
// ---------------------------------------------------------------------------

/**
 * Every set of distinct digits 1-9, indexed by [size][sum], as 9-bit masks.
 *
 * WHY THIS EXISTS: it turns "which digits can still go in this cage?" from a search into a table
 * lookup plus a few ORs. A cage with three empty cells and 17 left to place has exactly the
 * completions listed at COMBINATIONS[3][17]; OR their masks together (after discarding any that
 * clash with digits already in the cage) and you have the allowed digits for those cells. That
 * single step is strong enough that a Killer board with NO givens can be checked for uniqueness in
 * milliseconds, which is what makes the generator below possible at all.
 *
 * Built once at module load: 512 subsets scanned, so this costs nothing.
 */
export const COMBINATIONS: ReadonlyArray<ReadonlyArray<ReadonlyArray<number>>> = (() => {
  const table: number[][][] = Array.from({ length: 10 }, () =>
    Array.from({ length: 46 }, () => [] as number[]),
  );
  for (let mask = 1; mask < 512; mask++) {
    let sum = 0;
    let size = 0;
    for (let d = 1; d <= 9; d++) {
      if ((mask & (1 << (d - 1))) !== 0) {
        sum += d;
        size++;
      }
    }
    table[size]![sum]!.push(mask);
  }
  return table;
})();

/** The smallest and largest total `size` distinct digits can make. Sums outside this are impossible. */
export function sumBounds(size: number): { min: number; max: number } {
  if (size < 1 || size > 9) return { min: 0, max: 0 };
  // 1+2+...+size, and 9+8+...
  const min = (size * (size + 1)) / 2;
  const max = (size * (19 - size)) / 2;
  return { min, max };
}

/** True when `size` distinct digits could possibly total `sum`. */
export function isPossibleCageSum(size: number, sum: number): boolean {
  const { min, max } = sumBounds(size);
  return size >= 1 && size <= 9 && sum >= min && sum <= max;
}

/**
 * The digits that could still appear in a cage's empty cells.
 *
 * `usedMask` are digits already placed in the cage (which are therefore unavailable, by the
 * distinctness rule) and `remainingSum` is the target minus what they contribute. Returns a 9-bit
 * mask; 0 means the cage is already broken and no completion exists.
 */
export function cageCandidateMask(emptyCount: number, remainingSum: number, usedMask: number): number {
  if (emptyCount === 0) return remainingSum === 0 ? 0 : 0;
  if (emptyCount < 0 || emptyCount > 9) return 0;
  if (remainingSum < 0 || remainingSum > 45) return 0;

  let allowed = 0;
  for (const combo of COMBINATIONS[emptyCount]![remainingSum]!) {
    // A completion may not reuse a digit already in the cage.
    if ((combo & usedMask) !== 0) continue;
    allowed |= combo;
  }
  return allowed;
}

// ---------------------------------------------------------------------------
// Layout validation and lookup
// ---------------------------------------------------------------------------

/** Cage index per cell, or -1 where a layout is incomplete. Length 81. */
export function cageOfCell(cages: KillerCages): number[] {
  const out = Array.from({ length: 81 }, () => -1);
  cages.forEach((cage, ci) => {
    for (const cell of cage.cells) {
      if (cell < 0 || cell > 80) throw new Error(`Cage cell out of range: ${cell}`);
      if (out[cell] !== -1) throw new Error(`Cell ${cell} is in more than one cage`);
      out[cell] = ci;
    }
  });
  return out;
}

/** Orthogonal neighbours of a cell (up/down/left/right), for connectivity checks and drawing. */
export function orthogonalNeighbours(cell: number): number[] {
  const r = ROW_OF[cell]!;
  const c = COL_OF[cell]!;
  const out: number[] = [];
  if (r > 0) out.push(cell - 9);
  if (r < 8) out.push(cell + 9);
  if (c > 0) out.push(cell - 1);
  if (c < 8) out.push(cell + 1);
  return out;
}

/** True when a cage's cells form one orthogonally connected blob. */
export function isCageConnected(cells: readonly number[]): boolean {
  if (cells.length === 0) return false;
  const members = new Set(cells);
  const seen = new Set<number>([cells[0]!]);
  const stack = [cells[0]!];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const n of orthogonalNeighbours(cur)) {
      if (!members.has(n) || seen.has(n)) continue;
      seen.add(n);
      stack.push(n);
    }
  }
  return seen.size === cells.length;
}

/**
 * Checks a layout is one this engine can actually play, and says what is wrong when it is not.
 *
 * Deliberately strict. A malformed layout does not produce a harder puzzle, it produces an
 * unsolvable or ambiguous one, and every caller downstream (the counter, the app's renderer)
 * assumes these invariants hold.
 */
export function validateCages(cages: KillerCages): { ok: true } | { ok: false; reason: string } {
  if (cages.length === 0) return { ok: false, reason: 'no cages' };

  const seen = Array.from({ length: 81 }, () => false);
  for (const cage of cages) {
    if (cage.cells.length < 1 || cage.cells.length > MAX_CAGE_SIZE) {
      return { ok: false, reason: `cage size ${cage.cells.length} out of range` };
    }
    if (!isPossibleCageSum(cage.cells.length, cage.sum)) {
      return { ok: false, reason: `cage of ${cage.cells.length} cannot total ${cage.sum}` };
    }
    if (!isCageConnected(cage.cells)) return { ok: false, reason: 'cage is not connected' };
    for (const cell of cage.cells) {
      if (cell < 0 || cell > 80) return { ok: false, reason: `cell ${cell} out of range` };
      if (seen[cell]) return { ok: false, reason: `cell ${cell} is in more than one cage` };
      seen[cell] = true;
    }
  }

  const uncaged = seen.findIndex((v) => !v);
  if (uncaged !== -1) return { ok: false, reason: `cell ${uncaged} is in no cage` };
  return { ok: true };
}

/** Sums each cage from a complete solution. The only correct way to build a puzzle's sums. */
export function cageSumsFromSolution(
  cells: ReadonlyArray<readonly number[]>,
  solution: ReadonlyArray<number>,
): KillerCage[] {
  return cells.map((group) => {
    let sum = 0;
    for (const cell of group) {
      const v = solution[cell]!;
      if (v === 0) throw new Error('Cage sums must come from a complete solution');
      sum += v;
    }
    return { cells: [...group].sort((a, b) => a - b), sum };
  });
}

// ---------------------------------------------------------------------------
// Conflicts and candidates
// ---------------------------------------------------------------------------

export type KillerCellConflicts = {
  /** Peers (row/col/box) already holding this digit. */
  peers: number[];
  /** Cells in the same cage already holding this digit — a cage repeat. */
  cageRepeat: number[];
  /** True when the digit makes the cage's total impossible to reach exactly. */
  cageSum: boolean;
};

/**
 * What would go wrong if `value` were written into `cell`. Hypothetical: the cell's own current
 * content is ignored, so "what if I put a 4 here" is answerable without mutating the grid.
 *
 * The three failure kinds are reported separately because they are three different mistakes, and a
 * player who breaks a cage total needs to be told that rather than shown a clash that does not
 * exist. `cageSum` fires both ways: too big to reach, and too small to still be reachable.
 */
export function killerConflictsForPlacement(
  gridIn: ReadonlyArray<number>,
  cages: KillerCages,
  cageOf: ReadonlyArray<number>,
  cell: number,
  value: number,
): KillerCellConflicts {
  if (value === 0) return { peers: [], cageRepeat: [], cageSum: false };

  const peers: number[] = [];
  for (const p of PEERS[cell]!) {
    if (gridIn[p] === value) peers.push(p);
  }

  const ci = cageOf[cell]!;
  const cageRepeat: number[] = [];
  let cageSum = false;

  if (ci >= 0) {
    const cage = cages[ci]!;
    let placedSum = value;
    let empties = 0;
    let usedMask = 1 << (value - 1);

    for (const other of cage.cells) {
      if (other === cell) continue;
      const v = gridIn[other]!;
      if (v === 0) {
        empties++;
        continue;
      }
      if (v === value) cageRepeat.push(other);
      placedSum += v;
      usedMask |= 1 << (v - 1);
    }

    const remaining = cage.sum - placedSum;
    if (empties === 0) {
      cageSum = remaining !== 0;
    } else {
      // Still fillable? Only if some set of `empties` unused digits totals exactly `remaining`.
      cageSum = cageCandidateMask(empties, remaining, usedMask) === 0;
    }
  }

  return { peers, cageRepeat, cageSum };
}

export function isKillerPlacementLegal(
  gridIn: ReadonlyArray<number>,
  cages: KillerCages,
  cageOf: ReadonlyArray<number>,
  cell: number,
  value: number,
): boolean {
  const c = killerConflictsForPlacement(gridIn, cages, cageOf, cell, value);
  return c.peers.length === 0 && c.cageRepeat.length === 0 && !c.cageSum;
}

export type KillerBoardConflicts = {
  ok: boolean;
  /** Every cell in a peer clash or a cage repeat. */
  cells: Set<number>;
  /** Cells belonging to a cage whose total can no longer come out right. */
  cageSumCells: Set<number>;
};

/**
 * Every rule break currently on the board.
 *
 * Takes no cage-index map: it walks the cages themselves, so nothing here needs the per-cell
 * lookup that the placement helpers use.
 */
export function findKillerConflicts(
  gridIn: ReadonlyArray<number>,
  cages: KillerCages,
): KillerBoardConflicts {
  const cells = new Set<number>();
  const cageSumCells = new Set<number>();

  for (let i = 0; i < 81; i++) {
    const v = gridIn[i]!;
    if (v === 0) continue;
    for (const p of PEERS[i]!) {
      if (gridIn[p] === v) {
        cells.add(i);
        cells.add(p);
      }
    }
  }

  for (const cage of cages) {
    let placedSum = 0;
    let empties = 0;
    let usedMask = 0;
    const byDigit = new Map<number, number[]>();

    for (const cell of cage.cells) {
      const v = gridIn[cell]!;
      if (v === 0) {
        empties++;
        continue;
      }
      placedSum += v;
      usedMask |= 1 << (v - 1);
      const list = byDigit.get(v) ?? [];
      list.push(cell);
      byDigit.set(v, list);
    }

    // A repeated digit inside a cage is a rule break even when the two cells share no house.
    for (const list of byDigit.values()) {
      if (list.length > 1) for (const cell of list) cells.add(cell);
    }

    const remaining = cage.sum - placedSum;
    const broken =
      empties === 0 ? remaining !== 0 : cageCandidateMask(empties, remaining, usedMask) === 0;
    if (broken) for (const cell of cage.cells) cageSumCells.add(cell);
  }

  return { ok: cells.size === 0 && cageSumCells.size === 0, cells, cageSumCells };
}

/** The digits that could legally go in an empty cell right now, cage arithmetic included. */
export function killerCandidatesForCell(
  gridIn: ReadonlyArray<number>,
  cages: KillerCages,
  cageOf: ReadonlyArray<number>,
  cell: number,
): CellValue[] {
  let mask = ALL_DIGITS_MASK;
  for (const p of PEERS[cell]!) {
    const v = gridIn[p]!;
    if (v !== 0) mask &= ~(1 << (v - 1));
  }

  const ci = cageOf[cell]!;
  if (ci >= 0) {
    const cage = cages[ci]!;
    let placedSum = 0;
    let empties = 0;
    let usedMask = 0;
    for (const other of cage.cells) {
      const v = gridIn[other]!;
      if (other === cell) continue;
      if (v === 0) {
        empties++;
        continue;
      }
      placedSum += v;
      usedMask |= 1 << (v - 1);
    }
    // `empties` counts the OTHER empty cells; this one is the +1.
    mask &= cageCandidateMask(empties + 1, cage.sum - placedSum, usedMask);
  }

  const out: CellValue[] = [];
  for (let d = 1; d <= 9; d++) {
    if ((mask & (1 << (d - 1))) !== 0) out.push(d as CellValue);
  }
  return out;
}

/**
 * True when the board is finished under Killer rules: full, classically valid, every cage free of
 * repeats and every cage total exact.
 *
 * Checks the rules rather than comparing against a stored solution, for the reason every other
 * variant does: a differently-sourced board must not be able to win with a broken cage.
 */
export function isKillerSolved(gridIn: ReadonlyArray<number>, cages: KillerCages): boolean {
  for (let i = 0; i < 81; i++) {
    if (gridIn[i] === 0) return false;
  }
  return findKillerConflicts(gridIn, cages).ok;
}

/** Cage size histogram — how the difficulty ladder describes a layout. */
export function cageSizeHistogram(cages: KillerCages): number[] {
  const out = Array.from({ length: MAX_CAGE_SIZE + 1 }, () => 0);
  for (const cage of cages) out[cage.cells.length] = (out[cage.cells.length] ?? 0) + 1;
  return out;
}

/** How many digits a mask allows. Re-exported so callers need not import from bitboard. */
export function killerDigitCount(mask: number): number {
  return popcount(mask);
}
