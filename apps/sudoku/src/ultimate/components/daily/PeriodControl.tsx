import React from 'react';
import { Pressable, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';

import { MakeIconButton } from '../../../components/make/MakeIconButton';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { size, space, type as typeScale } from '../../../theme/tokens';

/**
 * Previous and next arrows around the month (Daily) or the day (Rankings) on show: design system
 * PeriodControl. The arrows belong only to this date, so a player can tell how to move one step.
 *
 * The next arrow stays in place when disabled so the title never moves.
 */
export function PeriodControl({
  title,
  titleSpoken,
  subtitle,
  action,
  previousLabel,
  nextLabel,
  onPrevious,
  onNext,
}: {
  title: string;
  /** Spoken form of the title when the printed one is shortened ("July 31, 2026" for "Jul 31, 2026"). */
  titleSpoken?: string;
  /** One quiet line under the title: the count on Daily, the weekday on Rankings. */
  subtitle: string;
  /** A small link on the subtitle line, shown only when the player is away from today. */
  action?: { label: string; accessibilityLabel: string; onPress: () => void };
  previousLabel: string;
  nextLabel: string;
  onPrevious?: () => void;
  onNext?: () => void;
}) {
  const { theme } = useMakeTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      <MakeIconButton
        accessibilityLabel={previousLabel}
        disabled={!onPrevious}
        onPress={onPrevious}
        icon={<ChevronLeft size={size.iconLg} color={onPrevious ? theme.text.primary : theme.text.muted} />}
      />
      <View style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 2 }}>
        <MakeText
          accessibilityRole="header"
          accessibilityLabel={titleSpoken}
          style={[typeScale.title1, { color: theme.text.primary, textAlign: 'center' }]}
        >
          {title}
        </MakeText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', columnGap: space[2] }}>
          <MakeText style={[typeScale.callout, { color: theme.text.secondary, textAlign: 'center' }]}>{subtitle}</MakeText>
          {action ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={action.accessibilityLabel}
              hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
              onPress={action.onPress}
            >
              <MakeText style={[typeScale.callout, { color: theme.accent, fontWeight: '600' }]}>{action.label}</MakeText>
            </Pressable>
          ) : null}
        </View>
      </View>
      <MakeIconButton
        accessibilityLabel={nextLabel}
        disabled={!onNext}
        onPress={onNext}
        icon={<ChevronRight size={size.iconLg} color={onNext ? theme.text.primary : theme.text.muted} />}
      />
    </View>
  );
}
