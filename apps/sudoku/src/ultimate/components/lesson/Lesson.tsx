import React from 'react';
import { Platform, Pressable, View } from 'react-native';

import { centredDigit } from '../../../components/make/centredDigit';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { opacity, radius, space, type as typeScale } from '../../../theme/tokens';

type WebState = { pressed: boolean; hovered?: boolean };

/**
 * The picture a lesson teaches from (design system Lesson, "example box"): one 3x3 box of a real
 * puzzle. 2px `board-digit-note` frame, 1px `text-muted` lines, `board-cell` cells with digits in
 * `board-digit-given`. The square the lesson is about takes `board-cell-selected` with a 2px
 * `board-ring`, the same ring as play. It is a picture with a spoken description.
 *
 * Used by How to play and Practice, so an explanation and a question look alike (D7, X5).
 */
export function LessonExampleBox({
  digits,
  target,
  targetMark,
  size,
  accessibilityLabel,
  testID,
}: {
  /** Nine entries in row order; null for an empty square. */
  digits: ReadonlyArray<number | null>;
  /** Index (0–8) of the square the lesson is about. */
  target: number;
  /** What the target shows: "?" for a question, a digit for a worked answer. Defaults to its digit. */
  targetMark?: string;
  /** Side length in px (keep it at most 300). */
  size: number;
  /** "Box by row, 8, 1, 6, 3, missing digit, 7, 4, 9, 2". */
  accessibilityLabel: string;
  testID?: string;
}) {
  const { theme } = useMakeTheme();
  const cell = (size - 4 - 2) / 3; // 2px frame each side, two 1px lines
  const digitSize = Math.round(Math.min(40, Math.max(20, cell * 0.5)));
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={{
        width: size,
        height: size,
        borderWidth: 2,
        borderColor: theme.board.note,
        borderRadius: radius.sm,
        backgroundColor: theme.text.muted,
        overflow: 'hidden',
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 1,
      }}
    >
      {digits.slice(0, 9).map((d, i) => {
        const isTarget = i === target;
        const label = isTarget ? (targetMark ?? (d == null ? '' : String(d))) : d == null ? '' : String(d);
        return (
          <View
            key={i}
            style={{
              width: cell,
              height: cell,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: isTarget ? theme.board.selectedCell : theme.board.cell,
              ...(isTarget ? { borderWidth: 2, borderColor: theme.board.selectionRing } : null),
            }}
          >
            <MakeText
              style={{
                fontSize: digitSize,
                lineHeight: Math.round(digitSize * 1.1),
                fontWeight: '700',
                color: isTarget ? theme.board.selectionRing : theme.board.digitGiven,
                fontVariant: ['tabular-nums'],
                ...centredDigit,
              }}
            >
              {label}
            </MakeText>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Answer keys for a lesson: digit keys exactly like the game's (DigitPad look: `secondary` fill,
 * `border-control` outline, `radius-md`, `numeral-lg`), 64px tall, in one row.
 */
export function LessonAnswerKeys({
  digits,
  onAnswer,
  disabled,
  wrongDigits,
  testIDPrefix = 'lesson-answer',
}: {
  digits: ReadonlyArray<number>;
  onAnswer: (digit: number) => void;
  disabled?: boolean;
  /** Digits already tried and wrong: drawn spent. */
  wrongDigits?: ReadonlySet<number>;
  testIDPrefix?: string;
}) {
  const { theme } = useMakeTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space[3] }}>
      {digits.map((d) => {
        const wrong = wrongDigits?.has(d) ?? false;
        return (
          <Pressable
            key={d}
            testID={`${testIDPrefix}-${d}`}
            accessibilityRole="button"
            accessibilityLabel={`Answer ${d}`}
            accessibilityState={{ disabled: Boolean(disabled || wrong) }}
            disabled={disabled || wrong}
            onPress={() => onAnswer(d)}
            style={(state) => {
              const hovered = Platform.OS === 'web' && Boolean((state as WebState).hovered);
              return {
                flex: 1,
                minHeight: 64,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: hovered && !disabled ? theme.accent : theme.control.border,
                backgroundColor: theme.button.secondaryBackground,
                opacity: wrong ? opacity.spent : disabled ? opacity.disabled : state.pressed ? opacity.pressed : 1,
              };
            }}
          >
            <MakeText style={[typeScale.numeralLg, { color: theme.text.primary, fontVariant: ['tabular-nums'] }, centredDigit]}>{d}</MakeText>
          </Pressable>
        );
      })}
    </View>
  );
}
