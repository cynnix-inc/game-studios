import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';

import { size, space, type as typeScale } from '../../theme/tokens';
import { MakeText } from './MakeText';
import { useMakeTheme } from './MakeThemeProvider';

export type SegmentOption<T extends string> = {
  value: T;
  label: string;
  /** Spoken name, when the visible label needs more context. */
  accessibilityLabel?: string;
  testID?: string;
};

type WebState = { pressed: boolean; hovered?: boolean };

/**
 * Two to four views of the same content, as underlined tabs (design system SegmentedControl,
 * decision D8: one look on every screen). The chosen tab is bold, underlined in `accent` and
 * carries a check, so it never relies on colour alone (rule X3).
 */
export function MakeSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  testID,
}: {
  options: ReadonlyArray<SegmentOption<T>>;
  value: T;
  onChange: (next: T) => void;
  /** Names the group for screen readers ("Ranking", "Achievements"). */
  accessibilityLabel: string;
  testID?: string;
}) {
  const { theme } = useMakeTheme();
  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={{ flexDirection: 'row', gap: space[1] }}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            testID={option.testID}
            accessibilityRole="tab"
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected }}
            {...(Platform.OS === 'web' ? ({ 'aria-selected': selected } as unknown as object) : null)}
            onPress={() => {
              if (!selected) onChange(option.value);
            }}
            style={{ flex: 1, minWidth: 0 }}
          >
            {(state) => {
              const hovered = Platform.OS === 'web' && Boolean((state as WebState).hovered);
              const ink = selected || hovered ? theme.text.primary : theme.text.secondary;
              return (
                <View
                  style={{
                    minHeight: size.touch,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: space[1],
                    paddingHorizontal: space[1],
                    // The 2px accent underline replaces the 1px hairline without moving the label.
                    borderBottomWidth: selected ? 2 : 1,
                    paddingBottom: selected ? 0 : 1,
                    borderBottomColor: selected ? theme.accent : theme.card.border,
                  }}
                >
                  {selected ? <Check aria-hidden size={16} color={ink} strokeWidth={2.5} /> : null}
                  <MakeText
                    numberOfLines={1}
                    style={[typeScale.body, { color: ink, fontWeight: selected ? '700' : '400' }]}
                  >
                    {option.label}
                  </MakeText>
                </View>
              );
            }}
          </Pressable>
        );
      })}
    </View>
  );
}
