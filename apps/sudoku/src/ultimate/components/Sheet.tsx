import React from 'react';
import { Modal, Pressable, SafeAreaView, ScrollView, useWindowDimensions, View } from 'react-native';
import { ChevronLeft, X } from 'lucide-react-native';

import { MakeIconButton } from '../../components/make/MakeIconButton';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { breakpoint, radius, size, space, type as typeScale } from '../../theme/tokens';
import { FeedbackButton } from '../sendFeedback/FeedbackButton';

/**
 * A panel over the current screen for a short task (design system Sheet). Bottom sheet on phones,
 * floating from 620 wide and 540 tall. Keeps the action in reach while longer content scrolls.
 *
 * Close (an X) dismisses the whole task and returns to where the player was. A step inside the task
 * (puzzle type inside New Game) also gets a Back arrow that returns to the previous step (rule X1).
 */
export function Sheet({
  title,
  onClose,
  onBack,
  backLabel = 'Back',
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  /** Show a Back arrow before the title that returns to the previous step of this task. */
  onBack?: () => void;
  backLabel?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const { theme } = useMakeTheme();
  const { width, height } = useWindowDimensions();
  const floating = width >= breakpoint.sheetFloat && height >= 540;
  const compact = height < 680;
  const corner = radius.xl;
  return (
    <Modal visible transparent animationType="none" onRequestClose={onBack ?? onClose}>
      <SafeAreaView
        style={{
          flex: 1,
          justifyContent: floating ? 'center' : 'flex-end',
          alignItems: 'center',
          backgroundColor: theme.scrim,
        }}
      >
        <Pressable accessible={false} onPress={onClose} style={{ position: 'absolute', inset: 0 }} />
        <View
          style={{
            width: '100%',
            maxWidth: size.sheet,
            maxHeight: floating ? '94%' : '100%',
            borderTopLeftRadius: corner,
            borderTopRightRadius: corner,
            borderBottomLeftRadius: floating ? corner : 0,
            borderBottomRightRadius: floating ? corner : 0,
            backgroundColor: theme.bg,
            paddingHorizontal: width < 360 ? space[4] : space[6],
            paddingTop: compact ? space[1] : space[3],
            paddingBottom: compact ? space[3] : space[6],
            ...(floating ? ({ boxShadow: '0 20px 50px rgba(0, 0, 0, 0.25)' } as unknown as object) : null),
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1], marginBottom: compact ? space[1] : space[3] }}>
            {onBack ? (
              <MakeIconButton
                testID="sheet-back"
                accessibilityLabel={backLabel}
                onPress={onBack}
                icon={<ChevronLeft size={size.iconLg} color={theme.text.primary} />}
                style={{ marginLeft: -space[3] }}
              />
            ) : null}
            <MakeText accessibilityRole="header" style={[typeScale.title2, { flex: 1, color: theme.text.primary }]}>
              {title}
            </MakeText>
            <FeedbackButton place={title} />
            <MakeIconButton
              testID="sheet-close"
              accessibilityLabel="Close"
              onPress={onClose}
              icon={<X color={theme.text.secondary} size={size.iconLg} />}
              style={{ marginRight: -space[3] }}
            />
          </View>
          <ScrollView key={title} style={{ flexShrink: 1, flexGrow: 0 }} contentContainerStyle={{ padding: 3 }}>
            {children}
          </ScrollView>
          {footer ? <View style={{ marginTop: compact ? space[2] : space[4] }}>{footer}</View> : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}
