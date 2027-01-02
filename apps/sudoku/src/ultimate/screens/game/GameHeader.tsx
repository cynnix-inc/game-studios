import React from 'react';
import { View } from 'react-native';
import { Heart, Pause } from 'lucide-react-native';

import { MakeIconButton } from '../../../components/make/MakeIconButton';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { size, space, type as typeScale } from '../../../theme/tokens';
import { FeedbackButton, useHasFeedback } from '../../sendFeedback/FeedbackButton';

export type HeaderStat = {
  /** What is shown, e.g. "0" or "04:12". */
  value: string;
  /** The word under it: "Mistakes", "Lives", "Time". */
  label: string;
  /** What a screen reader says, e.g. "Lives: 2 of 3 remaining". */
  spoken: string;
  /** Limited lives show a filled heart beside the count. */
  heart?: boolean;
};

/**
 * The strip above the board (design system GameHeader): the full puzzle name in `title-3` with the
 * level or date under it, each number in `headline` over its word (so a zero never reads as an
 * alert), and a filled round Pause button, always right-most.
 */
export function GameHeader({ title, subtitle, stats, onPause, narrow = false }: {
  title: string;
  subtitle: string;
  stats: readonly HeaderStat[];
  onPause: () => void;
  /** Under 360 wide: smaller title and tighter gaps. The same with the feedback button beside Pause. */
  narrow?: boolean;
}) {
  const { theme } = useMakeTheme();
  const tight = useHasFeedback() || narrow;
  return (
    <View testID="game-header" style={{ flexDirection: 'row', alignItems: 'center', gap: tight ? space[2] : space[4], minHeight: 48 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <MakeText accessibilityRole="header" numberOfLines={1}
          style={[tight ? typeScale.headline : typeScale.title3, { color: theme.text.primary }]}>
          {title}
        </MakeText>
        <MakeText numberOfLines={1} style={[typeScale.callout, { color: theme.text.secondary }]}>{subtitle}</MakeText>
      </View>
      {stats.map((stat) => (
        <View key={stat.label} accessible accessibilityLabel={stat.spoken} style={{ alignItems: 'center', gap: space[1] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
            {stat.heart ? <Heart aria-hidden size={size.iconSm} color={theme.accentWarm} fill={theme.accentWarm} /> : null}
            <MakeText style={[typeScale.headline, { color: theme.text.primary, fontVariant: ['tabular-nums'] }]}>
              {stat.value}
            </MakeText>
          </View>
          <MakeText style={[typeScale.caption, { color: theme.text.secondary }]}>{stat.label}</MakeText>
        </View>
      ))}
      <FeedbackButton place={title} filled />
      <MakeIconButton
        filled
        accessibilityLabel="Pause game"
        accessibilityHint="Pauses the timer and opens help, settings and restart"
        onPress={onPause}
        icon={<Pause size={size.iconLg} color={theme.text.primary} />}
      />
    </View>
  );
}
