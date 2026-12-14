import React from 'react';
import { Platform, Pressable, ScrollView, useWindowDimensions, View, type PressableProps } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { VARIANT_DEFINITIONS, type UltimateVariant } from '../variants';
import type { PlayVariant } from './game/variantRules';

export const playable = Object.values(VARIANT_DEFINITIONS)
  .filter((variant) => !variant.comingSoon)
  .sort((a, b) => a.popularityRank - b.popularityRank);

// Keep both halves of the Killer and Even/Odd rules visible before the player commits.
export const rules: Partial<Record<UltimateVariant, string>> = {
  classic: 'Use 1–9 once per row, column and box.',
  'sudoku-x': 'Both long diagonals also use 1–9.',
  killer: 'Match each cage total without repeats.',
  'even-odd': 'Circled cells are even. The rest are odd.',
  windoku: 'Four shaded boxes also use 1–9.',
} satisfies Record<PlayVariant, string>;

export function puzzleName(variant: UltimateVariant) {
  return VARIANT_DEFINITIONS[variant].name.replace(/ Sudoku$/, '');
}

// The two steps share one column. Let the whole screen scroll on short devices or with larger text.
export function FreePlayStep({
  title,
  heading,
  onBack,
  children,
  footer,
}: {
  title: string;
  heading: string;
  onBack: () => void;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  const { theme } = useMakeTheme();
  const { width, height } = useWindowDimensions();
  const compact = height < 740;
  return (
    <MakeScreen scroll={false} style={{ padding: 0 }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: width < 375 ? 16 : 24,
          paddingVertical: compact ? 12 : 24,
          alignItems: 'center',
        }}
      >
        <View style={{ width: '100%', maxWidth: 500, flexGrow: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <MakeButton
              title=""
              variant="ghost"
              elevation="flat"
              accessibilityLabel="Back"
              leftIcon={<ChevronLeft width={22} height={22} color={theme.text.primary} />}
              contentStyle={{ minHeight: 46, minWidth: 46 }}
              onPress={onBack}
            />
            <MakeText weight="semibold" style={{ flex: 1, fontSize: 18, textAlign: 'center' }}>
              {title}
            </MakeText>
            <View style={{ width: 46 }} />
          </View>
          <MakeText
            accessibilityRole="header"
            weight="bold"
            style={{
              fontSize: width >= 768 ? 32 : 28,
              letterSpacing: -0.9,
              marginTop: compact ? 16 : 36,
              marginBottom: compact ? 14 : 26,
            }}
          >
            {heading}
          </MakeText>
          {children}
          <View style={{ flexGrow: 1, minHeight: compact ? 16 : 24, maxHeight: 160 }} />
          {footer}
        </View>
      </ScrollView>
    </MakeScreen>
  );
}

export function FreePlayRow({ minHeight, divider = true, ...props }: PressableProps & { minHeight: number; divider?: boolean }) {
  const { theme } = useMakeTheme();
  return (
    <Pressable
      accessibilityRole="button"
      {...props}
      style={(state) => ({
        minHeight,
        paddingVertical: 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderTopWidth: divider ? 1 : 0,
        borderColor: theme.card.border,
        backgroundColor: state.pressed || ('hovered' in state && state.hovered) ? theme.card.hoverBackground : 'transparent',
      })}
    />
  );
}

export function UltimateVariantSelectScreen({
  onBack,
  onSelectVariant,
}: {
  onBack: () => void;
  onSelectVariant: (variant: UltimateVariant) => void;
}) {
  const { theme } = useMakeTheme();
  const { height } = useWindowDimensions();

  return (
    <FreePlayStep
      title="New game"
      heading="Choose Your Puzzle"
      onBack={onBack}
      footer={<MakeText tone="secondary" style={{ fontSize: 14 }}>Next, choose your difficulty.</MakeText>}
    >
      {playable.map(({ id, name, shortDescription }) => {
        const rule = rules[id] ?? shortDescription;
        const ruleId = `rule-${id}`;
        return (
          <FreePlayRow
            key={id}
            minHeight={height < 740 ? 72 : 86}
            accessibilityLabel={`Play ${name}`}
            accessibilityHint={rule}
            {...(Platform.OS === 'web' ? { 'aria-describedby': ruleId } : null)}
            onPress={() => onSelectVariant(id)}
          >
            <View style={{ flex: 1, gap: 4 }}>
              <MakeText weight="semibold" style={{ fontSize: 17 }}>
                {puzzleName(id)}
              </MakeText>
              <MakeText nativeID={ruleId} tone="secondary" style={{ fontSize: 14, lineHeight: 20 }}>
                {rule}
              </MakeText>
            </View>
            <ChevronRight width={19} height={19} color={theme.text.secondary} />
          </FreePlayRow>
        );
      })}
    </FreePlayStep>
  );
}
