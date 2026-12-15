import React from 'react';
import { View } from 'react-native';
import { Clock } from 'lucide-react-native';

import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { size, space, type as typeScale } from '../../../theme/tokens';

/**
 * The one "this lesson is untimed" line, with the same Clock in Journey and Practice (rule X5).
 * Lessons never touch statistics or weekly totals; the line says so in plain words.
 */
export function UntimedNote({ children, center = false }: { children: string; center?: boolean }) {
  const { theme } = useMakeTheme();
  return (
    <View
      accessible
      accessibilityLabel={children}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: center ? 'center' : 'flex-start',
        gap: space[2],
      }}
    >
      <Clock size={size.iconSm} color={theme.text.secondary} />
      <MakeText style={[typeScale.callout, { color: theme.text.secondary, flexShrink: 1, textAlign: center ? 'center' : 'left' }]}>
        {children}
      </MakeText>
    </View>
  );
}
