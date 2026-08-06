import { makeThemes } from '../../../theme/makeTheme';

import {
  WINDOW_TARGET_RATIO,
  contrastRatio,
  parseHexColor,
  relativeLuminance,
  windowTintOpacities,
  windowTintOpacity,
  windowTintTargetRatio,
} from './windowTint';
import { shouldTintWindow } from './variantRules';

const THEME_NAMES = ['default', 'light', 'dark', 'grayscale'] as const;

/** The contrast step the window tint actually produces on a given theme ground. */
function windowStep(themeName: (typeof THEME_NAMES)[number], ground: 'cell' | 'cellAlt'): number {
  const board = makeThemes[themeName].board;
  const bg = parseHexColor(board[ground])!;
  const tint = parseHexColor(board.boxSeparator)!;
  const alphas = windowTintOpacities(board);
  const alpha = ground === 'cell' ? alphas.onCell : alphas.onCellAlt;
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

describe('the window shading is visible in every theme, on both checkerboard grounds', () => {
  it.each(THEME_NAMES)('%s: a window cell is distinguishable from a plain one', (themeName) => {
    const target = windowTintTargetRatio(makeThemes[themeName].board);
    for (const ground of ['cell', 'cellAlt'] as const) {
      const step = windowStep(themeName, ground);
      // Comfortably above "no visible difference", which is what a fixed alpha risks on dark boards.
      expect(step).toBeGreaterThan(1.05);
      expect(step).toBeCloseTo(target, 2);
    }
  });

  it.each(THEME_NAMES)('%s: the target is the ceiling unless the peer highlight is quieter', (themeName) => {
    const board = makeThemes[themeName].board;
    const peerStep = contrastRatio(parseHexColor(board.cell)!, parseHexColor(board.peerCell)!);
    expect(windowTintTargetRatio(board)).toBeCloseTo(Math.min(WINDOW_TARGET_RATIO, peerStep), 6);
  });

  it.each(THEME_NAMES)('%s: the two grounds land the SAME step, so a window reads as one region', (themeName) => {
    // Windows straddle the 3x3 blocks, so their cells sit on both checkerboard grounds. If each
    // ground did not get its own calibrated alpha, the window would render as two loudness stripes.
    expect(windowStep(themeName, 'cell')).toBeCloseTo(windowStep(themeName, 'cellAlt'), 2);
  });
});

describe('the window shading never fights the interactive highlighting', () => {
  it.each(THEME_NAMES)('%s: stays quieter than the selected-cell highlight', (themeName) => {
    const board = makeThemes[themeName].board;
    const selectionStep = contrastRatio(parseHexColor(board.cell)!, parseHexColor(board.selectedCell)!);
    // Selection is the thing the player just did; static scenery must not out-shout it. (This is
    // the check that caught the original flat-alpha diagonal tint reading LOUDER than selection on
    // the light theme.)
    for (const ground of ['cell', 'cellAlt'] as const) {
      expect(windowStep(themeName, ground)).toBeLessThan(selectionStep);
    }
  });

  it.each(THEME_NAMES)('%s: stays at or below the peer highlight', (themeName) => {
    const board = makeThemes[themeName].board;
    const peerStep = contrastRatio(parseHexColor(board.cell)!, parseHexColor(board.peerCell)!);
    for (const ground of ['cell', 'cellAlt'] as const) {
      expect(windowStep(themeName, ground)).toBeLessThanOrEqual(peerStep);
    }
  });

  it('is not painted at all on a conflicting cell', () => {
    // Deliberately NOT a contrast comparison against board.errorCell: the error look signals
    // through hue (a red ground, and a red digit for the player's own wrong entry), and in the
    // default and grayscale themes that red is almost the same LUMINANCE as a normal cell. So the
    // guarantee is structural rather than numeric — the tint is suppressed outright, and cannot
    // dilute the error state by any amount.
    for (const w of [0, 1, 2, 3]) {
      expect(shouldTintWindow(w, true)).toBe(false);
      expect(shouldTintWindow(w, false)).toBe(true);
    }
    // A cell outside every window is never tinted either way.
    expect(shouldTintWindow(-1, false)).toBe(false);
    expect(shouldTintWindow(-1, true)).toBe(false);
  });
});

describe('windowTintOpacity degrades safely', () => {
  it('falls back to a visible opacity when a token is not hex', () => {
    expect(windowTintOpacity('rgba(0,0,0,0.4)', '#ffffff')).toBe(0.16);
    expect(windowTintOpacity('#000000', 'not-a-colour')).toBe(0.16);
  });

  it('never returns a nonsensical opacity', () => {
    for (const themeName of THEME_NAMES) {
      const board = makeThemes[themeName].board;
      const { onCell, onCellAlt } = windowTintOpacities(board);
      for (const alpha of [onCell, onCellAlt]) {
        expect(alpha).toBeGreaterThan(0);
        expect(alpha).toBeLessThanOrEqual(0.34);
      }
    }
  });

  it('uses more of a low-contrast tint than a high-contrast one', () => {
    // A tint barely different from the background needs more opacity to reach the same step.
    const subtle = windowTintOpacity('#101010', '#202020');
    const strong = windowTintOpacity('#101010', '#ffffff');
    expect(subtle).toBeGreaterThan(strong);
  });
});
