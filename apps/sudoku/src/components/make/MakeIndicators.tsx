import React from 'react';
import { Platform, View } from 'react-native';
import { AlertTriangle, Info } from 'lucide-react-native';

import { radius, size, space, type as typeScale } from '../../theme/tokens';
import { MakeText } from './MakeText';
import { useMakeTheme } from './MakeThemeProvider';

const LEVEL_NAMES = ['Novice', 'Skilled', 'Advanced', 'Expert', 'Fiendish', 'Ultimate'] as const;

function hidden(): object {
  return Platform.OS === 'web' ? ({ 'aria-hidden': true } as unknown as object) : {};
}

/**
 * A thin bar showing how far along something is (design system ProgressBar). Always pair it with
 * the numbers in words ("12 of 50"): the bar alone is not enough.
 */
export function MakeProgressBar({ value, max, testID }: { value: number; max: number; testID?: string }) {
  const { theme } = useMakeTheme();
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      {...hidden()}
      style={{ height: 8, borderRadius: radius.full, backgroundColor: theme.control.track, overflow: 'hidden' }}
    >
      <View style={{ width: `${pct * 100}%`, height: '100%', borderRadius: radius.full, backgroundColor: theme.accent }} />
    </View>
  );
}

/**
 * Six rising bars for a puzzle's level (design system DifficultyMeter), always next to the level's
 * name. Spoken as "Skilled, level 2 of 6" by whoever places it; the bars themselves are hidden.
 */
export function MakeDifficultyMeter({ level, color, trackColor }: { level: number; color?: string; trackColor?: string }) {
  const { theme } = useMakeTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      {...hidden()}
      style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 14 }}
    >
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <View
          key={i}
          style={{
            width: 3,
            height: 4 + i * 2,
            borderRadius: 1,
            backgroundColor: i < level ? (color ?? theme.accent) : (trackColor ?? theme.control.track),
          }}
        />
      ))}
    </View>
  );
}

/** "Skilled, level 2 of 6": the spoken form of a level, for whatever holds the meter. */
export function levelSpoken(level: number): string {
  const name = LEVEL_NAMES[Math.max(0, Math.min(5, level - 1))] ?? 'Novice';
  return `${name}, level ${level} of 6`;
}

/**
 * Short bars under a step count ("Step 1 of 3"): Practice and How to play. Done and current steps
 * are `accent`, the rest `border-control`.
 */
export function MakeStepBars({ step, total }: { step: number; total: number }) {
  const { theme } = useMakeTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      {...hidden()}
      style={{ flexDirection: 'row', gap: space[2] }}
    >
      {Array.from({ length: total }, (_, i) => (
        <View
          key={i}
          style={{ flex: 1, height: space[1], borderRadius: radius.full, backgroundColor: i < step ? theme.accent : theme.control.border }}
        />
      ))}
    </View>
  );
}

/**
 * An inline message that stays until the situation changes (design system Notice). Say what
 * happened and what happens next; no blame, no codes. `error` is announced as an alert.
 */
export function MakeNotice({
  tone = 'info',
  title,
  detail,
  icon,
  action,
  testID,
}: {
  tone?: 'info' | 'error';
  title: string;
  detail?: string;
  icon?: React.ComponentType<{ size?: number; color?: string }>;
  /** One button beside the message (Retry, Sign in). */
  action?: React.ReactNode;
  testID?: string;
}) {
  const { theme } = useMakeTheme();
  const error = tone === 'error';
  const Icon = icon ?? (error ? AlertTriangle : Info);
  return (
    <View
      testID={testID}
      accessibilityRole={error ? 'alert' : undefined}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: space[3],
        paddingVertical: space[3],
        paddingHorizontal: space[4],
        borderWidth: 1,
        borderRadius: radius.md,
        borderColor: error ? theme.danger.border : theme.card.border,
        backgroundColor: error ? theme.danger.surface : theme.card.background,
      }}
    >
      <View style={{ marginTop: 1 }}>
        <Icon aria-hidden size={size.icon} color={error ? theme.danger.text : theme.accent} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>{title}</MakeText>
        {detail ? <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{detail}</MakeText> : null}
      </View>
      {action ? <View style={{ alignSelf: 'center' }}>{action}</View> : null}
    </View>
  );
}
