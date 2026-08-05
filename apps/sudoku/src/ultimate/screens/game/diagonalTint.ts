/**
 * How strongly to tint the Sudoku X diagonals, per theme.
 *
 * The diagonals are a rule, so they have to be visible. They are also background structure, so they
 * must stay quieter than selection, peer and conflict highlighting — a board where the static
 * scenery shouts louder than the thing you just tapped is worse than no marking at all.
 *
 * A FIXED opacity cannot do this. The same alpha over the near-white cells of the light theme
 * produces a far bigger perceptual step than over the near-black cells of Midnight Focus: measured,
 * a flat 0.16 gives a 1.09x luminance step on the default theme but 1.22x on light — which is
 * stronger than light's own selection highlight (1.18x). So instead of picking an alpha, this
 * module picks the alpha that lands a chosen CONTRAST STEP, and lets each theme's numbers fall out
 * of that. The result is a tint that reads the same amount of "quiet" everywhere.
 */

/** Contrast step (WCAG ratio) a single-diagonal cell should sit at above its own background. */
export const DIAGONAL_TARGET_RATIO = 1.08;

/**
 * Step for the centre cell, which is on BOTH diagonals and is genuinely the most constrained
 * square on the board.
 */
export const DIAGONAL_BOTH_TARGET_RATIO = 1.14;

const MIN_OPACITY = 0.04;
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
export function diagonalTintOpacity(
  background: string,
  tint: string,
  targetRatio: number = DIAGONAL_TARGET_RATIO,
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

  return Math.max(MIN_OPACITY, Math.min(MAX_OPACITY, hi));
}
