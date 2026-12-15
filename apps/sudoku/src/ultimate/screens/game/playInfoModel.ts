/** "Row 1 · Column 7" for a square index. */
export function squareName(cell: number): string {
  return 'Row ' + (Math.floor(cell / 9) + 1) + ' · Column ' + (cell % 9 + 1);
}

/** What the PlayInfo readout says about the selected square (design system PlayInfo). */
export function squareContents(args: {
  selectedIndex: number | null;
  puzzle: ArrayLike<number>;
  givensMask: ArrayLike<boolean>;
}): { where: string; what: string | null } {
  const { selectedIndex, puzzle, givensMask } = args;
  if (selectedIndex == null) return { where: 'No square selected', what: null };
  const digit = puzzle[selectedIndex] ?? 0;
  const what = givensMask[selectedIndex] ? 'Given' : digit ? digit + ' · Your entry' : 'Empty';
  return { where: squareName(selectedIndex), what };
}
