import React from 'react';
import { Modal, Pressable, SafeAreaView, ScrollView, useWindowDimensions, View } from 'react-native';
import { X } from 'lucide-react-native';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';

/** Keep the action in reach while longer content scrolls, including in landscape. */
export function Sheet({ title, onClose, children, footer }: {
  title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode;
}) {
  const { theme } = useMakeTheme();
  const { width, height } = useWindowDimensions();
  const floating = width >= 620 && height >= 540;
  const compact = height < 680;
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, justifyContent: floating ? 'center' : 'flex-end', alignItems: 'center',
        backgroundColor: 'rgba(0, 10, 16, 0.64)' }}>
        <Pressable accessible={false} onPress={onClose} style={{ position: 'absolute', inset: 0 }} />
        <View style={{ width: '100%', maxWidth: 480, maxHeight: floating ? '94%' : '100%',
          borderTopLeftRadius: 26, borderTopRightRadius: 26, borderBottomLeftRadius: floating ? 26 : 0,
          borderBottomRightRadius: floating ? 26 : 0, backgroundColor: theme.backgroundGradient[0],
          paddingHorizontal: width < 360 ? 16 : 24, paddingTop: compact ? 6 : 14, paddingBottom: compact ? 12 : 22 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: compact ? 4 : 12 }}>
            <MakeText accessibilityRole="header" weight="bold" style={{ flex: 1, fontSize: 24, letterSpacing: -0.6 }}>{title}</MakeText>
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10 }}>
              <X color={theme.text.secondary} size={22} />
            </Pressable>
          </View>
          <ScrollView key={title} style={{ flexShrink: 1, flexGrow: 0 }} contentContainerStyle={{ padding: 3 }}>
            {children}
          </ScrollView>
          {footer ? <View style={{ marginTop: compact ? 8 : 16 }}>{footer}</View> : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}
