import React from 'react';
import { Platform, Pressable, View } from 'react-native';

import { centredDigit } from '../../components/make/centredDigit';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { useSettingsStore } from '../../state/useSettingsStore';
import { getUiSizingSettings } from '../../services/settingsModel';
import { opacity, radius, type as typeScale } from '../../theme/tokens';
import { buildDigitKeyAccessibilityLabel, resolveDigitKeyState } from '../screens/game/digitPadKeyState';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function MakeDigitPad({
  single,
  columns = single ? 9 : 3,
  width,
  keyHeight,
  gap,
  showCounts,
  lockMode,
  lockedDigit,
  highlightDigits,
  digitCounts,
  selectedCellDigit,
  disabled,
  onDigit,
}: {
  single: boolean;
  columns?: number;
  width?: number;
  keyHeight: number;
  gap: number;
  showCounts: boolean;
  lockMode?: boolean;
  lockedDigit?: (1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9) | null;
  /**
   * Optional hint affordance (Make: Assist). When present and not in lockMode, digits not in the set are visually deemphasized.
   */
  highlightDigits?: ReadonlySet<number> | null;
  /**
   * Optional counts of digits currently present on the puzzle (index = digit).
   * When present, digits with count >= 9 are disabled and visually deemphasized (Make parity).
   */
  digitCounts?: ReadonlyArray<number> | null;
  /**
   * Digit currently in the selected cell (null when the cell is empty or nothing is selected).
   * Tapping that digit clears the cell, so its key must stay pressable even when all nine of that
   * digit are on the board — otherwise a wrong ninth placement traps itself with no touch way out.
   */
  selectedCellDigit?: number | null;
  disabled: boolean;
  onDigit: (d: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9) => void;
}) {
  const { theme: makeTheme } = useMakeTheme();
  const settings = useSettingsStore((s) => s.settings);
  const uiSizing = settings ? getUiSizingSettings(settings) : null;
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

  const digitScale = (uiSizing?.digitSizePct ?? 100) / 100;
  // Three keys span the pad's column, as the approved phone mockup draws them, so the keys end
  // where the board and toolbar end. A wide tablet board must not stretch them into full-width
  // bars, so no key is wider than a desktop key (128).
  const maxWidth = columns !== 3 ? Infinity : 128;
  const keyWidth = width ? Math.min(maxWidth, (width - gap * (columns - 1)) / columns) : 0;
  const countInCorner = keyWidth >= 64;
  const maxHeight = keyHeight - (showCounts && !countInCorner ? 16 : 4);
  const size = clamp(Math.round((single ? 19 : 25) * digitScale), 14, Math.min(single ? 23 : 34, maxHeight));
  return (
    <View testID="digit-pad" style={{ gap }}>
      {Array.from({ length: Math.ceil(9 / columns) }, (_, row) => (
        <View key={row} style={{ flexDirection: 'row', justifyContent: 'center', gap }}>
          {digits.slice(row * columns, (row + 1) * columns).map((d) => {
            const keyState = resolveDigitKeyState({
              digit: d,
              counts: digitCounts,
              padDisabled: disabled,
              // Lock mode never edits the selected cell, so the clear-affordance exception does not apply.
              selectedCellDigit: lockMode ? null : selectedCellDigit,
            });
            const { complete, remaining } = keyState;
            // Exhausted keys look spent, unless pressing this one is the way to clear the selected cell.
            const looksSpent = complete && !keyState.clearsSelectedCell;
            const isLocked = !!lockMode && lockedDigit === d;
            const isHintHighlighted = !lockMode && !!highlightDigits?.has(d);
            const isHintDimmed = !lockMode && highlightDigits && !highlightDigits.has(d);

            const ink = isLocked ? makeTheme.button.textOnPrimary : isHintHighlighted ? makeTheme.accent : makeTheme.text.primary;
            return (
              <Pressable
                key={d}
                accessibilityRole="button"
                accessibilityLabel={buildDigitKeyAccessibilityLabel({ digit: d, state: keyState })}
                accessibilityState={{ disabled: keyState.pressDisabled, selected: isLocked }}
                {...(Platform.OS === 'web' && lockMode ? { 'aria-pressed': isLocked } : {})}
                disabled={keyState.pressDisabled}
                onPress={() => onDigit(d)}
                style={(state) => ({
                  ...(keyWidth ? { width: keyWidth } : { flex: 1 }),
                  height: keyHeight,
                  borderRadius: single ? radius.sm : radius.md,
                  alignItems: 'center',
                  justifyContent: 'center',
                  // Lock mode: the locked digit fills `primary` with `on-primary`.
                  backgroundColor: isLocked ? makeTheme.button.primary : makeTheme.button.secondaryBackground,
                  borderWidth: 1,
                  // Every key shows its edge in `border-control` (rule X3); hover and the hint cue turn it `accent`.
                  borderColor: isLocked
                    ? makeTheme.button.primary
                    : isHintHighlighted || (Platform.OS === 'web' && 'hovered' in state && state.hovered)
                      ? makeTheme.accent
                      : makeTheme.control.border,
                  opacity: looksSpent
                    ? opacity.spent
                    : isHintDimmed
                      ? opacity.dimmed
                      : state.pressed
                        ? opacity.pressed
                        : disabled
                          ? opacity.disabled
                          : 1,
                })}
              >
                <MakeText
                  weight="semibold"
                  style={{
                    fontSize: size,
                    lineHeight: size + 2,
                    color: ink,
                    fontVariant: ['tabular-nums'],
                    // A narrow key stacks the count under the digit and needs the line's spare room between them.
                    ...(countInCorner || !showCounts ? centredDigit : null),
                  }}
                >
                  {d}
                </MakeText>
                {showCounts && remaining != null ? (
                  <MakeText style={[typeScale.micro, {
                    ...(countInCorner ? { position: 'absolute', top: 4, right: 7 } : {}),
                    color: isLocked ? makeTheme.button.textOnPrimary : makeTheme.text.secondary,
                    fontVariant: ['tabular-nums'],
                  }]}>{remaining}</MakeText>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
