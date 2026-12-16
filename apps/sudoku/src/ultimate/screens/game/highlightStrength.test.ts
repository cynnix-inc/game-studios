import { makeThemes } from '../../../theme/makeTheme';

import {
  DIGIT_FLOOR_ON_HIGHLIGHT,
  HIGHLIGHT_FACTOR_MAX,
  highlightFactor,
  scaleHighlight,
  scaledHighlightColors,
} from './highlightStrength';
import { contrastRatio, parseHexColor, relativeLuminance } from './windowTint';

const THEME_NAMES = ['default', 'light', 'dark', 'grayscale'] as const;

/** Slider positions as the settings model stores them. */
const OFF = 0;
const NORMAL = 100;
const HIGH = 150;
const MAX = 200;

/**
 * The brightness step a highlight makes against a ground, as a fraction of that ground (Weber).
 *
 * NOT the WCAG contrast ratio. WCAG adds a +0.05 flare term that inflates apparent contrast at the
 * dark end, so it ranks a highlight on near-black above an equally-visible one on white — it is a
 * text-legibility measure being asked a question about large flat areas. Comparing themes with
 * very different grounds needs the plain ratio of brightnesses.
 */
function step(highlight: string, ground: string): number {
  const lh = relativeLuminance(parseHexColor(highlight)!);
  const lg = relativeLuminance(parseHexColor(ground)!);
  return Math.abs((lh - lg) / lg);
}

/**
 * The highlight's step against the board's single resting shade.
 *
 * There used to be two grounds (alternating 3×3 boxes were shaded a half-step darker) and this
 * took the weaker of the pair, because that was the one that decided legibility. The checkerboard
 * was removed on 2026-08-10, so there is one ground and one number.
 */
function stepOnBoard(themeName: (typeof THEME_NAMES)[number], highlight: string): number {
  return step(highlight, makeThemes[themeName].board.cell);
}

describe('highlightFactor', () => {
  it('maps the stored setting onto a multiplier', () => {
    expect(highlightFactor(OFF)).toBe(0);
    expect(highlightFactor(NORMAL)).toBe(1);
    expect(highlightFactor(HIGH)).toBe(1.5);
    expect(highlightFactor(MAX)).toBe(HIGHLIGHT_FACTOR_MAX);
  });

  it('clamps out-of-range and non-finite values instead of trusting them', () => {
    expect(highlightFactor(-50)).toBe(0);
    expect(highlightFactor(1000)).toBe(HIGHLIGHT_FACTOR_MAX);
    expect(highlightFactor(Number.NaN)).toBe(1);
    expect(highlightFactor(Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe('scaleHighlight', () => {
  it('returns the designed token untouched at Normal, in every theme', () => {
    for (const name of THEME_NAMES) {
      const board = makeThemes[name].board;
      const scaled = scaledHighlightColors(board, NORMAL);
      expect(scaled.peerCell).toBe(board.peerCell);
      expect(scaled.sameDigitCell).toBe(board.sameDigitCell);
    }
  });

  it('moves the highlight further from the cell as the setting rises', () => {
    for (const name of THEME_NAMES) {
      const board = makeThemes[name].board;
      const atNormal = stepOnBoard(name, scaledHighlightColors(board, NORMAL).peerCell);
      const atHigh = stepOnBoard(name, scaledHighlightColors(board, HIGH).peerCell);
      const atMax = stepOnBoard(name, scaledHighlightColors(board, MAX).peerCell);

      expect(atHigh).toBeGreaterThan(atNormal);
      expect(atMax).toBeGreaterThan(atHigh);
    }
  });

  it('scales from the cell token, so a highlighted row stays one flat band', () => {
    // Anchored to board.cell rather than to whatever a cell is currently painted, so the band does
    // not pick up the Windoku shade underneath it.
    for (const name of THEME_NAMES) {
      const board = makeThemes[name].board;
      const fromCell = scaleHighlight(board.cell, board.peerCell, 2);
      expect(scaledHighlightColors(board, MAX).peerCell).toBe(fromCell);
    }
  });

  it('interpolates to the midpoint at half strength', () => {
    expect(scaleHighlight('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(scaleHighlight('#ffffff', '#eeeeee', 2)).toBe('#dddddd');
  });

  it('clamps rather than wrapping when a channel would overflow', () => {
    expect(scaleHighlight('#000000', '#ffffff', 2)).toBe('#ffffff');
    expect(scaleHighlight('#ffffff', '#000000', 2)).toBe('#000000');
  });

  it('leaves unparseable tokens alone instead of blacking a cell out', () => {
    expect(scaleHighlight('rgba(0,0,0,0.4)', '#123456', 2)).toBe('#123456');
    expect(scaleHighlight('#123456', 'rgba(0,0,0,0.4)', 2)).toBe('rgba(0,0,0,0.4)');
  });
});

describe('the row/column highlight is actually visible', () => {
  /**
   * The floor this regression-guards. The setting existed but was read as a boolean, so Normal,
   * High and Max painted identical colours; light mode's own step was 4.7%, which is below what a
   * player can find on a board. Every theme must clear a real step at its default setting.
   */
  const MIN_STEP_AT_NORMAL = 0.15;

  it.each(THEME_NAMES)('%s clears a visible step at Normal', (name) => {
    const board = makeThemes[name].board;
    expect(stepOnBoard(name, scaledHighlightColors(board, NORMAL).peerCell)).toBeGreaterThanOrEqual(MIN_STEP_AT_NORMAL);
  });

  it('turning the setting up genuinely strengthens light mode', () => {
    // The specific failure a player reported: Max looked identical to Normal.
    //
    // Max is NOT twice the brightness step, and shouldn't be asserted as such. The factor scales
    // distance in sRGB channel space (chosen for hue stability — see scaleHighlight), and sRGB is
    // gamma-encoded, so doubling the channel distance lands near 1.9x the luminance step. What the
    // control promises is "meaningfully stronger", not an exact multiple.
    const board = makeThemes.light.board;
    expect(scaledHighlightColors(board, MAX).peerCell).not.toBe(scaledHighlightColors(board, NORMAL).peerCell);
    expect(stepOnBoard('light', scaledHighlightColors(board, MAX).peerCell)).toBeGreaterThan(
      1.75 * stepOnBoard('light', scaledHighlightColors(board, NORMAL).peerCell),
    );
  });
});

/**
 * The grid lines are drawn as borders, not text, so no text-contrast pass ever looked at them —
 * which is how the dark theme shipped with cell boundaries at 1.19:1 (WCAG asks 3:1 of any graphic
 * you need to see to use the thing). These bounds are what stops that recurring.
 */
describe('the grid itself is visible', () => {
  const GRAPHIC_FLOOR = 3.0;

  function lineContrast(themeName: (typeof THEME_NAMES)[number], token: 'minorLine' | 'boxSeparator'): number {
    const board = makeThemes[themeName].board;
    return contrastRatio(parseHexColor(board[token])!, parseHexColor(board.cell)!);
  }

  it.each(THEME_NAMES)('%s draws its 3x3 box separators at or above the graphics floor', (name) => {
    expect(lineContrast(name, 'boxSeparator')).toBeGreaterThanOrEqual(GRAPHIC_FLOOR);
  });

  it.each(THEME_NAMES)('%s keeps its cell lines subordinate to its box separators', (name) => {
    // The owner rejected separators at 4.6:1 as too heavy against the digits, so the margin here is
    // deliberately modest — but the 3x3 grouping still has to win, or the board reads as 81 loose
    // squares rather than nine boxes.
    const minor = lineContrast(name, 'minorLine');
    const box = lineContrast(name, 'boxSeparator');
    expect(box).toBeGreaterThan(minor * 1.2);
  });

  it.each(THEME_NAMES)('%s draws cell lines a player can actually see', (name) => {
    // Not the full 3:1: at that weight the cell lines reach the separators and the grouping blurs.
    // 1.9:1 is the "subtle"/"moderate" band the owner picked from, and ~1.6x the old dark theme.
    expect(lineContrast(name, 'minorLine')).toBeGreaterThanOrEqual(1.9);
  });
});

/**
 * Digits have to clear 4.5:1 on EVERY ground they can land on, not just the resting cell.
 *
 * This is the check whose absence let two bad values through: dimming the givens was measured
 * against `board.cell` only, and both proposals turned out to fail on `selectedCell` — which a
 * given absolutely can sit on, because tapping a clue selects it. The highlight grounds move too,
 * so each has to be checked at Normal, High and Max rather than at its token value.
 */
describe('digits stay readable on every ground they can land on', () => {
  const TEXT_FLOOR = 4.5;

  /**
   * Where a digit is knowingly under the floor. Empty since decision D1 (15 Dec 2026).
   *
   * Until then Light's typed digits were the accent purple `#9333ea` (5.38:1 on a white cell),
   * kept vivid on purpose on 2026-08-10 to stay far from the near-black givens, at the cost of
   * three grounds under 4.5:1: row/column (4.37 at Normal, 3.48 at Max), same digit and clashing
   * squares. D1 chose legibility on every highlight: typed digits are purple-700 `#7e22ce` and the
   * row/column ground is one step quieter, so every pair now clears 4.5:1 at every setting.
   *
   * Carved out by NAME rather than by lowering the threshold, so every other digit/ground pair is
   * still held to 4.5:1. The test below fails if the set changes in either direction, so a new
   * gap has to be added here deliberately, with its reason.
   */
  const KNOWN_GAPS: string[] = [];

  /** Every background a digit can be painted over, at every Highlight setting. */
  function groundsFor(themeName: (typeof THEME_NAMES)[number]): Array<{ name: string; colour: string }> {
    const board = makeThemes[themeName].board;
    const grounds = [
      { name: 'cell', colour: board.cell },
      { name: 'selectedCell', colour: board.selectedCell },
      { name: 'conflictPeerCell', colour: board.conflictPeerCell },
    ];
    for (const setting of [NORMAL, HIGH, MAX]) {
      const scaled = scaledHighlightColors(board, setting);
      grounds.push({ name: 'peerCell', colour: scaled.peerCell });
      // Not the same-digit ground: a lit square draws its digit in `digitSame`, never in the given
      // or typed colour, so that pair is checked on its own below.
    }
    return grounds;
  }

  function ratio(colour: string, ground: string): number {
    return contrastRatio(parseHexColor(colour)!, parseHexColor(ground)!);
  }

  it.each(THEME_NAMES)("%s keeps the puzzle's own digits readable everywhere", (name) => {
    for (const ground of groundsFor(name)) {
      expect(ratio(makeThemes[name].board.digitGiven, ground.colour)).toBeGreaterThanOrEqual(TEXT_FLOOR);
    }
  });

  it.each(THEME_NAMES)('%s keeps wrong entries readable on their error background', (name) => {
    const { errorDigit, errorCell } = makeThemes[name].board;
    expect(ratio(errorDigit, errorCell)).toBeGreaterThanOrEqual(TEXT_FLOOR);
  });

  it.each(THEME_NAMES)('%s keeps the digits the player typed readable everywhere', (name) => {
    for (const ground of groundsFor(name)) {
      if (KNOWN_GAPS.includes(`${name}/typed/${ground.name}`)) continue;
      expect(ratio(makeThemes[name].board.digitUser, ground.colour)).toBeGreaterThanOrEqual(TEXT_FLOOR);
    }
  });

  it('has exactly the documented digit gaps, no more and no fewer', () => {
    const failures: string[] = [];
    for (const name of THEME_NAMES) {
      const board = makeThemes[name].board;
      for (const ground of groundsFor(name)) {
        for (const [kind, colour] of [['given', board.digitGiven], ['typed', board.digitUser]] as const) {
          if (ratio(colour, ground.colour) < TEXT_FLOOR) failures.push(`${name}/${kind}/${ground.name}`);
        }
      }
    }
    expect([...new Set(failures)].sort()).toEqual([...KNOWN_GAPS].sort());
  });

  it('the Highlight setting can never be turned up into illegibility', () => {
    // The control exists for players who cannot see the board. Pushing it must never make a digit
    // harder to read than leaving it alone would.
    for (const name of THEME_NAMES) {
      const board = makeThemes[name].board;
      for (const setting of [NORMAL, HIGH, MAX]) {
        const scaled = scaledHighlightColors(board, setting);
        for (const digit of [board.digitGiven, board.digitUser]) {
          expect(ratio(digit, scaled.peerCell)).toBeGreaterThanOrEqual(DIGIT_FLOOR_ON_HIGHLIGHT);
        }
        expect(ratio(board.digitSame, scaled.sameDigitCell)).toBeGreaterThanOrEqual(DIGIT_FLOOR_ON_HIGHLIGHT);
      }
    }
  });

  it('every documented gap still clears the large-digit floor', () => {
    // The carve-out above is only defensible because these stay above 3:1 — the threshold that
    // applies once Digit Size is turned up, which is what a player short of contrast would use.
    for (const gap of KNOWN_GAPS) {
      const [themeName, , groundName] = gap.split('/') as [(typeof THEME_NAMES)[number], string, string];
      const board = makeThemes[themeName].board;
      for (const ground of groundsFor(themeName).filter((g) => g.name === groundName)) {
        expect(ratio(board.digitUser, ground.colour)).toBeGreaterThanOrEqual(3.0);
      }
    }
  });

  it.each(['dark', 'grayscale'] as const)('%s never lets the puzzle out-shout the player', (name) => {
    // On the themes with no hue cue, brightness is the ONLY signal, so the player's own entries
    // must be at least as bright as the clues — they are what gets scanned and re-checked.
    // Light and Midnight Focus are exempt by design: their typed digits are a saturated accent
    // (purple, teal) that is legitimately darker than the near-white/near-black clues, and the
    // hue carries the distinction instead.
    const board = makeThemes[name].board;
    expect(relativeLuminance(parseHexColor(board.digitUser)!)).toBeGreaterThanOrEqual(
      relativeLuminance(parseHexColor(board.digitGiven)!),
    );
  });
});

/**
 * The check that was missing. Tester feedback, 15 Dec 2026: in Lock mode, picking 3 lit every 3 on
 * the board and nobody could tell. The same-number grounds were 1.2 to 1.5:1 from a plain square.
 *
 * A square the player is meant to spot at a glance is a state indicator, so it gets the WCAG
 * non-text floor, 3:1, against the plain square beside it. Lit squares never touch each other (two
 * neighbours share a row or a column, so they cannot hold the same digit), so it is always a plain
 * or row-and-column square that frames one. Its digit, and a matching note on its chip, keep 4.5:1.
 */
describe('the same-number highlight is unmistakable', () => {
  const STATE_FLOOR = 3.0;
  const TEXT_FLOOR = 4.5;
  const ratio = (a: string, b: string) => contrastRatio(parseHexColor(a)!, parseHexColor(b)!);

  it.each(THEME_NAMES)('%s lights same-number squares at least 3:1 from a plain square, Normal and up', (name) => {
    const board = makeThemes[name].board;
    for (const setting of [NORMAL, HIGH, MAX]) {
      expect(ratio(scaledHighlightColors(board, setting).sameDigitCell, board.cell)).toBeGreaterThanOrEqual(STATE_FLOOR);
    }
  });

  it.each(THEME_NAMES)('%s keeps the digit on a lit square, and a lit note, at 4.5:1 at every setting', (name) => {
    const board = makeThemes[name].board;
    for (const setting of [NORMAL, HIGH, MAX]) {
      expect(ratio(board.digitSame, scaledHighlightColors(board, setting).sameDigitCell)).toBeGreaterThanOrEqual(TEXT_FLOOR);
    }
  });

  it.each(THEME_NAMES)('%s turns the highlight off completely at Off', (name) => {
    const board = makeThemes[name].board;
    expect(scaledHighlightColors(board, OFF).sameDigitCell).toBe(board.cell);
  });
});
