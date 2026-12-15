import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Check, ChevronRight, Lock } from 'lucide-react-native';

import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { opacity, radius, size, space, type as typeScale } from '../../../theme/tokens';

type WebState = { pressed: boolean; hovered?: boolean };

/**
 * One numbered row of the Journey course (design system ChapterTrack: `us-chapter-no`): a 32px
 * square number in a straight column, the name in `headline`, one `callout` line under it, and on
 * the right a word for the state (Complete, Passed, Locked) so it never relies on colour or an
 * icon alone (rule X3). The recommended chapter's number is filled `primary`.
 */
export function ChapterRow({
  number,
  title,
  subtitle,
  status,
  recommended = false,
  disabled = false,
  last = false,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: {
  number: string;
  title: string;
  subtitle?: string;
  /** Printed word on the right: "Complete", "Passed", "Locked". */
  status?: 'Complete' | 'Passed' | 'Locked';
  recommended?: boolean;
  disabled?: boolean;
  last?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
}) {
  const { theme } = useMakeTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={(state) => ({ opacity: disabled ? opacity.disabled : state.pressed ? opacity.pressed : 1 })}
    >
      {(state) => {
        const hovered = Platform.OS === 'web' && Boolean((state as WebState).hovered);
        return (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[3],
              minHeight: 64,
              paddingVertical: space[3],
              paddingHorizontal: space[4],
              borderBottomWidth: last ? 0 : 1,
              borderBottomColor: theme.card.border,
              backgroundColor: hovered && !disabled ? theme.card.hoverBackground : 'transparent',
            }}
          >
            <View
              style={{
                width: size.touch - 12,
                height: size.touch - 12,
                borderRadius: radius.sm,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: recommended ? theme.button.primary : theme.input.background,
              }}
            >
              <MakeText
                style={[
                  typeScale.callout,
                  { fontWeight: '600', fontVariant: ['tabular-nums'], color: recommended ? theme.button.textOnPrimary : theme.accent },
                ]}
              >
                {number}
              </MakeText>
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>{title}</MakeText>
              {subtitle ? <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{subtitle}</MakeText> : null}
            </View>
            {status ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
                {status === 'Locked' ? (
                  <Lock size={16} color={theme.text.secondary} />
                ) : (
                  <Check size={16} color={theme.accent} strokeWidth={2.5} />
                )}
                <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{status}</MakeText>
              </View>
            ) : null}
            {disabled ? null : <ChevronRight size={size.icon} color={theme.text.muted} />}
          </View>
        );
      }}
    </Pressable>
  );
}
