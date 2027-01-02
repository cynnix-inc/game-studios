import React from 'react';
import { View } from 'react-native';
import { ChevronLeft } from 'lucide-react-native';

import { size, space, type as typeScale } from '../../theme/tokens';
import { FeedbackButton, useHasFeedback } from '../../ultimate/sendFeedback/FeedbackButton';
import { MakeIconButton } from './MakeIconButton';
import { MakeText } from './MakeText';
import { useMakeTheme } from './MakeThemeProvider';

/**
 * The one header every full screen uses (design system ScreenHeader, rule X1): a back arrow, the
 * screen's own name, and at most one thing on the right.
 *
 * Back returns to the page that opened this one, keeping what was selected there. Its spoken label
 * names the destination ("Back to Home"); nothing extra is printed.
 */
export function MakeScreenHeader({
  title,
  onBack,
  backLabel = 'Back',
  trailing,
  centered = false,
  titleTestID,
}: {
  /** One or two words naming THIS screen, the same words as the button that opened it. */
  title: string;
  onBack?: () => void;
  /** Spoken label for the arrow: "Back", "Back to Home", "Back to Settings". */
  backLabel?: string;
  /** One text button with an icon, or a quiet status ("Step 1 of 3"). */
  trailing?: React.ReactNode;
  /** Progress keeps its calm centred title (D6). */
  centered?: boolean;
  titleTestID?: string;
}) {
  const { theme } = useMakeTheme();
  const hasFeedback = useHasFeedback();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 56 }}>
      {onBack ? (
        <MakeIconButton
          testID="screen-header-back"
          accessibilityLabel={backLabel}
          onPress={onBack}
          icon={<ChevronLeft size={size.iconLg} color={theme.text.primary} />}
          style={{ marginLeft: -space[2] }}
        />
      ) : null}
      <MakeText
        testID={titleTestID}
        accessibilityRole="header"
        numberOfLines={1}
        style={[
          centered ? typeScale.headline : typeScale.title2,
          { flex: 1, minWidth: 0, color: theme.text.primary, textAlign: centered ? 'center' : 'left' },
        ]}
      >
        {title}
      </MakeText>
      {trailing ?? (centered && onBack && !hasFeedback ? <View style={{ width: size.touch }} /> : null)}
      <FeedbackButton place={title} style={{ marginRight: centered ? 0 : -space[2] }} />
    </View>
  );
}
