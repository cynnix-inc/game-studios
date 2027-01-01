import React from 'react';
import { BackHandler, Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { MakeScreen, screenGutter } from '../../../components/make/MakeScreen';
import { MakeScreenHeader } from '../../../components/make/MakeScreenHeader';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { space, type as typeScale } from '../../../theme/tokens';

/**
 * The frame of every Progress sub-page (Journey, Weekly Challenges, Achievements): the standard
 * header (back arrow and the page's own name, rule X1) over a single calm column.
 */
export function ProgressFrame({ title, onBack, backLabel = 'Back to Progress', children }: {
  title: string;
  onBack: () => void;
  /** Spoken name of the arrow: the page Back returns to. */
  backLabel?: string;
  children: React.ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  React.useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const back = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !e.repeat) {
          e.preventDefault();
          onBack();
        }
      };
      window.addEventListener('keydown', back);
      return () => window.removeEventListener('keydown', back);
    }
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true; });
    return () => listener.remove();
  }, [onBack]);
  return (
    <MakeScreen scroll={false} style={{ padding: 0 }}>
      <ScrollView contentContainerStyle={{ alignItems: 'center', paddingHorizontal: screenGutter(width), paddingBottom: space[10] }}>
        <View style={{ width: '100%', maxWidth: 512, paddingTop: height < 690 ? space[1] : space[3] }}>
          <MakeScreenHeader title={title} onBack={onBack} backLabel={backLabel} />
          <View style={{ height: space[4] }} />
          {children}
        </View>
      </ScrollView>
    </MakeScreen>
  );
}

export function ProgressIntro({ heading, subtitle }: { heading: string; subtitle?: string }) {
  const { theme } = useMakeTheme();
  return (
    <View style={{ gap: space[2], paddingBottom: space[4] }}>
      <MakeText accessibilityRole="header" style={[typeScale.title3, { color: theme.text.primary }]}>{heading}</MakeText>
      {subtitle ? <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{subtitle}</MakeText> : null}
    </View>
  );
}
