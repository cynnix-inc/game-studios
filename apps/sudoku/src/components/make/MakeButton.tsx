import React from 'react';
import { Platform, Pressable, View, type PressableProps, type PressableStateCallbackType } from 'react-native';

import { opacity, radius, size, space, type as typeScale } from '../../theme/tokens';
import { MakeText } from './MakeText';
import { decorative } from './decorative';
import { useMakeTheme } from './MakeThemeProvider';

/**
 * The five looks of the design system's Button:
 * - primary: the ONE obvious next step on a screen (solid `primary`, `on-primary` label).
 * - secondary: real alternatives beside it (`secondary` fill, `border-control` outline).
 * - text: small, low-stakes actions and links (`accent` label, no fill).
 * - danger: only for actions that throw progress away.
 * - plain: labelled shortcuts (Home's account button): no fill, no outline, `text` label.
 */
export type MakeButtonVariant = 'primary' | 'secondary' | 'text' | 'danger' | 'plain';

export type MakeButtonProps = Omit<PressableProps, 'children'> & {
  title: string;
  variant?: MakeButtonVariant;
  leftIcon?: React.ReactNode;
  /** `lg` is the 56px hero size (home actions, Start puzzle, the win card's primary). */
  size?: 'md' | 'lg';
  /** Plain look only: put the label under the icon (phones). */
  stack?: boolean;
  /**
   * Text look only: the quiet inline link (`us-compact-link`), 44px tall with `space-2` sides and a
   * `callout` label at weight 600. For links that sit beside other content: How to play, Calendar,
   * Sign in, Skip intro, Keep playing as a guest.
   */
  compact?: boolean;
  /** Gap between icon and label. Defaults to `space-2` (`space-1` when stacked). */
  contentGap?: number;
  contentStyle?: { [key: string]: unknown };
  titleStyle?: { [key: string]: unknown };
  /** Cut a long label with an ellipsis after this many lines (player names). Labels wrap by default. */
  titleLines?: number;
};

const compactLabel = { ...typeScale.callout, fontWeight: '600' as const };

type WebState = PressableStateCallbackType & { hovered?: boolean; focused?: boolean };

export function MakeButton({
  title,
  variant = 'primary',
  disabled,
  leftIcon,
  size: buttonSize = 'md',
  stack = false,
  compact = false,
  contentGap,
  contentStyle,
  titleStyle,
  titleLines,
  style,
  ...rest
}: MakeButtonProps) {
  const { theme, reducedMotion } = useMakeTheme();
  const large = buttonSize === 'lg';

  const colours = (hover: boolean) => {
    switch (variant) {
      case 'primary':
        return { bg: hover ? theme.button.primaryHover : theme.button.primary, border: 'transparent', ink: theme.button.textOnPrimary };
      case 'secondary':
        return {
          bg: hover ? theme.button.secondaryBackgroundHover : theme.button.secondaryBackground,
          border: theme.button.border,
          ink: theme.text.primary,
        };
      case 'danger':
        return { bg: theme.danger.surface, border: theme.danger.border, ink: theme.danger.text };
      case 'text':
        return { bg: hover ? theme.card.hoverBackground : 'transparent', border: 'transparent', ink: theme.accent };
      case 'plain':
      default:
        return { bg: hover ? theme.card.hoverBackground : 'transparent', border: 'transparent', ink: theme.text.primary };
    }
  };

  const link = compact && variant === 'text';
  const minHeight = variant === 'plain' || link ? size.touch : large ? size.controlLg : size.control;
  const paddingHorizontal =
    variant === 'plain' || link ? space[2] : variant === 'text' ? space[3] : large ? space[8] : space[6];

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      {...rest}
      style={(state) => {
        const extra = typeof style === 'function' ? style(state) : style;
        const hovered = Platform.OS === 'web' && Boolean((state as WebState).hovered);
        const showHover = hovered && !disabled && !state.pressed;
        const c = colours(showHover);
        return [
          {
            minHeight,
            borderRadius: radius.full,
            borderWidth: 1,
            borderColor: c.border,
            backgroundColor: c.bg,
            justifyContent: 'center',
            opacity: disabled ? opacity.disabled : state.pressed ? opacity.pressed : 1,
            ...(Platform.OS === 'web'
              ? ({
                  cursor: disabled ? 'not-allowed' : 'pointer',
                  transition: reducedMotion ? 'none' : 'background-color 120ms ease, opacity 120ms ease',
                } as unknown as object)
              : null),
          },
          extra,
        ];
      }}
    >
      {(state) => {
        const hovered = Platform.OS === 'web' && Boolean((state as WebState).hovered);
        const c = colours(hovered && !disabled && !state.pressed);
        return (
          <View
            testID={`make-button-${variant}-bg`}
            style={{
              flexDirection: stack ? 'column' : 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: contentGap ?? (stack ? space[1] : space[2]),
              paddingHorizontal,
              paddingVertical: stack ? space[1] : 0,
              minHeight: minHeight - 2,
              ...(contentStyle ?? {}),
            }}
          >
            {decorative(leftIcon)}
            {title ? (
              <MakeText numberOfLines={titleLines} style={[link ? compactLabel : typeScale.headline, { color: c.ink }, titleStyle]}>{title}</MakeText>
            ) : null}
          </View>
        );
      }}
    </Pressable>
  );
}
