import React from 'react';
import { View, type ViewProps } from 'react-native';

import { radius } from '../../theme/tokens';
import { useMakeTheme } from './MakeThemeProvider';

/**
 * A card: opaque `surface`, 1px `border`, `radius-lg`. The old frosted glass (translucent fill plus
 * a 24px blur) is retired: the same colour, painted solid, reads better and costs nothing to draw.
 */
export function MakeCard({ style, children, ...rest }: ViewProps) {
  const { theme } = useMakeTheme();
  return (
    <View
      {...rest}
      testID="make-card"
      style={[
        {
          borderRadius: radius.lg,
          overflow: 'hidden',
          backgroundColor: theme.card.background,
          borderWidth: 1,
          borderColor: theme.card.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
