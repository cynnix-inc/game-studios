import React from 'react';
import { SafeAreaView, ScrollView, View, useWindowDimensions, type ViewProps } from 'react-native';

import { space } from '../../theme/tokens';
import { useMakeTheme } from './MakeThemeProvider';

export type MakeScreenProps = ViewProps & {
  scroll?: boolean;
};

/**
 * Screen gutter (layout.md): `space-4` on phones, `space-3` under 360 wide, `space-6` from 768.
 */
export function screenGutter(width: number): number {
  if (width < 360) return space[3];
  if (width >= 768) return space[6];
  return space[4];
}

/**
 * The ground every full screen sits on: flat `bg` (the gradient and the floating particles are
 * retired), safe areas respected, and the gutter on the spacing scale.
 */
export function MakeScreen({ scroll = true, style, children, ...rest }: MakeScreenProps) {
  const { theme } = useMakeTheme();
  const { width } = useWindowDimensions();

  const content = (
    <SafeAreaView {...rest} style={[{ flex: 1, padding: screenGutter(width) }, style]}>
      {children}
    </SafeAreaView>
  );

  return (
    <View testID="make-screen" style={{ flex: 1, overflow: 'hidden', backgroundColor: theme.bg }}>
      {scroll ? (
        <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic">
          {content}
        </ScrollView>
      ) : (
        content
      )}
    </View>
  );
}
