import React from 'react';
import { BackHandler, Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { ChevronLeft } from 'lucide-react-native';
import { MakeButton } from '../../../components/make/MakeButton';
import { MakeScreen } from '../../../components/make/MakeScreen';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';

export function ProgressFrame({ title, onBack, children }: {
  title: string; onBack: () => void; children: React.ReactNode;
}) {
  const { theme } = useMakeTheme();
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
      <ScrollView contentContainerStyle={{ alignItems: 'center', paddingHorizontal: width < 375 ? 16 : 24, paddingBottom: 44 }}>
        <View style={{ width: '100%', maxWidth: 510, paddingTop: height < 690 ? 8 : 20 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 20 }}>
            <MakeButton title="" variant="ghost" elevation="flat" accessibilityLabel="Back" onPress={onBack}
              leftIcon={<ChevronLeft size={22} color={theme.text.primary} />} contentStyle={{ minHeight: 46, minWidth: 46 }} />
            <MakeText accessibilityRole="header" weight="semibold" style={{ flex: 1, fontSize: 18, textAlign: 'center' }}>
              {title}
            </MakeText>
            <View style={{ width: 46 }} />
          </View>
          {children}
        </View>
      </ScrollView>
    </MakeScreen>
  );
}

export function ProgressIntro({ heading, subtitle }: { heading: string; subtitle: string }) {
  return (
    <View style={{ gap: 8, paddingBottom: 20 }}>
      <MakeText accessibilityRole="header" weight="bold" style={{ fontSize: 25 }}>{heading}</MakeText>
      <MakeText tone="secondary" style={{ fontSize: 15, lineHeight: 22 }}>{subtitle}</MakeText>
    </View>
  );
}
