import { nextCorrection, NO_CORRECTION } from './fixedTooltipCorrection';

describe('nextCorrection', () => {
  it('returns null when the element already sits where it was asked to', () => {
    expect(nextCorrection(NO_CORRECTION, { x: 100, y: 200 }, { x: 100, y: 200 })).toBeNull();
  });

  it('ignores sub-pixel noise so it cannot loop forever', () => {
    expect(nextCorrection(NO_CORRECTION, { x: 100, y: 200 }, { x: 100.4, y: 199.7 })).toBeNull();
  });

  it('corrects the real measured drift from the in-game help tooltip', () => {
    // Measured on staging: the icon's bottom edge was 333, so the tooltip was
    // asked for y=339, and the browser rendered it at y=577 because the menu
    // drawer's animated transform captured it.
    expect(nextCorrection(NO_CORRECTION, { x: 213, y: 339 }, { x: 519, y: 577 })).toEqual({
      x: -306,
      y: -238,
    });
  });

  it('converges in one pass: applying the correction leaves nothing to do', () => {
    const desired = { x: 213, y: 339 };
    const renderedBefore = { x: 519, y: 577 };
    const correction = nextCorrection(NO_CORRECTION, desired, renderedBefore)!;
    // Re-rendering with the correction shifts the element by exactly that delta.
    const renderedAfter = {
      x: renderedBefore.x + correction.x,
      y: renderedBefore.y + correction.y,
    };
    expect(nextCorrection(correction, desired, renderedAfter)).toBeNull();
  });

  it('accumulates onto an existing correction rather than replacing it', () => {
    expect(nextCorrection({ x: -10, y: -20 }, { x: 100, y: 100 }, { x: 105, y: 130 })).toEqual({
      x: -15,
      y: -50,
    });
  });

  it('is a no-op when nothing captured the element (offset stays zero)', () => {
    // The happy path: no capturing ancestor, so the browser honours viewport
    // coordinates directly and no correction is ever applied.
    expect(nextCorrection(NO_CORRECTION, { x: 40, y: 60 }, { x: 40, y: 60 })).toBeNull();
  });
});
