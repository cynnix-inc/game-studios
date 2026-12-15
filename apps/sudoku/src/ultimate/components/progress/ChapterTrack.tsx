import React from 'react';
import { View } from 'react-native';
import { Check, Image as SceneIcon, Moon, Mountain } from 'lucide-react-native';

import { MakeCard } from '../../../components/make/MakeCard';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { radius, size, space, type as typeScale } from '../../../theme/tokens';

function Reward({ icon: Icon, needed, text, earned }: {
  icon: React.ComponentType<{ size?: number; color?: string }>;
  needed: number;
  text: string;
  earned: boolean;
}) {
  const { theme } = useMakeTheme();
  const Mark = earned ? Check : Icon;
  return (
    <View
      accessible
      accessibilityLabel={`${needed} chapters: ${text}${earned ? '. Earned' : ''}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}
    >
      <Mark size={size.icon} color={earned ? theme.accent : theme.text.secondary} />
      <MakeText style={[typeScale.callout, { color: theme.text.primary, flex: 1 }]}>
        <MakeText style={[typeScale.callout, { fontWeight: '700', color: theme.text.primary }]}>{needed} chapters</MakeText>
        {' · ' + text + (earned ? ' · Earned' : '')}
      </MakeText>
    </View>
  );
}

/**
 * Journey's course at a glance (design system ChapterTrack): the count, six visible chapter
 * spaces, and the two rewards they lead to. The spaces are decoration; the count carries the
 * meaning.
 */
export function ChapterTrack({ passed, total = 6 }: { passed: number; total?: number }) {
  const { theme } = useMakeTheme();
  return (
    <MakeCard style={{ padding: space[4], gap: space[3] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
        <MakeText accessibilityRole="header" style={[typeScale.title3, { flex: 1, color: theme.text.primary }]}>
          {passed} of {total} chapters complete
        </MakeText>
        <Mountain size={size.iconLg} color={theme.text.secondary} />
      </View>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ flexDirection: 'row', gap: space[2] }}
      >
        {Array.from({ length: total }, (_, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: 8,
              borderRadius: radius.full,
              borderWidth: 1,
              borderColor: i < passed ? theme.accent : theme.control.border,
              backgroundColor: i < passed ? theme.accent : 'transparent',
            }}
          />
        ))}
      </View>
      <View style={{ gap: space[2] }}>
        <Reward icon={SceneIcon} needed={3} text="Choose a Home scene" earned={passed >= 3} />
        <Reward icon={Moon} needed={6} text="Unlock Moonlit Bridge" earned={passed >= 6} />
      </View>
    </MakeCard>
  );
}
