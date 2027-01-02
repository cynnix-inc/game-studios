import React from 'react';
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import Svg, { Path, type SvgProps } from 'react-native-svg';

import { MakeIconButton } from '../../components/make/MakeIconButton';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { radius, size, space, type as typeScale } from '../../theme/tokens';
import { FEEDBACK_BUTTON } from './picture';
import { openFeedback, useFeedback } from './useFeedback';

/** The round speech bubble of the app this was ported from, so the button looks the same in both. */
export function FeedbackIcon({ size: side = size.iconLg, color, ...rest }: SvgProps & { size?: number; color: string }) {
  return (
    <Svg {...rest} width={side} height={side} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M20.5 11.5a8 8 0 0 1-8.2 7.8 9 9 0 0 1-3.6-.8L4 20l1.3-4a7.4 7.4 0 0 1-1.2-4.2A8 8 0 0 1 12.3 4a8 8 0 0 1 8.2 7.5z" />
      <Path d="M8.8 10.3h7M8.8 13.6h4.4" />
    </Svg>
  );
}

/** On Home's painting: a small dark disc like the one with the player's initials beside it. */
function IconOnArt(rest: ViewProps) {
  const { theme } = useMakeTheme();
  return (
    <View {...rest} style={{
      width: space[8], height: space[8], borderRadius: radius.full, borderWidth: 1, borderColor: theme.button.border,
      backgroundColor: theme.scene.chip, alignItems: 'center', justifyContent: 'center',
    }}>
      <FeedbackIcon size={size.icon} color={theme.scene.ink} />
    </View>
  );
}

/** How many answers are waiting to be read: solid, and ringed by what's behind it, so it stands out everywhere. */
function UnreadCount({ count, fill, ink, ring }: { count: number; fill: string; ink: string; ring: string }) {
  return (
    <View testID="feedback-unread" pointerEvents="none" aria-hidden style={{
      position: 'absolute', top: -space[1], right: -space[1], minWidth: 22, height: 22, paddingHorizontal: 3,
      borderRadius: radius.full, borderWidth: 2, borderColor: ring, backgroundColor: fill,
      alignItems: 'center', justifyContent: 'center',
    }}>
      <MakeText style={[typeScale.caption, { color: ink, fontVariant: ['tabular-nums'] }]}>{Math.min(count, 9)}</MakeText>
    </View>
  );
}

/** Whether this device has the button: most players never do. */
export const useHasFeedback = (): boolean => useFeedback((s) => s.access !== null);

/**
 * Send feedback, in the top row of every screen, for the players its owner picked. For everyone else
 * it is nothing at all, and takes no room. `place` is the title of the screen it's on, so the item
 * says where it came from. Its contrast is held by contrast.test.ts.
 */
export function FeedbackButton({ place, filled = false, overArt = false, ring, style }: {
  place: string;
  /** With a fill and an outline, beside the game's Pause. */
  filled?: boolean;
  /** On Home's painting: the scene's own colours, on a disc of its dark chip, whatever is painted there. */
  overArt?: boolean;
  /** What the button lies on, when that isn't the page. */
  ring?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useMakeTheme();
  const unread = useFeedback((s) => s.unread);
  if (!useHasFeedback()) return null;
  const { scene, button } = theme;
  return (
    <View {...FEEDBACK_BUTTON} style={style}>
      <MakeIconButton
        testID="send-feedback"
        filled={filled}
        accessibilityLabel={unread ? `Send feedback, ${unread} ${unread === 1 ? 'answer' : 'answers'} to read` : 'Send feedback'}
        accessibilityHint="Takes a picture of this screen, to circle something on and say what should change"
        onPress={() => openFeedback(place)}
        icon={overArt ? <IconOnArt /> : <FeedbackIcon color={theme.accent} />}
      />
      {unread ? (
        overArt ? <UnreadCount count={unread} fill={scene.ink} ink={scene.chip} ring={scene.chip} />
          : <UnreadCount count={unread} fill={button.primary} ink={button.textOnPrimary} ring={ring ?? theme.bg} />
      ) : null}
    </View>
  );
}
