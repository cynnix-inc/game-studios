import React from 'react';
import { Platform, Pressable, View } from 'react-native';

import { opacity, radius, type as typeScale } from '../../theme/tokens';
import { MakeText } from './MakeText';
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

/**
 * An on/off toggle (design system Switch). The word Off or On sits right beside it, so the state
 * never relies on knob position or colour alone (rule X3). Off is a `control-track` fill inside a
 * `border-control` outline; on is `accent`.
 */
export function MakeSwitch({
  value,
  onChange,
  disabled,
  accessibilityLabel,
  decorative,
  showWord = true,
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
  /** The Off / On word beside the switch. Leave on: every switch in the design shows it. */
  showWord?: boolean;
}) {
  const { theme } = useMakeTheme();

  const track = (pressed: boolean) =>
    ({
      width: 44,
      height: 24,
      borderRadius: radius.full,
      padding: 1,
      justifyContent: 'center',
      backgroundColor: value ? theme.accent : theme.control.track,
      borderWidth: 1,
      borderColor: value ? theme.accent : theme.control.border,
      opacity: pressed ? opacity.pressed : 1,
    }) as const;

  const knob = (
    <View
      style={{
        width: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: theme.control.knob,
        transform: [{ translateX: value ? 20 : 0 }],
        ...(Platform.OS === 'web' ? ({ transition: 'transform 150ms ease' } as unknown as object) : null),
      }}
    />
  );

  // The word is part of the picture; the switch itself already announces its state.
  const word = showWord ? (
    <MakeText
      accessibilityElementsHidden
      importantForAccessibility="no"
      {...(Platform.OS === 'web' ? ({ 'aria-hidden': true } as unknown as object) : null)}
      style={[typeScale.callout, { color: theme.text.secondary, minWidth: 24, textAlign: 'right' }]}
    >
      {value ? 'On' : 'Off'}
    </MakeText>
  ) : null;

  const wrap = (sw: React.ReactNode) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, opacity: disabled ? opacity.disabled : 1 }}>
      {word}
      {sw}
    </View>
  );

  if (decorative) {
    return wrap(
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        {...(Platform.OS === 'web' ? ({ 'aria-hidden': true } as unknown as object) : null)}
        style={track(false)}
      >
        {knob}
      </View>,
    );
  }

  return wrap(
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled: Boolean(disabled) }}
      {...webChecked(value, disabled)}
      disabled={disabled}
      onPress={() => onChange?.(!value)}
      style={({ pressed }) => track(pressed)}
    >
      {knob}
    </Pressable>,
  );
}
