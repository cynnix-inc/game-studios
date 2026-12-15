import React from 'react';
import { Platform, View } from 'react-native';

import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { LessonExampleBox } from '../lesson/Lesson';
import type { Exercise } from '../../screens/game/practice';
import { space, type as typeScale } from '../../../theme/tokens';

const hiddenWeb = (): object => (Platform.OS === 'web' ? ({ 'aria-hidden': true } as unknown as object) : {});

/** The spoken description of the box, row by row. */
export function practiceBoxLabel(step: Exercise, mark: string): string {
  const parity = step.variant === 'even-odd';
  const cells = step.box.map((d, i) => {
    if (i === 4) return `missing digit${mark === '?' ? '' : ` ${mark}`}${parity ? ', circled' : ''}`;
    if (!d) return 'blank';
    return String(d) + (parity && d % 2 === 0 ? ', circled' : '');
  });
  const cage = step.variant === 'killer' ? ' Middle left and centre form a cage of 10.' : '';
  return `Box, by row. ${cells.join(', ')}.${cage}`;
}

/**
 * Practice's example: the shared lesson box (same ring as play, "?" in the centre) with the two
 * practice-only markings drawn over it: circles for Even/Odd and a dashed cage for Killer.
 */
export function PracticeExample({ step, solved, size }: { step: Exercise; solved: boolean; size: number }) {
  const { theme } = useMakeTheme();
  const mark = solved ? String(step.answer) : '?';
  const cell = (size - 6) / 3;
  const at = (i: number) => 2 + i * (cell + 1);
  const parity = step.variant === 'even-odd';
  const killer = step.variant === 'killer';
  return (
    <View style={{ width: size, height: size }}>
      <LessonExampleBox
        testID="practice-box"
        digits={step.box.map((d) => (d ? d : null))}
        target={4}
        targetMark={mark}
        size={size}
        accessibilityLabel={practiceBoxLabel(step, mark)}
      />
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" {...hiddenWeb()}
        style={{ position: 'absolute', left: 0, top: 0, width: size, height: size }}>
        {parity
          ? step.box.map((d, i) => {
              const target = i === 4;
              if (!target && !(d && d % 2 === 0)) return null;
              const ring = cell * 0.8;
              return (
                <View key={i} style={{
                  position: 'absolute', left: at(i % 3) + (cell - ring) / 2, top: at(Math.floor(i / 3)) + (cell - ring) / 2,
                  width: ring, height: ring, borderRadius: ring, borderWidth: 2,
                  borderColor: target ? theme.board.selectionRing : theme.text.secondary,
                }} />
              );
            })
          : null}
        {killer ? (
          <View style={{
            position: 'absolute', left: at(0) + space[1], top: at(1) + space[1],
            width: cell * 2 + 1 - space[1] * 2, height: cell - space[1] * 2,
            borderRadius: 8, borderWidth: 2, borderStyle: 'dashed', borderColor: theme.text.primary,
          }}>
            <MakeText style={[typeScale.caption, { paddingLeft: 3, color: theme.text.primary }]}>10</MakeText>
          </View>
        ) : null}
      </View>
    </View>
  );
}
