import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';

import { MakeDifficultyMeter, levelSpoken } from '../../../components/make/MakeIndicators';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { radius, size, space, type as typeScale } from '../../../theme/tokens';

/**
 * One difficulty choice (design system ChoiceTile with a DifficultyMeter): the level's name, six
 * rising bars and, when chosen, a 2px accent border plus a check, so the choice never rests on
 * colour alone (rule X3). Spoken as "Skilled, level 2 of 6".
 */
export function LevelTile({
  name,
  level,
  selected,
  compact,
  detail,
  detailId,
  onPress,
  testID,
}: {
  name: string;
  /** 1–6, Novice to Ultimate. */
  level: number;
  selected: boolean;
  /** Short screens: the 56px tile instead of 64. */
  compact?: boolean;
  /** An extra line for variants that show a clue count ("34 clues"). */
  detail?: string | null;
  detailId?: string;
  onPress: () => void;
  testID?: string;
}) {
  const { theme } = useMakeTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={levelSpoken(level)}
      accessibilityHint={detail ?? undefined}
      accessibilityState={{ selected }}
      {...(Platform.OS === 'web'
        ? ({ 'aria-pressed': selected, 'aria-describedby': detail ? detailId : undefined } as unknown as object)
        : null)}
      onPress={onPress}
      style={(state) => {
        const hovered = Platform.OS === 'web' && Boolean((state as { hovered?: boolean }).hovered);
        return {
          flex: 1,
          minHeight: compact ? size.row : space[16],
          borderRadius: radius.md,
          borderWidth: selected ? 2 : 1,
          borderColor: selected ? theme.accent : theme.control.border,
          // The 2px border takes one more pixel than the 1px one: give it back so the text never moves.
          paddingHorizontal: selected ? space[4] - 1 : space[4],
          paddingVertical: selected ? space[2] - 1 : space[2],
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[2],
          backgroundColor: state.pressed || hovered ? theme.card.hoverBackground : theme.card.background,
        };
      }}
    >
      <View style={{ flex: 1, minWidth: 0, gap: space[1] }}>
        <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>{name}</MakeText>
        <MakeDifficultyMeter level={level} color={selected ? theme.accent : theme.text.primary} />
        {detail ? (
          <MakeText nativeID={detailId} style={[typeScale.footnote, { color: theme.text.muted }]}>
            {detail}
          </MakeText>
        ) : null}
      </View>
      {selected ? <Check size={size.icon} color={theme.accent} /> : null}
    </Pressable>
  );
}
