import { buildDigitKeyAccessibilityLabel, resolveDigitKeyState } from './digitPadKeyState';

function counts(digit: number, count: number): number[] {
  const out = Array.from({ length: 10 }, () => 0);
  out[digit] = count;
  return out;
}

describe('resolveDigitKeyState (F4)', () => {
  it('disables a digit once all nine are on the board', () => {
    const state = resolveDigitKeyState({ digit: 5, counts: counts(5, 9), padDisabled: false });
    expect(state.complete).toBe(true);
    expect(state.pressDisabled).toBe(true);
    expect(state.remaining).toBe(0);
  });

  it('keeps the key pressable when it would clear the selected cell', () => {
    // The ninth 5 went into the wrong cell: tapping 5 again is the only touch way to remove it.
    const state = resolveDigitKeyState({ digit: 5, counts: counts(5, 9), padDisabled: false, selectedCellDigit: 5 });
    expect(state.complete).toBe(true);
    expect(state.clearsSelectedCell).toBe(true);
    expect(state.pressDisabled).toBe(false);
  });

  it('still respects a globally disabled pad', () => {
    const state = resolveDigitKeyState({ digit: 5, counts: counts(5, 9), padDisabled: true, selectedCellDigit: 5 });
    expect(state.pressDisabled).toBe(true);
  });

  it('reports remaining counts and stays enabled below nine', () => {
    const state = resolveDigitKeyState({ digit: 3, counts: counts(3, 4), padDisabled: false });
    expect(state.remaining).toBe(5);
    expect(state.complete).toBe(false);
    expect(state.pressDisabled).toBe(false);
  });

  it('handles missing counts', () => {
    const state = resolveDigitKeyState({ digit: 3, counts: null, padDisabled: false });
    expect(state.remaining).toBeNull();
    expect(state.complete).toBe(false);
  });
});

describe('buildDigitKeyAccessibilityLabel (F7)', () => {
  it('includes the remaining count', () => {
    const state = resolveDigitKeyState({ digit: 3, counts: counts(3, 4), padDisabled: false });
    expect(buildDigitKeyAccessibilityLabel({ digit: 3, state })).toBe('Digit 3, 5 remaining');
  });

  it('says when a digit is fully placed', () => {
    const state = resolveDigitKeyState({ digit: 3, counts: counts(3, 9), padDisabled: false });
    expect(buildDigitKeyAccessibilityLabel({ digit: 3, state })).toBe('Digit 3, 0 remaining, all placed');
  });

  it('says when pressing clears the selected cell', () => {
    const state = resolveDigitKeyState({ digit: 3, counts: counts(3, 2), padDisabled: false, selectedCellDigit: 3 });
    expect(buildDigitKeyAccessibilityLabel({ digit: 3, state })).toBe('Digit 3, clears the selected cell, 7 remaining');
  });

  it('omits counts when they are unknown', () => {
    const state = resolveDigitKeyState({ digit: 3, padDisabled: false });
    expect(buildDigitKeyAccessibilityLabel({ digit: 3, state })).toBe('Digit 3');
  });
});
