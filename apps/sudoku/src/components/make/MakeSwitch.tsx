import React from 'react';
import { Platform, Pressable, View } from 'react-native';

import { useMakeTheme } from './MakeThemeProvider';

/**
 * react-native-web 0.21 no longer maps `accessibilityState` to `aria-*`, so the checked state has
 * to be passed as an ARIA prop on web or the switch announces no on/off state at all. Native still
 * reads accessibilityState, so both are set.
 */
function webChecked(value: boolean, disabled?: boolean): object | null {
  if (Platform.OS !== 'web') return null;
  return { 'aria-checked': value, ...(disabled ? { 'aria-disabled': true } : null) } as unknown as object;
}

export function MakeSwitch({
  value,
  onChange,
  disabled,
  accessibilityLabel,
  decorative,
}: {
  value: boolean;
  onChange?: (next: boolean) => void;
  disabled?: boolean;
  /** Required unless `decorative` — a switch with no label announces nothing useful. */
  accessibilityLabel?: string;
  /**
   * Render the switch as pure visuals: no role, no focus stop, hidden from screen readers. Use this
   * when the switch sits inside a row that is itself the control, so the same toggle is not
   * announced (and tabbed to) twice.
   */
  decorative?: boolean;
}) {
  const { theme: makeTheme } = useMakeTheme();

  const trackStyle = (pressed: boolean) =>
    ({
      width: 44,
      height: 24,
      borderRadius: 999,
      padding: 2,
      justifyContent: 'center',
      backgroundColor: value ? makeTheme.accent : makeTheme.card.border,
      borderWidth: 1,
      borderColor: value ? makeTheme.accent : makeTheme.card.border,
      opacity: disabled ? 0.5 : pressed ? 0.92 : 1,
    }) as const;

  const knob = (
    <View
      style={{
        width: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: '#ffffff',
        transform: [{ translateX: value ? 20 : 0 }],
        ...(Platform.OS === 'web'
          ? ({
              transition: 'transform 150ms ease',
            } as unknown as object)
          : null),
      }}
    />
  );

  if (decorative) {
    return (
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        {...(Platform.OS === 'web' ? ({ 'aria-hidden': true } as unknown as object) : null)}
        style={trackStyle(false)}
      >
        {knob}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled: Boolean(disabled) }}
      {...webChecked(value, disabled)}
      disabled={disabled}
      onPress={() => onChange?.(!value)}
      style={({ pressed }) => trackStyle(pressed)}
    >
      {knob}
    </Pressable>
  );
}
