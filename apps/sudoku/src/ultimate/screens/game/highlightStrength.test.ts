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
 * or row-and-column square that frames one. Its digit keeps 4.5:1.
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

  it.each(THEME_NAMES)('%s keeps the digit on a lit square at 4.5:1 at every setting', (name) => {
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

/**
 * How different two colours LOOK: CIEDE2000, the standard measure. About 2 is barely noticeable,
 * 10 is clear, 20 is strong. Unlike the WCAG ratio it counts a change of hue, not only of brightness.
 */
function colourDifference(hexA: string, hexB: string): number {
  const lab = (hex: string): [number, number, number] => {
    const [r, g, b] = parseHexColor(hex)!.map((c) => {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [l1, a1, b1] = lab(hexA);
  const [l2, a2, b2] = lab(hexB);
  const deg = Math.PI / 180;
  const meanC = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const g = 0.5 * (1 - Math.sqrt(meanC ** 7 / (meanC ** 7 + 25 ** 7)));
  const [ap1, ap2] = [(1 + g) * a1, (1 + g) * a2];
  const [cp1, cp2] = [Math.hypot(ap1, b1), Math.hypot(ap2, b2)];
  const hue = (b: number, a: number) => (b === 0 && a === 0 ? 0 : (Math.atan2(b, a) / deg + 360) % 360);
  const [hp1, hp2] = [hue(b1, ap1), hue(b2, ap2)];
  let dh = 0;
  if (cp1 * cp2 !== 0) dh = hp2 - hp1 > 180 ? hp2 - hp1 - 360 : hp2 - hp1 < -180 ? hp2 - hp1 + 360 : hp2 - hp1;
  const dH = 2 * Math.sqrt(cp1 * cp2) * Math.sin((dh / 2) * deg);
  const meanL = (l1 + l2) / 2;
  const meanCp = (cp1 + cp2) / 2;
  let meanH = hp1 + hp2;
  if (cp1 * cp2 !== 0) meanH = (Math.abs(hp1 - hp2) > 180 ? meanH + (meanH < 360 ? 360 : -360) : meanH) / 2;
  const t = 1 - 0.17 * Math.cos((meanH - 30) * deg) + 0.24 * Math.cos(2 * meanH * deg)
    + 0.32 * Math.cos((3 * meanH + 6) * deg) - 0.2 * Math.cos((4 * meanH - 63) * deg);
  const sl = 1 + (0.015 * (meanL - 50) ** 2) / Math.sqrt(20 + (meanL - 50) ** 2);
  const sc = 1 + 0.045 * meanCp;
  const sh = 1 + 0.015 * meanCp * t;
  const rt = -2 * Math.sqrt(meanCp ** 7 / (meanCp ** 7 + 25 ** 7)) * Math.sin(60 * Math.exp(-(((meanH - 275) / 25) ** 2)) * deg);
  const [dl, dc, dhs] = [(l2 - l1) / sl, (cp2 - cp1) / sc, dH / sh];
  return Math.sqrt(dl ** 2 + dc ** 2 + dhs ** 2 + rt * dc * dhs);
}

/**
 * Decision D10 (tester feedback, 16 Dec 2026). A pencil note matching the digit in focus used to sit
 * on a solid chip of the same-number ground, which made a "maybe" shout as loudly as an "is". Now
 * it is just the note, extra-bold, in the colour of the player's own digits (`digitUser`).
 *
 * So that colour has to read wherever a note can sit (never on a lit square: those hold a digit),
 * and it has to look different from a plain note. Grayscale has no colour to switch to (its notes
 * are already near-white, and darkening them fails 4.5:1 on the selected square before the gap
 * gets much wider), so it is held to a lower floor BY NAME, and the extra-bold weight carries it.
 */
describe('a matching pencil note is easy to find', () => {
  const TEXT_FLOOR = 4.5;
  const DIFFERENCE_FLOOR = 15;
  const SUBTLE_BY_DESIGN: Partial<Record<(typeof THEME_NAMES)[number], number>> = { grayscale: 8 };
  const ratio = (a: string, b: string) => contrastRatio(parseHexColor(a)!, parseHexColor(b)!);

  it.each(THEME_NAMES)('%s keeps it readable on plain, selected and row-and-column squares, at every setting', (name) => {
    const board = makeThemes[name].board;
    const grounds = [board.cell, board.selectedCell, ...[NORMAL, HIGH, MAX].map((s) => scaledHighlightColors(board, s).peerCell)];
    for (const ground of grounds) expect(ratio(board.digitUser, ground)).toBeGreaterThanOrEqual(TEXT_FLOOR);
  });

  it.each(THEME_NAMES)('%s makes it look clearly different from a plain note', (name) => {
    const { digitUser, note } = makeThemes[name].board;
    expect(colourDifference(digitUser, note)).toBeGreaterThanOrEqual(SUBTLE_BY_DESIGN[name] ?? DIFFERENCE_FLOOR);
  });

  it('measures colour difference the standard way', () => {
    // Two anchors with a closed form: identical colours differ by 0, and black vs white spans the
    // whole lightness scale, exactly 100.
    expect(colourDifference('#000000', '#ffffff')).toBeCloseTo(100, 1);
    expect(colourDifference('#2fc4d6', '#2fc4d6')).toBe(0);
  });
});
