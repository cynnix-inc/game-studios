import React from 'react';
import { Platform, Pressable, View, type PressableStateCallbackType } from 'react-native';
import { BarChart3, Calendar, CalendarDays, ChevronRight, Image as ImageIcon, Settings2, Trophy, User } from 'lucide-react-native';

import { MakeButton } from '../../../components/make/MakeButton';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { opacity, radius, size, space, type as typeScale } from '../../../theme/tokens';
import type { UltimateScreen } from '../../navigation/UltimateNavState';

type WebState = PressableStateCallbackType & { hovered?: boolean };
const isHovered = (state: PressableStateCallbackType) => Platform.OS === 'web' && Boolean((state as WebState).hovered);
const pointer = Platform.OS === 'web' ? ({ cursor: 'pointer' } as unknown as object) : null;

/**
 * Settings and Sign in (or Profile), top right of Home: plain buttons with their label always
 * visible, Settings first and the account last, at the far right. On a phone they sit over the
 * painting with the label under the icon; on wide screens the label sits beside the icon.
 */
export function HomeShortcuts({ stacked, onSettings, account }: {
  stacked: boolean;
  onSettings: () => void;
  /** Null hides it (no backend configured): Settings then sits at the far right. */
  account: { title: string; label: string; hint?: string; onPress: () => void } | null;
}) {
  const { theme } = useMakeTheme();
  const ink = stacked ? theme.scene.ink : theme.text.primary;
  const labelStyle = { ...typeScale.caption, color: ink };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: stacked ? 0 : space[3] }}>
      <MakeButton title="Settings" variant="plain" stack={stacked} accessibilityLabel="Settings" titleStyle={labelStyle}
        leftIcon={<Settings2 size={size.icon} color={ink} />} onPress={onSettings} />
      {account ? (
        <MakeButton title={account.title} variant="plain" stack={stacked} accessibilityLabel={account.label}
          accessibilityHint={account.hint} titleStyle={labelStyle}
          leftIcon={<User size={size.icon} color={ink} />} onPress={account.onPress} />
      ) : null}
    </View>
  );
}

/**
 * The scene's name on a small button over the water. It opens the scene collection, the same
 * picker as Settings (rule X6).
 */
export function SceneChip({ name, onPress }: { name: string; onPress: () => void }) {
  const { theme } = useMakeTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={'Change scene, ' + name} onPress={onPress}
      style={(state) => [{
        minHeight: size.touch, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[4],
        borderRadius: radius.full, borderWidth: 1, borderColor: theme.button.border, backgroundColor: theme.scene.chip,
        opacity: state.pressed ? opacity.pressed : 1,
      }, pointer]}>
      <ImageIcon size={size.icon} color={theme.scene.ink} />
      <MakeText style={[typeScale.callout, { color: theme.scene.ink }]}>{name}</MakeText>
    </Pressable>
  );
}

/**
 * The Daily Challenge entry (design system DailyButton): a wide secondary button that says what
 * today's puzzle is and when the next one arrives. Spoken as one button.
 */
export function DailyButton({ title, detail, date, spoken, disabled, onPress }: {
  title: string; detail: string; date: string; spoken: string; disabled?: boolean; onPress: () => void;
}) {
  const { theme } = useMakeTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={spoken} disabled={disabled} onPress={onPress}
      style={(state) => [{
        flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[3], paddingHorizontal: space[5],
        borderRadius: radius.full, borderWidth: 1, borderColor: theme.button.border,
        backgroundColor: isHovered(state) && !disabled && !state.pressed ? theme.button.secondaryBackgroundHover : theme.button.secondaryBackground,
        opacity: disabled ? opacity.disabled : state.pressed ? opacity.pressed : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
      } as object]}>
      <CalendarDays size={size.iconLg} color={theme.text.primary} />
      <View style={{ flex: 1, minWidth: 0, gap: space[1] }}>
        <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>{title}</MakeText>
        <MakeText testID="home-daily-summary" style={[typeScale.footnote, { color: theme.text.secondary, fontVariant: ['tabular-nums'] }]}>
          {detail}
        </MakeText>
      </View>
      {date ? <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{date}</MakeText> : null}
      <ChevronRight size={size.iconSm} color={theme.text.secondary} />
    </Pressable>
  );
}

const footer = [
  { title: 'Progress', screen: 'stats', icon: BarChart3 },
  { title: 'Archive', screen: 'dailyChallenges', icon: Calendar },
  { title: 'Rankings', screen: 'leaderboard', icon: Trophy },
] as const;

/** Progress, Archive and Rankings under a hairline: icon over a label, never icons alone. */
export function FooterNav({ onNavigate }: { onNavigate: (screen: UltimateScreen) => void }) {
  const { theme } = useMakeTheme();
  return (
    <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: theme.card.border }}>
      {footer.map(({ title, screen, icon: Icon }) => (
        <Pressable key={screen} accessibilityRole="button" accessibilityLabel={title} onPress={() => onNavigate(screen)}
          style={(state) => [{
            flex: 1, minWidth: 72, minHeight: size.row, gap: space[2], paddingVertical: space[2], alignItems: 'center', justifyContent: 'center',
            backgroundColor: isHovered(state) ? theme.card.hoverBackground : 'transparent',
            opacity: state.pressed ? opacity.pressed : 1,
          }, pointer]}>
          <Icon size={size.iconLg} color={theme.accent} />
          <MakeText style={[typeScale.caption, { color: theme.text.secondary }]}>{title}</MakeText>
        </Pressable>
      ))}
    </View>
  );
}
