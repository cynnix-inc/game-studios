import React from 'react';
import { Platform, Pressable, View, type PressableStateCallbackType, type ViewProps } from 'react-native';
import { BarChart3, Calendar, CalendarDays, ChevronRight, Image as ImageIcon, Settings, Trophy, User } from 'lucide-react-native';

import { MakeButton } from '../../../components/make/MakeButton';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { playerInitials } from '../../../services/playerInitials';
import { opacity, radius, size, space, type as typeScale } from '../../../theme/tokens';
import type { UltimateScreen } from '../../navigation/UltimateNavState';

type WebState = PressableStateCallbackType & { hovered?: boolean };
const isHovered = (state: PressableStateCallbackType) => Platform.OS === 'web' && Boolean((state as WebState).hovered);
const pointer = Platform.OS === 'web' ? ({ cursor: 'pointer' } as unknown as object) : null;

/** The signed-in player's initials in a small disc, on the painting (phone) or on the page (wide). */
function PlayerBadge({ name, overArt, ...rest }: ViewProps & { name: string; overArt: boolean }) {
  const { theme } = useMakeTheme();
  return (
    <View {...rest} style={{
      width: space[8], height: space[8], borderRadius: radius.full, borderWidth: 1, borderColor: theme.button.border,
      backgroundColor: overArt ? theme.scene.chip : theme.button.secondaryBackground, alignItems: 'center', justifyContent: 'center',
    }}>
      <MakeText style={[typeScale.caption, { color: overArt ? theme.scene.ink : theme.text.primary }]}>{playerInitials(name)}</MakeText>
    </View>
  );
}

/**
 * The player's corner, top right of Home (decision D16). Signed in, it shows their initials and the
 * name they have in Rankings, never the email: whoever is beside them sees this screen. Otherwise
 * it is the person icon and `title`. On a phone it sits over the painting with the label underneath;
 * on wide screens the label is beside it. It takes the room the game's name leaves, so a long
 * player name is cut short and the game's name never has to wrap for it.
 * `beside` stands left of it: Send feedback, for the few players who have that (decision D17).
 */
export function AccountButton({ stacked, name, title, label, hint, beside, onPress }: {
  stacked: boolean;
  name?: string | null;
  title: string;
  label: string;
  hint?: string;
  beside?: React.ReactNode;
  onPress: () => void;
}) {
  const { theme } = useMakeTheme();
  const ink = stacked ? theme.scene.ink : theme.text.primary;
  // The scene chip's ground behind words on the painting: this low, the fade alone does not carry
  // them on the brighter scenes, or on any scene on a short phone.
  const plate = { backgroundColor: theme.scene.chip, borderRadius: radius.full, paddingHorizontal: space[2], paddingVertical: 2 };
  return (
    <View style={{ flexGrow: 1, flexShrink: 0, flexBasis: space[12] + (beside ? size.touch : 0), flexDirection: 'row', justifyContent: 'flex-end', alignItems: stacked ? 'flex-start' : 'center' }}>
      {beside}
      <MakeButton title={name ?? title} titleLines={1} variant="plain" stack={stacked} accessibilityLabel={label} accessibilityHint={hint}
        titleStyle={{ ...typeScale.caption, color: ink, ...(stacked ? plate : null) }} contentGap={stacked ? 2 : undefined}
        contentStyle={stacked ? { paddingHorizontal: 0, paddingVertical: name ? 0 : space[1] } : undefined}
        style={{ minWidth: size.touch, maxWidth: stacked ? space[16] * 2 : undefined, flexShrink: 1 }} onPress={onPress}
        leftIcon={name ? <PlayerBadge name={name} overArt={stacked} /> : <User size={size.icon} color={ink} />} />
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
  { title: 'Settings', screen: 'settings', icon: Settings },
] as const;

/** Progress, Archive, Rankings and Settings under a hairline: icon over a label, never icons alone. */
export function FooterNav({ onNavigate }: { onNavigate: (screen: UltimateScreen) => void }) {
  const { theme } = useMakeTheme();
  return (
    <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: theme.card.border }}>
      {footer.map(({ title, screen, icon: Icon }) => (
        <Pressable key={screen} accessibilityRole="button" accessibilityLabel={title} onPress={() => onNavigate(screen)}
          style={(state) => [{
            flex: 1, minWidth: size.touch, minHeight: size.row, gap: space[2], paddingVertical: space[2], alignItems: 'center', justifyContent: 'center',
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
