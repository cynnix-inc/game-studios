import React from 'react';
import { Platform, Pressable, type PressableProps } from 'react-native';

import { opacity, radius, size } from '../../theme/tokens';
import { decorative } from './decorative';
import { useMakeTheme } from './MakeThemeProvider';

type WebState = { pressed: boolean; hovered?: boolean };

/**
 * A round 44px button holding one icon (design system IconButton): close, back, pause, header
 * actions. `filled` gives it a `secondary` fill and `border-control` outline, for an icon action
 * that must look pressable on its own (the pause button). Always pass an accessibilityLabel: it is
 * the button's only name, and the icon is hidden from screen readers.
 */
export function MakeIconButton({
  icon,
  filled = false,
  accessibilityLabel,
  disabled,
  style,
  ...rest
}: Omit<PressableProps, 'children'> & {
  icon: React.ReactNode;
  filled?: boolean;
  accessibilityLabel: string;
}) {
  const { theme } = useMakeTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      {...rest}
      style={(state) => {
        const hovered = Platform.OS === 'web' && Boolean((state as WebState).hovered) && !disabled;
        const extra = typeof style === 'function' ? style(state) : style;
        return [
          {
            width: size.touch,
            height: size.touch,
            borderRadius: radius.full,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 1,
            borderColor: filled ? theme.control.border : 'transparent',
            backgroundColor: filled
              ? hovered
                ? theme.button.secondaryBackgroundHover
                : theme.button.secondaryBackground
              : hovered
                ? theme.card.hoverBackground
                : 'transparent',
            opacity: disabled ? opacity.disabled : state.pressed ? opacity.pressed : 1,
          },
          extra,
        ];
      }}
    >
      {decorative(icon)}
    </Pressable>
  );
}
