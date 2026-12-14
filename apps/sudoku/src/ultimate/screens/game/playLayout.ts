// Budget the real space used by the controls. Scaling the whole screen would shrink touch
// targets, and changing the geometry when a hint appears would move the puzzle under a finger.
export function playLayout(width: number, height: number, gridSizePct = 100, compact = false) {
  const sideBySide = width >= 900 || (width >= 480 && width > height);
  const desktop = sideBySide && width >= 900 && height >= 600;
  const short = height < 740 && !desktop;
  const tiny = height < 640 && !sideBySide;
  const padding = sideBySide && short ? 6 : width >= 768 ? 20 : 12;
  const usableWidth = width - padding * 2;
  // Spread spare portrait space across the controls only after reserving a
  // square board. A slightly taller phone should never get a smaller puzzle.
  const spare = height - Math.min(usableWidth, 560) - 326;
  const room = sideBySide ? (short ? 0 : 1) : tiny ? 0 : Math.min(1, Math.max(0, spare / 124));
  const grow = (min: number, max: number) => min + Math.floor((max - min) * room);
  const header = desktop ? 96 : tiny || (sideBySide && short) ? 48 : grow(52, 80);
  const bottom = tiny || (sideBySide && short) ? 6 : grow(8, 24);
  const available = height - header - bottom;
  const gap = sideBySide ? (desktop ? 48 : 14) : 0;
  const tools = desktop ? 68 : grow(46, 58);
  const toolGap = desktop ? 20 : grow(4, 14);
  const prompt = height < 320 ? 58 : desktop ? 128 : grow(76, 96);
  const keyGap = compact ? 3 : desktop ? 10 : grow(4, 8);
  // A single row is opt-in. On a short phone, centring four keys below five
  // keeps both the full-size puzzle and nine useful touch targets.
  const columns = compact ? 9 : tiny || (sideBySide && height < 320) ? 5 : 3;
  const rows = Math.ceil(9 / columns);
  const keyHeight = compact ? grow(44, 52) : desktop ? 72 : grow(44, 54);
  const controls = prompt + tools + toolGap + rows * keyHeight + (rows - 1) * keyGap;
  const panel = sideBySide
    ? Math.min(usableWidth - gap - 190, desktop ? 378 : 340, Math.max(268, usableWidth - available - gap, Math.floor(width * 0.34)))
    : Math.min(usableWidth, 560);
  const limit = Math.min(usableWidth - (sideBySide ? panel + gap : 0), available - (sideBySide ? 0 : controls));
  const board = Math.max(190, Math.floor(Math.min(limit, Math.min(limit, sideBySide ? 624 : 560) * gridSizePct / 100, 872)));
  return {
    header, bottom, padding, sideBySide, gap, board, tools, prompt, toolGap, single: compact, columns, keyHeight, keyGap,
    cell: (board - 8) / 9,
    width: sideBySide ? board + gap + panel : Math.max(board, panel),
    panel,
    height: sideBySide ? Math.max(board, controls) : board + controls,
  };
}

/** Only celebrate a newly completed group. No hidden solution check in the feedback:
 * a legal full group means it contains 1–9, even in modes that defer mistake checking. */
export function completedGroup(before: ArrayLike<number>, after: ArrayLike<number>, cell: number | null) {
  if (cell == null || before[cell] || !after[cell]) return null;
  const row = Math.floor(cell / 9);
  const col = cell % 9;
  const box = Math.floor(row / 3) * 27 + Math.floor(col / 3) * 3;
  const full = (index: (i: number) => number) => {
    const digits = new Set(Array.from({ length: 9 }, (_, i) => after[index(i)]));
    return !digits.has(0) && digits.size === 9;
  };
  if (full((i) => row * 9 + i)) return 'Row complete';
  if (full((i) => i * 9 + col)) return 'Column complete';
  if (full((i) => box + Math.floor(i / 3) * 9 + i % 3)) return 'Box complete';
  return null;
}
