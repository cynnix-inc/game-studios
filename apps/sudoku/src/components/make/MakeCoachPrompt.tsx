import React from 'react';
import { View } from 'react-native';
import { Lightbulb, X } from 'lucide-react-native';

import { radius, size, space, type as typeScale } from '../../theme/tokens';
import { MakeIconButton } from './MakeIconButton';
import { MakeText } from './MakeText';
import { useMakeTheme } from './MakeThemeProvider';

/**
 * The warm, quiet tip strip that teaches technique (design system CoachPrompt): `warm-surface`, no
 * border, `radius-md`, a Lightbulb and `callout` text in `warm-text`. Grayscale shows a neutral
 * tint. Never for errors (MakeNotice) or confirmations (a toast).
 */
export function MakeCoachPrompt({
  title,
  children,
  icon,
  onDismiss,
  testID,
}: {
  /** Optional bold first words ("Skilled"). */
  title?: string;
  children?: React.ReactNode;
  icon?: React.ComponentType<{ size?: number; color?: string }>;
  onDismiss?: () => void;
  testID?: string;
}) {
  const { theme } = useMakeTheme();
  const Icon = icon ?? Lightbulb;
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: space[3],
        paddingVertical: space[3],
        paddingHorizontal: space[4],
        borderRadius: radius.md,
        backgroundColor: theme.warmSurface,
      }}
    >
      <View style={{ marginTop: 1 }}>
        <Icon aria-hidden size={size.icon} color={theme.warmText} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        {title ? <MakeText style={[typeScale.callout, { color: theme.warmText, fontWeight: '700' }]}>{title}</MakeText> : null}
        {typeof children === 'string' ? (
          <MakeText style={[typeScale.callout, { color: theme.warmText }]}>{children}</MakeText>
        ) : (
          children
        )}
      </View>
      {onDismiss ? (
        <MakeIconButton
          accessibilityLabel="Dismiss tip"
          onPress={onDismiss}
          icon={<X size={size.iconSm + 2} color={theme.warmText} />}
          style={{ width: 32, height: 32, marginVertical: -4, marginRight: -8 }}
        />
      ) : null}
    </View>
  );
}
