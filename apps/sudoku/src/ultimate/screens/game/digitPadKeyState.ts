/**
 * Pure state for one key of the digit pad.
 *
 * Exhausted digits (all nine placed) are dimmed and unpressable, mirroring the design. The one
 * exception: the digit sitting in the currently selected cell stays pressable, because tapping the
 * same digit again is the only way to clear a cell by touch — there is no Clear button. Without
 * that exception a wrong ninth placement locked its own key and left touch players with no way back
 * except undoing their later work or paying another mistake.
 */
export type DigitKeyState = {
  /** Number of this digit still to place, or null when counts are unknown. */
  remaining: number | null;
  /** All nine of this digit are on the board (drives the dimmed look). */
  complete: boolean;
  /** Pressing this key would clear the selected cell rather than place a digit. */
  clearsSelectedCell: boolean;
  /** The key does not respond to presses. */
  pressDisabled: boolean;
};

export function resolveDigitKeyState(args: {
  digit: number;
  counts?: ReadonlyArray<number> | null;
  padDisabled: boolean;
  selectedCellDigit?: number | null;
}): DigitKeyState {
  const raw = args.counts?.[args.digit];
  const count = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
  const remaining = count == null ? null : Math.max(0, 9 - count);
  const complete = count != null && count >= 9;
  const clearsSelectedCell = args.selectedCellDigit != null && args.selectedCellDigit === args.digit;
  return {
    remaining,
    complete,
    clearsSelectedCell,
    pressDisabled: args.padDisabled || (complete && !clearsSelectedCell),
  };
}

export function buildDigitKeyAccessibilityLabel(args: { digit: number; state: DigitKeyState }): string {
  const parts: string[] = [`Digit ${args.digit}`];
  if (args.state.clearsSelectedCell) parts.push('clears the selected cell');
  if (args.state.remaining != null) parts.push(`${args.state.remaining} remaining`);
  if (args.state.complete) parts.push('all placed');
  return parts.join(', ');
}
