/**
 * The Highlight setting (Off / Normal / High / Max) is a STRENGTH, not a switch.
 *
 * It used to be read as a boolean. The level was computed —
 *   `const contrastFactor = Math.max(0, Math.min(2, highlightContrast / 100));`
 * — and then only ever tested for `> 0`, so Normal, High and Max painted byte-identical colours.
 * That made the control a lie in the one situation it exists for: a player who could not see the
 * row/column highlight turned it up to Max, nothing changed, and the only remaining conclusion was
 * that their eyes were the problem. This module turns the level back into a magnitude.
 *
 * THE STEP IS MEASURED FROM `board.cell`, the board's single resting shade. Highlights are flat by
 * design: the peer and same-digit grounds REPLACE whatever a cell was showing, so a highlighted row
 * reads as one continuous band. (This mattered more when the board still shaded alternate 3×3
 * boxes — scaling from each cell's own ground would have left the band visibly striped. The
 * checkerboard was removed on 2026-08-10, so there is now only one ground to scale from, but
 * anchoring to the token rather than to the cell's current paint is still what keeps the band flat
 * over the Windoku shade.)
 *
 * At factor 1 (Normal) this returns the theme's own token unchanged, byte for byte, so every
 * theme's designed look is exactly preserved and only High and Max are new behaviour.
 */

import { contrastRatio, parseHexColor } from './windowTint';

/** Slider positions, as stored in settings: Off=0, Normal=100, High=150, Max=200. */
export const HIGHLIGHT_FACTOR_MAX = 2;

/**
 * The stored 0–200 setting as a multiplier on the highlight's distance from the resting cell.
 * Clamped to [0, 2]: the settings model already bounds the raw value, and a runaway factor would
 * push highlights past the point where digits stay legible on them.
 */
export function highlightFactor(highlightContrast: number): number {
  if (!Number.isFinite(highlightContrast)) return 1;
  return Math.max(0, Math.min(HIGHLIGHT_FACTOR_MAX, highlightContrast / 100));
}

function clampChannel(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function toHex(rgb: readonly [number, number, number]): string {
  return `#${rgb.map((c) => clampChannel(c).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * `highlight` moved `factor`× further from `cell`.
 *
 * Linear extrapolation per sRGB channel rather than in linear-light space: the point of the
 * control is "push it further in the direction the designer already chose", and channel-wise
 * extrapolation is monotonic, hue-stable and predictable at the clamp boundaries. Working in
 * linear light would make "2×" mean an exact doubling of the luminance step, but it also drags
 * saturated tokens off-hue as they approach the ceiling, which is a worse trade for a control a
 * player nudges by eye.
 *
 * Fails soft: a token that is not parseable hex (an `rgba()` string, say) is returned untouched,
 * so a future theme that introduces one degrades to today's fixed-strength behaviour rather than
 * to an invisible or black cell.
 */
export function scaleHighlight(cell: string, highlight: string, factor: number): string {
  if (factor === 1) return highlight;

  const base = parseHexColor(cell);
  const target = parseHexColor(highlight);
  if (!base || !target) return highlight;

  return toHex([
    base[0] + (target[0] - base[0]) * factor,
    base[1] + (target[1] - base[1]) * factor,
    base[2] + (target[2] - base[2]) * factor,
  ]);
}

/**
 * A digit must stay readable on a highlight no matter how far the setting is pushed.
 *
 * 4.5:1, the WCAG floor for ordinary text, at every setting: decision D1 (15 Dec 2026) holds every
 * digit and note to it on every ground. This was 3:1 (the large-text floor) until the same-number
 * ground became strong enough to reach it at High and Max; the row-and-column ground never did.
 */
export const DIGIT_FLOOR_ON_HIGHLIGHT = 4.5;

/**
 * `scaleHighlight`, but never past the point where a digit stops being readable on the result.
 *
 * Without this the control can defeat itself. Light mode's typed digits are the accent purple and
 * its same-digit highlight is the one purple GROUND, so turning the setting up drove a purple digit
 * onto an ever-more-purple field: 3.95:1 at Normal, 2.83:1 at Max — under even the large-text floor.
 * A setting whose whole purpose is "I cannot see this" must not be able to make things less legible.
 *
 * Binary search rather than algebra for the same reason as `windowTintOpacity`: the sRGB curve has
 * no tidy inverse. Never returns less than the designed token (factor 1) — if a theme's own values
 * are already tight, that is a palette problem to fix in the theme, not something to silently
 * undo here.
 */
function scaleWithinLegibility(
  cell: string,
  highlight: string,
  factor: number,
  digits: readonly string[],
): string {
  const candidate = scaleHighlight(cell, highlight, factor);
  const parsedDigits = digits.map(parseHexColor).filter((d): d is [number, number, number] => d !== null);
  if (factor <= 1 || parsedDigits.length === 0) return candidate;

  const readable = (colour: string) => {
    const ground = parseHexColor(colour);
    if (!ground) return true; // fail soft, exactly as scaleHighlight does
    return parsedDigits.every((digit) => contrastRatio(digit, ground) >= DIGIT_FLOOR_ON_HIGHLIGHT);
  };

  if (readable(candidate)) return candidate;

  let lo = 1; // the designed token, never undone
  let hi = factor;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (readable(scaleHighlight(cell, highlight, mid))) lo = mid;
    else hi = mid;
  }
  return scaleHighlight(cell, highlight, lo);
}

/**
 * The two scaled grounds a board needs, computed once per (theme, setting) by the grid and handed
 * down so the 81 cells only do a lookup — the same shape as `windowShadeOpacity`.
 *
 * The selected cell is deliberately absent: selection is not part of the Highlight assist (it
 * still shows when the setting is Off), so the slider must not move it.
 */
export function scaledHighlightColors(
  board: {
    cell: string;
    peerCell: string;
    sameDigitCell: string;
    digitGiven: string;
    digitUser: string;
    digitSame: string;
  },
  highlightContrast: number,
): { peerCell: string; sameDigitCell: string } {
  const factor = highlightFactor(highlightContrast);
  // Each ground is held to the digits actually drawn on it: givens and typed digits on the peer
  // ground, `digitSame` on the same-digit ground. A pencil note matching the digit in focus lights its
  // own ninth of the square in that same pair (D12), so it follows the setting with no colour of its own.
  return {
    peerCell: scaleWithinLegibility(board.cell, board.peerCell, factor, [board.digitGiven, board.digitUser]),
    sameDigitCell: scaleWithinLegibility(board.cell, board.sameDigitCell, factor, [board.digitSame]),
  };
}
