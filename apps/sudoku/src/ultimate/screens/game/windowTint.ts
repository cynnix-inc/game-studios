/**
 * How strongly to shade the four Windoku windows, per theme.
 *
 * Windoku's extra regions are rendered as a subtle persistent cell shading — for REGIONS this IS
 * the market convention (researched for the Sudoku X redesign: the same tools that draw diagonals
 * as lines shade their windoku windows as filled cells, because a 3x3 area has no single line to
 * draw). So unlike the diagonals, the shading lives in the cell-background channel, and it has to
 * be calibrated: a rule of the board must be visible, yet stay quieter than selection, peer and
 * conflict highlighting — static scenery that shouts louder than the thing the player just tapped
 * is worse than no marking at all.
 *
 * A FIXED opacity cannot do this. This is the lesson the (since retired) Sudoku X diagonal tint
 * learned the hard way: the same alpha over the near-white cells of the light theme produces a far
 * bigger perceptual step than over the near-black cells of Midnight Focus — measured, a flat 0.16
 * gave a 1.09x luminance step on the default theme but 1.22x on light, which out-shouted light's
 * own selection highlight (1.18x). So instead of picking an alpha, this module picks the alpha
 * that lands a chosen CONTRAST STEP, and lets each theme's numbers fall out of that. The result is
 * a tint that reads the same amount of "quiet" everywhere.
 *
 * ONE flat shade, on ONE ground (owner decision 2026-08-07, after the shipped version proved
 * muddy in play). The first Windoku release blended a translucent tint over whatever colour a
 * cell already had — the checkerboard's two grounds AND every interactive highlight — which
 * multiplied into eight-plus meaningless greys. Now the board's background channel carries game
 * state only, and structure is flat: every cell rests on `board.cell` (the checkerboard was
 * removed board-wide on 2026-08-10; the box lines carry the 3×3s), the shading is computed against
 * that single ground, it is painted only on cells showing NO state look (any highlight replaces it
 * outright, the way conflicts always did), and the window's shape is carried through highlight
 * sweeps by a perimeter outline (see `windowEdgeFlags` in variantRules.ts).
 */

/**
 * Contrast step (WCAG ratio) a window cell should sit at above its own background — the CEILING.
 *
 * The step actually used is `min` of this and the theme's own peer-highlight step (see
 * `windowTintTargetRatio`). The diagonal tint only had to stay quiet on nine cells; the windows
 * shade thirty-six — nearly half the board — so "at or below the peer highlight" is enforced by
 * construction rather than hoped for per theme. Measured that clamp only bites on the dark
 * theme (peer step 1.065 < 1.08); the other three keep the full 1.08.
 */
export const WINDOW_TARGET_RATIO = 1.08;

/**
 * A floor so the shade can never round away to nothing. It was 0.04 until decision D1 (15 Dec 2026)
 * made the box lines (the tint colour) much lighter in the dark themes: they now reach their target
 * step at about 0.03, and a 0.04 floor would push the shade past the peer highlight.
 */
const MIN_OPACITY = 0.02;
const MAX_OPACITY = 0.34;

/** Parses `#RGB` / `#RRGGBB`. Returns null for anything else (including rgba() strings). */
export function parseHexColor(input: string): [number, number, number] | null {
  if (typeof input !== 'string') return null;
  const raw = input.trim().replace(/^#/, '');
  if (raw.length === 3) {
    const [r, g, b] = raw.split('').map((c) => parseInt(c + c, 16));
    return [r, g, b].some((n) => Number.isNaN(n)) ? null : [r!, g!, b!];
  }
  if (raw.length !== 6) return null;
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  return [r, g, b].some((n) => Number.isNaN(n)) ? null : [r, g, b];
}

/** WCAG relative luminance. */
export function relativeLuminance(rgb: readonly [number, number, number]): number {
  const [r, g, b] = rgb.map((c) => {
    const s = Math.max(0, Math.min(255, c)) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours. Always >= 1. */
export function contrastRatio(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function composite(
  bg: readonly [number, number, number],
  fg: readonly [number, number, number],
  alpha: number,
): [number, number, number] {
  return [
    bg[0] * (1 - alpha) + fg[0] * alpha,
    bg[1] * (1 - alpha) + fg[1] * alpha,
    bg[2] * (1 - alpha) + fg[2] * alpha,
  ];
}

/**
 * The opacity at which `tint` over `background` reaches `targetRatio` of contrast.
 *
 * Binary search rather than algebra: luminance is non-linear (the sRGB gamma curve), so there is no
 * tidy closed form, and 24 iterations is exact to well under a rounding step.
 *
 * Falls back to a mid opacity when either colour is not parseable hex, so a theme that later
 * introduces an `rgba()` board token degrades to a visible tint instead of an invisible one.
 */
export function windowTintOpacity(
  background: string,
  tint: string,
  targetRatio: number = WINDOW_TARGET_RATIO,
): number {
  const bg = parseHexColor(background);
  const fg = parseHexColor(tint);
  if (!bg || !fg) return 0.16;

  // The tint can only move contrast so far; if even full opacity falls short, use all of it.
  if (contrastRatio(bg, fg) <= targetRatio) return MAX_OPACITY;

  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (contrastRatio(bg, composite(bg, fg, mid)) < targetRatio) lo = mid;
    else hi = mid;
  }

  // `lo` is the largest probed alpha whose step is still BELOW the target (hi overshoots it by up
  // to 2^-24). Returning the under-side makes "at or below the peer highlight" hold by
  // construction when the target is clamped to the peer step, instead of failing by a billionth.
  return Math.max(MIN_OPACITY, Math.min(MAX_OPACITY, lo));
}

/**
 * The contrast step this theme's window shading aims for: the ceiling, clamped to the theme's own
 * peer-highlight step so static scenery can never read louder than "these cells share a house with
 * your selection". Falls back to the ceiling when a token is not parseable hex (the same fail-soft
 * direction as `windowTintOpacity`).
 */
export function windowTintTargetRatio(board: { cell: string; peerCell: string }): number {
  const cell = parseHexColor(board.cell);
  const peer = parseHexColor(board.peerCell);
  if (!cell || !peer) return WINDOW_TARGET_RATIO;
  return Math.min(WINDOW_TARGET_RATIO, contrastRatio(cell, peer));
}

/**
 * The single opacity a board needs. Every cell sits on the same `board.cell` ground, so one
 * calibrated alpha produces one flat shade. Computed once per theme by the grid and handed down,
 * so the 81 cells only do a lookup.
 */
export function windowShadeOpacity(board: { cell: string; boxSeparator: string; peerCell: string }): number {
  return windowTintOpacity(board.cell, board.boxSeparator, windowTintTargetRatio(board));
}
