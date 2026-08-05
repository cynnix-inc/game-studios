/**
 * Shared bitmask helpers for the fast solver and the technique/rating solver.
 *
 * These are performance primitives only — they encode exactly the same Sudoku
 * rules as `grid.ts` / `solver.ts`, just with 9-bit candidate masks and
 * precomputed unit/peer tables instead of rescanning all 81 cells per query.
 */

export const ALL_DIGITS_MASK = 0x1ff;

export const ROW_OF: readonly number[] = Array.from({ length: 81 }, (_, i) => Math.floor(i / 9));
export const COL_OF: readonly number[] = Array.from({ length: 81 }, (_, i) => i % 9);
export const BOX_OF: readonly number[] = Array.from(
  { length: 81 },
  (_, i) => Math.floor(Math.floor(i / 9) / 3) * 3 + Math.floor((i % 9) / 3),
);

export const ROW_CELLS: readonly (readonly number[])[] = Array.from({ length: 9 }, (_, r) =>
  Array.from({ length: 9 }, (_, c) => r * 9 + c),
);

export const COL_CELLS: readonly (readonly number[])[] = Array.from({ length: 9 }, (_, c) =>
  Array.from({ length: 9 }, (_, r) => r * 9 + c),
);

export const BOX_CELLS: readonly (readonly number[])[] = Array.from({ length: 9 }, (_, b) => {
  const br = Math.floor(b / 3) * 3;
  const bc = (b % 3) * 3;
  const out: number[] = [];
  for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) out.push((br + dr) * 9 + (bc + dc));
  return out;
});

export type UnitKind = 'row' | 'col' | 'box';

export type Unit = {
  kind: UnitKind;
  index: number;
  cells: readonly number[];
};

/**
 * The 27 units in the contract's deterministic scan order: rows 0..8, then
 * columns 0..8, then boxes 0..8 (contract section 7 tie-break rule).
 */
export const UNITS: readonly Unit[] = [
  ...ROW_CELLS.map((cells, index) => ({ kind: 'row' as const, index, cells })),
  ...COL_CELLS.map((cells, index) => ({ kind: 'col' as const, index, cells })),
  ...BOX_CELLS.map((cells, index) => ({ kind: 'box' as const, index, cells })),
];

/** The 20 peers (same row, column or box) of each cell. */
export const PEERS: readonly (readonly number[])[] = Array.from({ length: 81 }, (_, i) => {
  const set = new Set<number>();
  for (const j of ROW_CELLS[ROW_OF[i]!]!) set.add(j);
  for (const j of COL_CELLS[COL_OF[i]!]!) set.add(j);
  for (const j of BOX_CELLS[BOX_OF[i]!]!) set.add(j);
  set.delete(i);
  return Array.from(set).sort((a, b) => a - b);
});

export function bitOfDigit(digit: number): number {
  return 1 << (digit - 1);
}

export function digitOfBit(bit: number): number {
  return 32 - Math.clz32(bit);
}

export function popcount(x: number): number {
  let v = x - ((x >> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >> 2) & 0x33333333);
  v = (v + (v >> 4)) & 0x0f0f0f0f;
  return (v * 0x01010101) >> 24;
}

/** Digits present in a mask, ascending. */
export function digitsOfMask(mask: number): number[] {
  const out: number[] = [];
  let m = mask;
  while (m !== 0) {
    const bit = m & -m;
    m ^= bit;
    out.push(digitOfBit(bit));
  }
  return out;
}
