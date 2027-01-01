import React from 'react';
import { Pressable, ScrollView, useWindowDimensions, View, type PressableProps } from 'react-native';
import { ChevronLeft } from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeListGroup } from '../../components/make/MakeList';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { PuzzleTypeRow } from '../components/setup/PuzzleTypeRow';
import { VARIANT_DEFINITIONS, type UltimateVariant } from '../variants';
import type { PlayVariant } from './game/variantRules';

export const playable = Object.values(VARIANT_DEFINITIONS)
  .filter((variant) => !variant.comingSoon)
  .sort((a, b) => a.popularityRank - b.popularityRank);

// Both halves of every rule stay visible before the player commits: what a cage adds up to and that
// it cannot repeat, what the circles are and what every other cell is (setup-type, change 2).
export const rules: Partial<Record<UltimateVariant, string>> = {
  classic: 'Use 1–9 once in each row, column and box.',
  'sudoku-x': 'Both long diagonals also use 1–9.',
  killer: 'Digits in a cage add up to its total. No repeats in a cage.',
  'even-odd': 'Circled cells are even. All other cells are odd.',
  windoku: 'Each of the four shaded boxes also uses 1–9.',
} satisfies Record<PlayVariant, string>;

export function puzzleName(variant: UltimateVariant) {
  return VARIANT_DEFINITIONS[variant].name.replace(/ Sudoku$/, '');
}

/** The name as New Game shows it: Classic keeps its "Sudoku", the others read as in the type list. */
export function puzzleTitle(variant: UltimateVariant) {
  return variant === 'classic' ? VARIANT_DEFINITIONS.classic.name : puzzleName(variant);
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
              variant="text"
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
  return (
    <FreePlayStep
      title="New game"
      heading="Puzzle type"
      onBack={onBack}
      footer={<MakeText tone="secondary" style={{ fontSize: 14 }}>Next, choose your difficulty.</MakeText>}
    >
      <MakeListGroup>
        {playable.map(({ id, name, shortDescription }) => (
          <PuzzleTypeRow
            key={id}
            variant={id as PlayVariant}
            title={puzzleTitle(id)}
            spokenName={name}
            rule={rules[id] ?? shortDescription}
            chosen={false}
            onPress={() => onSelectVariant(id)}
          />
        ))}
      </MakeListGroup>
    </FreePlayStep>
  );
}
