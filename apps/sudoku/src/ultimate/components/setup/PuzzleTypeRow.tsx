import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Check, ChevronRight } from 'lucide-react-native';

import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { opacity, size, space, type as typeScale } from '../../../theme/tokens';
import type { PlayVariant } from '../../screens/game/variantRules';
import { PuzzleTypeMap } from './PuzzleTypeMap';

/**
 * One choice in the puzzle-type list: the layout drawing, the type's name and its rule. The chosen
 * type has a lighter ground, an accent drawing and a check; the others show an arrow (rule X3).
 * Put rows inside a MakeListGroup.
 */
export function PuzzleTypeRow({
  variant,
  title,
  spokenName,
  rule,
  chosen,
  onPress,
}: {
  variant: PlayVariant;
  /** The name shown in the row. */
  title: string;
  /** The full name for screen readers, e.g. "Killer Sudoku". */
  spokenName: string;
  rule: string;
  chosen: boolean;
  onPress: () => void;
}) {
  const { theme } = useMakeTheme();
  const ruleId = `rule-${variant}`;
  return (
    <Pressable
      testID={`puzzle-type-${variant}`}
      accessibilityRole="button"
      accessibilityLabel={`Choose ${spokenName}`}
      accessibilityHint={chosen ? `Current choice. ${rule}` : rule}
      accessibilityState={{ selected: chosen }}
      {...(Platform.OS === 'web' ? ({ 'aria-pressed': chosen, 'aria-describedby': ruleId } as unknown as object) : null)}
      onPress={onPress}
      style={(state) => ({ opacity: state.pressed ? opacity.pressed : 1 })}
    >
      {(state) => {
        const hovered = Platform.OS === 'web' && Boolean((state as { hovered?: boolean }).hovered);
        return (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[3],
              minHeight: size.row + space[8],
              paddingVertical: space[3],
              paddingHorizontal: space[3],
              backgroundColor: chosen || hovered ? theme.card.hoverBackground : 'transparent',
            }}
          >
            <PuzzleTypeMap variant={variant} color={chosen ? theme.accent : theme.text.secondary} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>{title}</MakeText>
              <MakeText nativeID={ruleId} style={[typeScale.callout, { color: theme.text.secondary }]}>
                {rule}
              </MakeText>
            </View>
            {chosen ? (
              <Check size={size.icon} color={theme.accent} />
            ) : (
              <ChevronRight size={size.icon} color={theme.text.muted} />
            )}
          </View>
        );
      }}
    </Pressable>
  );
}
