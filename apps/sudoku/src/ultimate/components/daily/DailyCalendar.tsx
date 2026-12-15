import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';

import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import type { CalendarCell } from '../../../services/dailyCalendarModel';
import { size, space, type as typeScale } from '../../../theme/tokens';
import { longDateLabel } from '../../screens/daily/dateLabels';

const WEEKDAY_LETTERS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const COLUMN = `${100 / 7}%` as const;

type WebState = { pressed: boolean; hovered?: boolean };

/** Spoken name of a day: "December 13, solved, replay in progress". */
function dayLabel(cell: Extract<CalendarCell, { kind: 'day' }>, today: boolean, solved: boolean, paused: boolean) {
  const parts = [longDateLabel(cell.dateKey)];
  if (today) parts.push('today');
  if (solved) parts.push('solved');
  if (paused) parts.push(solved ? 'replay in progress' : 'in progress');
  if (!cell.selectable) parts.push(cell.status === 'future' ? 'upcoming' : 'not available');
  return parts.join(', ');
}

/**
 * The month grid (design system Calendar). Days you can play sit in a circle, future days are dimmed
 * with no circle, a solved day carries a check at its corner and an unfinished one a dot under its
 * number, so none of it relies on colour alone (rule X3). The level of the chosen day is shown once,
 * below the grid, not on every date (decision D4).
 */
export function DailyCalendar({
  cells,
  selectedDateKey,
  todayKey,
  unfinished,
  onSelect,
}: {
  cells: readonly CalendarCell[];
  selectedDateKey: string;
  todayKey: string;
  /** Date keys with a saved, unfinished game. */
  unfinished: readonly string[];
  onSelect: (dateKey: string) => void;
}) {
  const { theme } = useMakeTheme();
  return (
    <View style={{ gap: space[3] }}>
      <View>
        <View style={{ flexDirection: 'row' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {WEEKDAY_LETTERS.map((letter) => (
            <View key={letter} style={{ width: COLUMN, alignItems: 'center', paddingBottom: space[1] }}>
              <MakeText style={[typeScale.caption, { color: theme.text.secondary }]}>{letter}</MakeText>
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {cells.map((cell, index) => {
            if (cell.kind === 'empty') return <View key={`empty-${index}`} style={{ width: COLUMN, height: size.touch + space[1] }} />;
            const selected = selectedDateKey === cell.dateKey;
            const today = cell.dateKey === todayKey;
            const solved = cell.completion === 'completed';
            const paused = unfinished.includes(cell.dateKey);
            return (
              <Pressable
                key={cell.dateKey}
                accessibilityRole="button"
                accessibilityLabel={dayLabel(cell, today, solved, paused)}
                accessibilityState={{ selected, disabled: !cell.selectable }}
                {...(Platform.OS === 'web' ? ({ 'aria-pressed': selected } as unknown as object) : null)}
                disabled={!cell.selectable}
                onPress={() => onSelect(cell.dateKey)}
                style={{ width: COLUMN, height: size.touch + space[1], alignItems: 'center', justifyContent: 'center' }}
              >
                {(state) => {
                  const hovered = Platform.OS === 'web' && Boolean((state as WebState).hovered);
                  const ink = selected ? theme.button.textOnPrimary : cell.selectable ? theme.text.primary : theme.text.muted;
                  return (
                    <View
                      style={{
                        width: '100%',
                        maxWidth: size.touch,
                        aspectRatio: 1,
                        borderRadius: size.touch / 2,
                        alignItems: 'center',
                        justifyContent: 'center',
                        // Today keeps a ring even when another day is chosen.
                        borderWidth: today && !selected ? 2 : 0,
                        borderColor: theme.accent,
                        backgroundColor: selected
                          ? theme.accent
                          : !cell.selectable
                            ? 'transparent'
                            : state.pressed || hovered
                              ? theme.card.hoverBackground
                              : theme.card.background,
                      }}
                    >
                      <MakeText
                        style={[
                          typeScale.callout,
                          { color: ink, fontVariant: ['tabular-nums'], fontWeight: selected || today ? '700' : '400' },
                        ]}
                      >
                        {cell.day}
                      </MakeText>
                      {paused ? (
                        <View
                          style={{
                            position: 'absolute',
                            bottom: 5,
                            width: 6,
                            height: 6,
                            borderRadius: 3,
                            backgroundColor: selected ? theme.button.textOnPrimary : theme.accent,
                          }}
                        />
                      ) : null}
                      {solved ? (
                        <View
                          style={{
                            position: 'absolute',
                            top: -2,
                            right: -2,
                            width: 16,
                            height: 16,
                            borderRadius: 8,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: theme.bg,
                          }}
                        >
                          <Check size={12} strokeWidth={3} color={theme.accent} />
                        </View>
                      ) : null}
                    </View>
                  );
                }}
              </Pressable>
            );
          })}
        </View>
      </View>
      <View
        style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', columnGap: space[4], rowGap: space[1] }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
          <Check size={size.iconSm} color={theme.accent} strokeWidth={2.5} />
          <MakeText style={[typeScale.footnote, { color: theme.text.secondary }]}>Solved</MakeText>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
          <View style={{ width: space[2], height: space[2], borderRadius: space[1], backgroundColor: theme.accent }} />
          <MakeText style={[typeScale.footnote, { color: theme.text.secondary }]}>In progress</MakeText>
        </View>
        <MakeText style={[typeScale.footnote, { color: theme.text.secondary }]}>Future dates are dimmed</MakeText>
      </View>
    </View>
  );
}
