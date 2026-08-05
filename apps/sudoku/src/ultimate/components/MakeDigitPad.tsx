import React from 'react';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { useSettingsStore } from '../../state/useSettingsStore';
import { getUiSizingSettings } from '../../services/settingsModel';
import { buildDigitKeyAccessibilityLabel, resolveDigitKeyState } from '../screens/game/digitPadKeyState';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function MakeDigitPad({
  widthPx,
  contentPaddingPx,
  lockMode,
  lockedDigit,
  highlightDigits,
  digitCounts,
  selectedCellDigit,
  disabled,
  onDigit,
}: {
  widthPx?: number;
  contentPaddingPx?: number;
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
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const settings = useSettingsStore((s) => s.settings);
  const uiSizing = settings ? getUiSizingSettings(settings) : null;
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

  // Make intent: "Digit Size" should affect both the grid digits and the keypad digits.
  // Keep the keypad readable and stable across devices.
  const digitScale = (uiSizing?.digitSizePct ?? 100) / 100;
  // Make `Sudoku.tsx` uses baseDigitSize 16 (mobile) / 32 (desktop), then scales by digit size %.
  const baseDigitSize = isMd ? 32 : 16;
  const digitFontSize = clamp(Math.round(baseDigitSize * digitScale), 14, isMd ? 36 : 26);

  // Fixed key height keeps the game view's vertical budget deterministic (no scrolling).
  const keyHeight = isMd ? 64 : 48;
  const countFontSize = isMd ? 12 : 10;

  return (
    <View
      style={{
        width: widthPx ?? '100%',
        maxWidth: widthPx ?? 720,
        paddingHorizontal: contentPaddingPx ?? (widthPx ? 0 : 12),
        alignSelf: 'center',
      }}
    >
      {/* Make parity: 9-column keypad with gap-2 (separate square buttons) */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {digits.map((d) => {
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
          const isHintHighlighted = !lockMode && highlightDigits && highlightDigits.has(d);
          const isHintDimmed = !lockMode && highlightDigits && !highlightDigits.has(d);

          return (
            <Pressable
              key={d}
              accessibilityRole="button"
              accessibilityLabel={buildDigitKeyAccessibilityLabel({ digit: d, state: keyState })}
              accessibilityState={{ disabled: keyState.pressDisabled }}
              disabled={keyState.pressDisabled}
              onPress={() => onDigit(d)}
              style={(state) => {
                const hovered =
                  Platform.OS === 'web' && 'hovered' in state ? Boolean((state as unknown as { hovered?: boolean }).hovered) : false;

                return {
                  flex: 1,
                  height: keyHeight,
                  // Make `Button` uses rounded-md.
                  borderRadius: 6,
                  overflow: 'hidden',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isLocked ? 'transparent' : makeTheme.button.secondaryBackground,
                  borderWidth: 1,
                  borderColor: isLocked || isHintHighlighted ? makeTheme.accent : makeTheme.card.border,
                  // Exhausted digits dim to 30%; hint-dimmed keys stay slightly stronger.
                  opacity: disabled ? 0.5 : looksSpent ? 0.3 : state.pressed ? 0.9 : isHintDimmed ? 0.35 : 1,
                  ...(Platform.OS === 'web'
                    ? ({
                        cursor: keyState.pressDisabled ? 'not-allowed' : 'pointer',
                        // Make keypad hover is subtle; keep it flat.
                        transform: hovered && !state.pressed ? 'scale(1.005)' : 'scale(1)',
                        transition: 'transform 140ms ease, opacity 150ms ease',
                      } as unknown as object)
                    : null),
                };
              }}
            >
              {isLocked ? (
                <LinearGradient
                  colors={makeTheme.button.primaryGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <MakeText
                    weight="bold"
                    style={{ fontSize: digitFontSize, lineHeight: digitFontSize + 2, color: makeTheme.button.textOnPrimary, fontVariant: ['tabular-nums'] }}
                  >
                    {d}
                  </MakeText>
                  {remaining != null ? (
                    <MakeText
                      style={{
                        fontSize: countFontSize,
                        lineHeight: countFontSize + 1,
                        color: makeTheme.button.textOnPrimary,
                        opacity: 0.6,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {remaining}
                    </MakeText>
                  ) : null}
                </LinearGradient>
              ) : (
                <>
                  <MakeText
                    weight="bold"
                    style={{ fontSize: digitFontSize, lineHeight: digitFontSize + 2, color: makeTheme.board.keypadDigit, fontVariant: ['tabular-nums'] }}
                  >
                    {d}
                  </MakeText>
                  {remaining != null ? (
                    <MakeText
                      style={{
                        fontSize: countFontSize,
                        lineHeight: countFontSize + 1,
                        color: makeTheme.board.keypadDigit,
                        opacity: 0.6,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {remaining}
                    </MakeText>
                  ) : null}
                </>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}


