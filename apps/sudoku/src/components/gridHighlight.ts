import type { Grid } from '@cynnix-studios/sudoku-core';

export type GridHighlights = {
  row: ReadonlySet<number>;
  col: ReadonlySet<number>;
  box: ReadonlySet<number>;
  sameValue: ReadonlySet<number>;
  /** The digit in focus (Lock mode's, else the selected square's), or null. Its pencil notes light up too. */
  digit: number | null;
};

export function computeGridHighlights(args: {
  puzzle: Grid;
  selectedIndex: number | null;
  /**
   * Lock mode's chosen digit. When set, it decides which squares light up as "same digit", with
   * or without a selected square: picking 3 on the keypad lights every 3 on the board. Null or
   * absent falls back to the selected square's digit. Row, column and box always follow the
   * selection.
   */
  focusDigit?: number | null;
}): GridHighlights {
  const sel = args.selectedIndex;
  const row = new Set<number>();
  const col = new Set<number>();
  const box = new Set<number>();
  if (sel != null) {
    const r = Math.floor(sel / 9);
    const c = sel % 9;
    const boxR0 = Math.floor(r / 3) * 3;
    const boxC0 = Math.floor(c / 3) * 3;
    for (let i = 0; i < 81; i++) {
      if (Math.floor(i / 9) === r) row.add(i);
      if (i % 9 === c) col.add(i);
      const ir = Math.floor(i / 9);
      const ic = i % 9;
      if (ir >= boxR0 && ir < boxR0 + 3 && ic >= boxC0 && ic < boxC0 + 3) box.add(i);
    }
  }

  const v = args.focusDigit ?? (sel != null ? args.puzzle[sel] : null);
  const digit = typeof v === 'number' && v >= 1 && v <= 9 ? v : null;
  const sameValue = new Set<number>();
  if (digit != null) {
    for (let i = 0; i < 81; i++) {
      if (args.puzzle[i] === digit) sameValue.add(i);
    }
  }

  return { row, col, box, sameValue, digit };
}


