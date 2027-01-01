import React from 'react';
import { View } from 'react-native';
import { Grid3x3, Lock, UserRound, type LucideIcon } from 'lucide-react-native';

import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { size, space, type as typeScale } from '../../../theme/tokens';

/**
 * The selected-square readout (design system PlayInfo): a row between two hairlines, the place on
 * the left after an accent Grid3x3, what is in the square on the right. A second way to check where
 * the next digit will land. Short-lived news (a finished row, possible digits, Lock mode) takes the
 * right-hand side in accent instead, so the slot never shows two things.
 */
export function PlayReadout({ where, what, news, icon, tight = false }: {
  where: string;
  what: string | null;
  /** Replaces `what` in accent and is announced. */
  news?: string | null;
  icon?: 'square' | 'lock' | 'player';
  tight?: boolean;
}) {
  const { theme } = useMakeTheme();
  const Icon: LucideIcon = icon === 'lock' ? Lock : icon === 'player' ? UserRound : Grid3x3;
  const right = news ?? what;
  return (
    <View
      testID="play-readout"
      accessible
      accessibilityLabel={[where, right].filter(Boolean).join('. ')}
      accessibilityLiveRegion={news ? 'polite' : 'none'}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: space[2],
        paddingVertical: tight ? space[2] : space[3],
        borderTopWidth: 1,
        borderBottomWidth: 1,
        borderColor: theme.card.border,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], flexShrink: 1, minWidth: 0 }}>
        <Icon aria-hidden size={size.icon} color={theme.accent} />
        <MakeText numberOfLines={1} style={[typeScale.callout, { color: theme.text.secondary, flexShrink: 1 }]}>{where}</MakeText>
      </View>
      {right ? (
        <MakeText
          numberOfLines={1}
          style={[typeScale.callout, news
            ? { color: theme.accent, fontWeight: '600', flexShrink: 1, textAlign: 'right' }
            : { color: theme.text.secondary, flexShrink: 0 }]}
        >
          {right}
        </MakeText>
      ) : null}
    </View>
  );
}
