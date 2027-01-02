import { makeThemes } from '../../theme/makeTheme';
import { contrastRatio, parseHexColor } from '../screens/game/windowTint';

type Rgb = readonly [number, number, number];
/** A colour as it looks: a see-through one (the scene chip) over what is behind it. */
const seen = (colour: string, behind = '#000000'): Rgb => {
  const solid = parseHexColor(colour);
  if (solid) return solid;
  const [r, g, b, a] = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(colour)!.slice(1).map(Number) as [number, number, number, number];
  const ground = seen(behind);
  return [r * a + ground[0] * (1 - a), g * a + ground[1] * (1 - a), b * a + ground[2] * (1 - a)];
};

describe.each(['default', 'light', 'dark', 'grayscale'] as const)('the feedback button in %s', (name) => {
  const { bg, bgScene, card, button, accent, scene } = makeThemes[name];

  // The page, Home on a wide screen, Customize grid, and the game's round button.
  test.each([bg, bgScene, card.background, button.secondaryBackground])('shows on %s, and so does its number', (ground) => {
    expect(contrastRatio(seen(accent), seen(ground, bg))).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(seen(button.primary), seen(ground, bg))).toBeGreaterThanOrEqual(3);
  });

  test('has a number that can be read', () => {
    expect(contrastRatio(seen(button.textOnPrimary), seen(button.primary))).toBeGreaterThanOrEqual(4.5);
  });

  // Nothing painted there can be lighter or darker than these.
  test.each(['#ffffff', '#000000'])('shows on Home’s painting where that is %s', (painted) => {
    expect(contrastRatio(seen(scene.ink), seen(scene.chip, painted))).toBeGreaterThanOrEqual(4.5);
    // The number there: the chip's colour on the ink.
    expect(contrastRatio(seen(scene.chip, scene.ink), seen(scene.ink))).toBeGreaterThanOrEqual(4.5);
  });
});
