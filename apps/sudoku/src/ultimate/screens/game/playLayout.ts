/** Screen gutter (design system layout): 12 under 360 wide, 16 on phones, 24 from 768. */
function gutter(width: number) {
  return width < 360 ? 12 : width >= 768 ? 24 : 16;
}

// Budget the real space used by the controls. Scaling the whole screen would shrink touch
// targets, and changing the geometry when a hint appears would move the puzzle under a finger.
//
// Design system (approved 15 Dec 2026): phone portrait stacks header, the whole board, the PlayInfo
// slot, the toolbar and the keys. From 900 wide and 700 tall ("desktop") the header joins one
// right-hand column 350-396 wide beside a board of up to 624, with a keyboard-shortcut line under
// the keys. Landscape phones keep the header on top and the tools beside the board.
export function playLayout(width: number, height: number, gridSizePct = 100, compact = false) {
  const sideBySide = width >= 900 || (width >= 480 && width > height);
  const desktop = sideBySide && width >= 900 && height >= 700;
  const short = height < 740 && !desktop;
  const tiny = height < 640 && !sideBySide;
  const padding = sideBySide && short ? 6 : gutter(width);
  const usableWidth = width - padding * 2;
  // Spread spare portrait space across the controls only after reserving a
  // square board. A slightly taller phone should never get a smaller puzzle.
  // 326 is the smallest control stack; 148 is everything the controls can grow by.
  const spare = height - Math.min(usableWidth, 560) - 326;
  const room = sideBySide ? (short ? 0 : 1) : tiny ? 0 : Math.min(1, Math.max(0, spare / 148));
  const grow = (min: number, max: number) => min + Math.floor((max - min) * room);
  // On desktop `header` is only the space above the board: the header itself sits in the column.
  const header = desktop ? 32 : tiny || (sideBySide && short) ? 48 : grow(52, 72);
  const bottom = desktop ? 32 : tiny || (sideBySide && short) ? 6 : grow(8, 24);
  const available = height - header - bottom;
  // Portrait: a small gap keeps the readout snug under the board.
  const gap = sideBySide ? (desktop ? 48 : 14) : grow(0, 12);
  const tools = grow(46, 56);
  // The PlayInfo slot is always as tall as the hint card (two 44px rows + 16) where there is room,
  // so the toolbar and keys never move when a hint opens or closes.
  const prompt = height < 320 ? 58 : desktop ? 104 : grow(76, 104);
  const slotGap = desktop ? 16 : grow(0, 14);
  const toolGap = desktop ? 16 : grow(4, 14);
  const keyGap = compact ? 3 : desktop ? 8 : grow(4, 8);
  // A single row is opt-in. On a short phone, centring four keys below five
  // keeps both the full-size puzzle and nine useful touch targets.
  const columns = compact ? 9 : tiny || (sideBySide && height < 320) ? 5 : 3;
  const rows = Math.ceil(9 / columns);
  // Desktop column extras: the header row (56) with 16 below it and a 1px rule, 16 before the
  // slot, and the shortcut line (16 + 18) under the keys.
  const headerBlock = desktop ? 89 : 0;
  const shortcuts = desktop ? 34 : 0;
  const panel = desktop
    ? (usableWidth - gap - 396 >= 360 ? 396 : 350)
    : sideBySide
      ? Math.min(usableWidth - gap - 190, 340, Math.max(268, usableWidth - available - gap, Math.floor(width * 0.34)))
      : Math.min(usableWidth, 560);
  const fixed = headerBlock + prompt + slotGap + tools + toolGap + (rows - 1) * keyGap + shortcuts;
  const phoneKey = compact ? grow(44, 52) : grow(44, 54);
  const phoneControls = fixed + rows * phoneKey;
  const limit = desktop
    ? Math.min(usableWidth - panel - gap, available)
    : Math.min(usableWidth - (sideBySide ? panel + gap : 0), available - (sideBySide ? 0 : phoneControls + gap));
  const board = Math.max(190, Math.floor(Math.min(limit, Math.min(limit, sideBySide ? 624 : 560) * gridSizePct / 100, 872)));
  // Desktop keys are 72 tall, giving way (never below 54) when the board is shorter than the column.
  const keyHeight = desktop && !compact
    ? Math.max(54, Math.min(72, Math.floor((board - fixed) / rows)))
    : phoneKey;
  const controls = fixed + rows * keyHeight;
  return {
    header, bottom, padding, sideBySide, gap, board, tools, prompt, slotGap, toolGap, single: compact, columns,
    keyHeight, keyGap,
    /** Desktop: the header, PlayInfo, tools, keys and shortcut line share the right-hand column. */
    headerInPanel: desktop,
    cell: (board - 8) / 9,
    width: sideBySide ? board + gap + panel : Math.max(board, panel),
    panel,
    height: sideBySide ? Math.max(board, controls) : board + gap + controls,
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
