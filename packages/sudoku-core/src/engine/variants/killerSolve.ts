/**
 * Killer solver and solution counter.
 *
 * The cage-aware equivalent of `fastSolve.ts`, and by far the most demanding of the variant
 * solvers — because a standard Killer board has NO given digits. Every other variant starts from
 * twelve to forty clues; this one starts from an empty grid and has to prove the cages alone pin
 * down exactly one solution. A plain row/column/box backtracker would search effectively forever.
 *
 * What makes it tractable is doing the cage arithmetic as PROPAGATION rather than as a check at
 * the end. Each cage keeps a live (remaining sum, digits already used, cells still empty) triple,
 * and `cageCandidateMask` turns that into an allowed-digit mask by table lookup
 * (killerConstraints.COMBINATIONS). Intersecting it with the classic row/column/box mask usually
 * collapses a cell to one or two candidates immediately — a 17-in-two cage is {8,9} before a
 * single digit is placed.
 *
 * Nothing here touches the classic solvers; Killer is a separate path.
 */

import { assertGrid, type CellValue, type Grid } from '../grid';
import { ALL_DIGITS_MASK, BOX_OF, COL_OF, ROW_OF, digitOfBit, popcount } from '../bitboard';
import type { Rng } from '../rng';
import { cageCandidateMask, type KillerCages } from './killerConstraints';

type KillerMasks = {
  values: Int32Array;
  rows: Int32Array;
  cols: Int32Array;
  boxes: Int32Array;
  /** Per cage: digits already placed. */
  cageUsed: Int32Array;
  /** Per cage: target minus what is already placed. */
  cageRemaining: Int32Array;
  /** Per cage: how many of its cells are still empty. */
  cageEmpty: Int32Array;
  /** Cage index per cell. */
  cageOf: Int32Array;
};

function buildMasks(
  gridIn: ReadonlyArray<number>,
  cages: KillerCages,
  cageOf: ReadonlyArray<number>,
): KillerMasks | null {
  const m: KillerMasks = {
    values: Int32Array.from(gridIn),
    rows: new Int32Array(9),
    cols: new Int32Array(9),
    boxes: new Int32Array(9),
    cageUsed: new Int32Array(cages.length),
    cageRemaining: Int32Array.from(cages.map((c) => c.sum)),
    cageEmpty: Int32Array.from(cages.map((c) => c.cells.length)),
    cageOf: Int32Array.from(cageOf),
  };

  for (let i = 0; i < 81; i++) {
    const v = m.values[i]!;
    if (v === 0) continue;
    const bit = 1 << (v - 1);
    const r = ROW_OF[i]!;
    const c = COL_OF[i]!;
    const b = BOX_OF[i]!;
    if ((m.rows[r]! & bit) !== 0 || (m.cols[c]! & bit) !== 0 || (m.boxes[b]! & bit) !== 0) {
      return null;
    }
    m.rows[r]! |= bit;
    m.cols[c]! |= bit;
    m.boxes[b]! |= bit;

    const ci = m.cageOf[i]!;
    if (ci >= 0) {
      // A repeated digit inside a cage is invalid even with no house in common.
      if ((m.cageUsed[ci]! & bit) !== 0) return null;
      m.cageUsed[ci]! |= bit;
      m.cageRemaining[ci]! -= v;
      m.cageEmpty[ci]! -= 1;
      if (m.cageRemaining[ci]! < 0) return null;
    }
  }

  // Every cage must still be completable from the givens alone.
  for (let ci = 0; ci < cages.length; ci++) {
    const empty = m.cageEmpty[ci]!;
    const remaining = m.cageRemaining[ci]!;
    if (empty === 0) {
      if (remaining !== 0) return null;
    } else if (cageCandidateMask(empty, remaining, m.cageUsed[ci]!) === 0) {
      return null;
    }
  }

  return m;
}

function candidateMask(m: KillerMasks, i: number): number {
  const used = m.rows[ROW_OF[i]!]! | m.cols[COL_OF[i]!]! | m.boxes[BOX_OF[i]!]!;
  let mask = ALL_DIGITS_MASK & ~used;
  const ci = m.cageOf[i]!;
  if (ci >= 0) {
    mask &= cageCandidateMask(m.cageEmpty[ci]!, m.cageRemaining[ci]!, m.cageUsed[ci]!);
  }
  return mask;
}

function placeBit(m: KillerMasks, i: number, bit: number): void {
  const v = digitOfBit(bit);
  m.values[i] = v;
  m.rows[ROW_OF[i]!]! |= bit;
  m.cols[COL_OF[i]!]! |= bit;
  m.boxes[BOX_OF[i]!]! |= bit;
  const ci = m.cageOf[i]!;
  if (ci >= 0) {
    m.cageUsed[ci]! |= bit;
    m.cageRemaining[ci]! -= v;
    m.cageEmpty[ci]! -= 1;
  }
}

function unplaceBit(m: KillerMasks, i: number, bit: number): void {
  const v = digitOfBit(bit);
  m.values[i] = 0;
  m.rows[ROW_OF[i]!]! ^= bit;
  m.cols[COL_OF[i]!]! ^= bit;
  m.boxes[BOX_OF[i]!]! ^= bit;
  const ci = m.cageOf[i]!;
  if (ci >= 0) {
    m.cageUsed[ci]! ^= bit;
    m.cageRemaining[ci]! += v;
    m.cageEmpty[ci]! += 1;
  }
}

/**
 * Picks the empty cell with the fewest candidates.
 * Returns -1 when the grid is full, -2 when some empty cell has no candidates.
 */
function pickBest(m: KillerMasks): { idx: number; mask: number } {
  let best = -1;
  let bestMask = 0;
  let bestCount = 10;

  for (let i = 0; i < 81; i++) {
    if (m.values[i]! !== 0) continue;
    const mask = candidateMask(m, i);
    if (mask === 0) return { idx: -2, mask: 0 };
    const n = popcount(mask);
    if (n < bestCount) {
      best = i;
      bestMask = mask;
      bestCount = n;
      if (n === 1) break;
    }
  }

  return { idx: best, mask: bestMask };
}

/**
 * Counts Killer solutions up to 2 (0, 1, or 2 meaning "2 or more"). Deterministic.
 * This is the uniqueness oracle for the variant.
 *
 * `nodeCap` bounds the search so a pathological layout cannot hang the generator; hitting it
 * returns `'unknown'` rather than a wrong answer, and the generator treats that exactly as it
 * treats "not unique" — it throws the layout away. Silently reporting 1 on a truncated search
 * would ship an ambiguous puzzle, which is the one thing that must never happen.
 */
export function countKillerSolutionsUpTo2(
  gridIn: ReadonlyArray<number>,
  cages: KillerCages,
  cageOf: ReadonlyArray<number>,
  nodeCap = 2_000_000,
): 0 | 1 | 2 | 'unknown' {
  assertGrid(gridIn);
  const m = buildMasks(gridIn, cages, cageOf);
  if (m === null) return 0;

  let count = 0;
  let nodes = 0;
  let exhausted = false;

  const recurse = (): void => {
    if (++nodes > nodeCap) {
      exhausted = true;
      return;
    }
    const { idx, mask: bestMask } = pickBest(m);
    if (idx === -2) return;
    if (idx === -1) {
      count = count === 0 ? 1 : 2;
      return;
    }

    let mask = bestMask;
    while (mask !== 0) {
      const bit = mask & -mask;
      mask ^= bit;

      placeBit(m, idx, bit);
      recurse();
      unplaceBit(m, idx, bit);

      if (count >= 2 || exhausted) return;
    }
  };

  recurse();
  if (exhausted && count < 2) return 'unknown';
  if (count <= 0) return 0;
  if (count === 1) return 1;
  return 2;
}

export type KillerSolveResult =
  | { ok: true; solution: Grid }
  | { ok: false; reason: 'invalid' | 'no-solution' };

/** Solves a Killer grid. Deterministic — first solution in the solver's fixed search order. */
export function solveKiller(
  gridIn: ReadonlyArray<number>,
  cages: KillerCages,
  cageOf: ReadonlyArray<number>,
): KillerSolveResult {
  assertGrid(gridIn);
  const m = buildMasks(gridIn, cages, cageOf);
  if (m === null) return { ok: false, reason: 'invalid' };

  const recurse = (): boolean => {
    const { idx, mask: bestMask } = pickBest(m);
    if (idx === -2) return false;
    if (idx === -1) return true;

    let mask = bestMask;
    while (mask !== 0) {
      const bit = mask & -mask;
      mask ^= bit;
      placeBit(m, idx, bit);
      if (recurse()) return true;
      unplaceBit(m, idx, bit);
    }
    return false;
  };

  if (!recurse()) return { ok: false, reason: 'no-solution' };

  const out = Array.from(m.values) as CellValue[];
  assertGrid(out);
  return { ok: true, solution: out };
}

/**
 * Partitions the board into connected cages of at most `maxSize`, respecting the one rule a cage
 * layout must obey against a given solution: a cage may never contain the same digit twice.
 *
 * Growth rather than templates: pick an unassigned seed, then repeatedly absorb a random
 * orthogonal neighbour whose digit the cage does not already hold. That keeps every cage connected
 * by construction and every cage repeat-free by construction, so the only property left for the
 * generator to test is uniqueness.
 *
 * Deterministic for a given `Rng`.
 */
export function partitionIntoCages(
  solution: ReadonlyArray<number>,
  rng: Rng,
  maxSize: number,
  minSize = 1,
): number[][] {
  const cageOf = Array.from({ length: 81 }, () => -1);
  const groups: number[][] = [];

  for (const seed of rng.shuffle(Array.from({ length: 81 }, (_, i) => i))) {
    if (cageOf[seed] !== -1) continue;

    const group = [seed];
    const digits = new Set<number>([solution[seed]!]);
    cageOf[seed] = groups.length;

    // Target size for this cage, drawn from [minSize, maxSize].
    //
    // `minSize` is what keeps one-cell cages rare on the harder tiers. Drawing uniformly from
    // 1..maxSize would make roughly one cage in `maxSize` a singleton BY CONSTRUCTION — about ten
    // of them on a size-4 board — and a singleton is a free given, so the hard tiers could never
    // be built at all. Cages below `minSize` can still appear, but only where the board forces it:
    // a cell whose every neighbour is already taken or already holds its digit.
    const lo = Math.max(1, Math.min(minSize, maxSize));
    const target = lo + rng.int(0, Math.max(0, maxSize - lo));

    while (group.length < target) {
      // Every unassigned orthogonal neighbour of the cage whose digit is not already inside it.
      const options: number[] = [];
      for (const cell of group) {
        const r = Math.floor(cell / 9);
        const c = cell % 9;
        const neighbours: number[] = [];
        if (r > 0) neighbours.push(cell - 9);
        if (r < 8) neighbours.push(cell + 9);
        if (c > 0) neighbours.push(cell - 1);
        if (c < 8) neighbours.push(cell + 1);
        for (const n of neighbours) {
          if (cageOf[n] !== -1) continue;
          if (digits.has(solution[n]!)) continue;
          options.push(n);
        }
      }
      if (options.length === 0) break;
      const pick = options[rng.int(0, options.length - 1)]!;
      cageOf[pick] = groups.length;
      digits.add(solution[pick]!);
      group.push(pick);
    }

    groups.push(group);
  }

  return groups.map((g) => g.sort((a, b) => a - b));
}
