import { makeThemes } from '../../../theme/makeTheme';

import {
  DIAGONAL_BOTH_TARGET_RATIO,
  DIAGONAL_TARGET_RATIO,
  contrastRatio,
  diagonalTintOpacity,
  parseHexColor,
  relativeLuminance,
} from './diagonalTint';
import { shouldTintDiagonal } from './variantRules';

const THEME_NAMES = ['default', 'light', 'dark', 'grayscale'] as const;

/** The contrast step the diagonal tint actually produces on a given theme's board. */
function diagonalStep(themeName: (typeof THEME_NAMES)[number], target: number): number {
  const board = makeThemes[themeName].board;
  const bg = parseHexColor(board.cell)!;
  const tint = parseHexColor(board.boxSeparator)!;
  const alpha = diagonalTintOpacity(board.cell, board.boxSeparator, target);
  const composited: [number, number, number] = [
    bg[0] * (1 - alpha) + tint[0] * alpha,
    bg[1] * (1 - alpha) + tint[1] * alpha,
    bg[2] * (1 - alpha) + tint[2] * alpha,
  ];
  return contrastRatio(bg, composited);
}

describe('colour helpers', () => {
  it('parses both hex forms and rejects anything else', () => {
    expect(parseHexColor('#ffffff')).toEqual([255, 255, 255]);
    expect(parseHexColor('000000')).toEqual([0, 0, 0]);
    expect(parseHexColor('#f00')).toEqual([255, 0, 0]);
    expect(parseHexColor('rgba(0,0,0,0.5)')).toBeNull();
    expect(parseHexColor('nonsense')).toBeNull();
    expect(parseHexColor('')).toBeNull();
  });

  it('computes luminance and contrast to the WCAG definition', () => {
    expect(relativeLuminance([0, 0, 0])).toBeCloseTo(0, 5);
    expect(relativeLuminance([255, 255, 255])).toBeCloseTo(1, 5);
    // Black on white is the canonical 21:1.
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 3);
    expect(contrastRatio([120, 120, 120], [120, 120, 120])).toBeCloseTo(1, 6);
  });
});

describe('the diagonal tint is visible in every theme', () => {
  it.each(THEME_NAMES)('%s: a diagonal cell is distinguishable from a plain one', (themeName) => {
    const step = diagonalStep(themeName, DIAGONAL_TARGET_RATIO);
    // Comfortably above "no visible difference", which is what a fixed alpha risked on dark boards.
    expect(step).toBeGreaterThan(1.05);
    expect(step).toBeCloseTo(DIAGONAL_TARGET_RATIO, 2);
  });

  it.each(THEME_NAMES)('%s: the centre cell reads as more constrained than a single diagonal', (themeName) => {
    const single = diagonalStep(themeName, DIAGONAL_TARGET_RATIO);
    const both = diagonalStep(themeName, DIAGONAL_BOTH_TARGET_RATIO);
    expect(both).toBeGreaterThan(single);
  });
});

describe('the diagonal tint never fights the interactive highlighting', () => {
  it.each(THEME_NAMES)('%s: stays quieter than the selected-cell highlight', (themeName) => {
    const board = makeThemes[themeName].board;
    const selectionStep = contrastRatio(parseHexColor(board.cell)!, parseHexColor(board.selectedCell)!);
    // Selection is the thing the player just did; static scenery must not out-shout it.
    // This is the check that caught a flat 0.16 opacity reading LOUDER than selection on the
    // light theme (1.22x tint vs 1.18x selection).
    expect(diagonalStep(themeName, DIAGONAL_BOTH_TARGET_RATIO)).toBeLessThan(selectionStep);
  });

  it.each(THEME_NAMES)('%s: a single-diagonal cell stays at or below the peer highlight', (themeName) => {
    const board = makeThemes[themeName].board;
    const peerStep = contrastRatio(parseHexColor(board.cell)!, parseHexColor(board.peerCell)!);
    expect(diagonalStep(themeName, DIAGONAL_TARGET_RATIO)).toBeLessThanOrEqual(peerStep * 1.02);
  });

  it('is not painted at all on a conflicting cell', () => {
    // Deliberately NOT a contrast comparison against board.errorCell: the error look signals
    // through hue (a red ground, and a red digit for the player's own wrong entry), and in the
    // default and grayscale themes that red is almost the same LUMINANCE as a normal cell. So the
    // guarantee is structural rather than numeric — the tint is suppressed outright, and cannot
    // dilute the error state by any amount.
    expect(shouldTintDiagonal('main', true)).toBe(false);
    expect(shouldTintDiagonal('anti', true)).toBe(false);
    expect(shouldTintDiagonal('both', true)).toBe(false);

    expect(shouldTintDiagonal('main', false)).toBe(true);
    expect(shouldTintDiagonal('both', false)).toBe(true);
    // A classic cell is never tinted either way.
    expect(shouldTintDiagonal('none', false)).toBe(false);
    expect(shouldTintDiagonal('none', true)).toBe(false);
  });
});

describe('diagonalTintOpacity degrades safely', () => {
  it('falls back to a visible opacity when a token is not hex', () => {
    expect(diagonalTintOpacity('rgba(0,0,0,0.4)', '#ffffff')).toBe(0.16);
    expect(diagonalTintOpacity('#000000', 'not-a-colour')).toBe(0.16);
  });

  it('never returns a nonsensical opacity', () => {
    for (const themeName of THEME_NAMES) {
      const board = makeThemes[themeName].board;
      for (const target of [DIAGONAL_TARGET_RATIO, DIAGONAL_BOTH_TARGET_RATIO]) {
        const alpha = diagonalTintOpacity(board.cell, board.boxSeparator, target);
        expect(alpha).toBeGreaterThan(0);
        expect(alpha).toBeLessThanOrEqual(0.34);
      }
    }
  });

  it('uses more of a low-contrast tint than a high-contrast one', () => {
    // A tint barely different from the background needs more opacity to reach the same step.
    const subtle = diagonalTintOpacity('#101010', '#202020');
    const strong = diagonalTintOpacity('#101010', '#ffffff');
    expect(subtle).toBeGreaterThan(strong);
  });
});
