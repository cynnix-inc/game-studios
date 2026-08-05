import React from 'react';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { ArrowLeft, Flame, Skull, Target, Zap } from 'lucide-react-native';

import { theme } from '@cynnix-studios/ui';

import { MakeCard } from '../../components/make/MakeCard';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { MakeButton } from '../../components/make/MakeButton';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import type { UltimateDifficulty } from '../navigation/UltimateNavState';

type DifficultyCard = {
  level: UltimateDifficulty;
  title: string;
  /** Clue range shown under the title. These ranges are real (they drive the generator). */
  description: string;
  /** One honest personality line — no invented stats, no technique promises. */
  blurb: string;
  icon: React.ComponentType<{ width?: number; height?: number; color?: string }>;
  iconColor: string;
  iconBg: string;
  iconBorder: string;
};

const DIFFICULTIES: DifficultyCard[] = [
  {
    level: 'novice',
    title: 'Novice',
    description: '36–40 clues',
    blurb: 'Gentle warm-up. Mostly obvious placements.',
    icon: Zap,
    iconColor: '#4ade80',
    iconBg: 'rgba(34,197,94,0.20)',
    iconBorder: 'rgba(34,197,94,0.30)',
  },
  {
    level: 'skilled',
    title: 'Skilled',
    description: '30–34 clues',
    blurb: 'Standard play. A few deductions per row.',
    icon: Target,
    iconColor: '#60a5fa',
    iconBg: 'rgba(59,130,246,0.20)',
    iconBorder: 'rgba(59,130,246,0.30)',
  },
  {
    level: 'advanced',
    title: 'Advanced',
    description: '26–30 clues',
    blurb: 'Fewer freebies. Plan before you place.',
    icon: Flame,
    iconColor: '#fb923c',
    iconBg: 'rgba(249,115,22,0.20)',
    iconBorder: 'rgba(249,115,22,0.30)',
  },
  {
    level: 'expert',
    title: 'Expert',
    description: '22–26 clues',
    blurb: 'Sparse clues. Patience required.',
    icon: Skull,
    iconColor: '#f87171',
    iconBg: 'rgba(239,68,68,0.20)',
    iconBorder: 'rgba(239,68,68,0.30)',
  },
  {
    level: 'fiendish',
    title: 'Fiendish',
    description: '20–24 clues',
    blurb: 'Very sparse. Long chains of reasoning.',
    icon: Skull,
    iconColor: '#fb7185',
    iconBg: 'rgba(244,63,94,0.20)',
    iconBorder: 'rgba(244,63,94,0.30)',
  },
  {
    level: 'ultimate',
    title: 'Ultimate',
    description: '17–22 clues',
    blurb: 'Minimal clues. The hardest boards we generate.',
    icon: Skull,
    iconColor: '#fca5a5',
    iconBg: 'rgba(190,18,60,0.20)',
    iconBorder: 'rgba(190,18,60,0.30)',
  },
];

export function UltimateDifficultyScreen({
  onBack,
  onSelectDifficulty,
}: {
  onBack: () => void;
  onSelectDifficulty: (difficulty: UltimateDifficulty) => void;
}) {
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const { theme: makeTheme } = useMakeTheme();

  return (
    <MakeScreen style={{ padding: isMd ? 32 : 16 }}>
      <View style={{ width: '100%', maxWidth: 896, alignSelf: 'center' }}>
        {/* Header */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <MakeButton
            accessibilityLabel="Back"
            title="Back"
            variant="ghost"
            onPress={onBack}
            leftIcon={<ArrowLeft width={20} height={20} color={makeTheme.text.primary} />}
            contentStyle={{ paddingVertical: 10, paddingHorizontal: 12 }}
          />

          <MakeText style={{ fontSize: isMd ? 28 : 22 }} weight="bold">
            Select Difficulty
          </MakeText>

          {/* Spacer to balance header */}
          <View style={{ width: 88 }} />
        </View>

        {/* Cards */}
        <View style={{ marginTop: theme.spacing.lg, gap: theme.spacing.md }}>
          <View style={{ flexDirection: isMd ? 'row' : 'column', flexWrap: 'wrap', gap: theme.spacing.md }}>
            {DIFFICULTIES.map((d) => {
              const Icon = d.icon;
              const cardWidth = isMd ? '48%' : '100%';
              return (
                <Pressable
                  key={d.level}
                  accessibilityRole="button"
                  accessibilityLabel={d.title}
                  onPress={() => onSelectDifficulty(d.level)}
                  style={(state) => {
                    const hovered =
                      Platform.OS === 'web' && 'hovered' in state
                        ? Boolean((state as unknown as { hovered?: boolean }).hovered)
                        : false;
                    return {
                      width: cardWidth as unknown as number,
                      opacity: state.pressed ? 0.96 : 1,
                      ...(Platform.OS === 'web'
                        ? ({
                            transform: hovered ? 'scale(1.03)' : 'scale(1)',
                            transition: 'transform 250ms ease, opacity 150ms ease',
                          } as unknown as object)
                        : null),
                    };
                  }}
                >
                  {(state) => {
                    const hovered =
                      Platform.OS === 'web' && 'hovered' in state
                        ? Boolean((state as unknown as { hovered?: boolean }).hovered)
                        : false;
                    return (
                    <MakeCard style={{ borderRadius: 24 }}>
                      <View style={{ padding: 32, gap: 16 }}>
                        <View
                          style={{
                            padding: 16,
                            borderRadius: 16,
                            alignSelf: 'flex-start',
                            backgroundColor: d.iconBg,
                            borderWidth: 1,
                            borderColor: d.iconBorder,
                          }}
                        >
                          <Icon width={40} height={40} color={d.iconColor} />
                        </View>

                        <View>
                          <MakeText style={{ fontSize: isMd ? 30 : 24 }} weight="bold">
                            {d.title}
                          </MakeText>
                          <MakeText tone="muted" style={{ marginTop: 4, fontSize: 14, fontVariant: ['tabular-nums'] }}>
                            {d.description}
                          </MakeText>
                        </View>

                        <View style={{ borderTopWidth: 1, borderTopColor: makeTheme.card.border, paddingTop: 16 }}>
                          <MakeText tone="secondary" style={{ fontSize: 14, lineHeight: 20 }}>
                            {d.blurb}
                          </MakeText>
                        </View>

                        {/* Hover-only indicator (web) */}
                        <View style={{ alignItems: 'center', paddingTop: 6 }}>
                          <MakeText
                            style={{
                              fontSize: 14,
                              color: makeTheme.accent,
                              opacity: Platform.OS === 'web' && hovered ? 1 : 0,
                            }}
                          >
                            Click to play →
                          </MakeText>
                        </View>
                      </View>
                    </MakeCard>
                    );
                  }}
                </Pressable>
              );
            })}
          </View>

          {/* Info */}
          <MakeCard style={{ borderRadius: 16 }}>
            <View style={{ padding: 24 }}>
              <MakeText weight="semibold" style={{ marginBottom: 12 }}>
                About Difficulty Levels
              </MakeText>
              <View style={{ gap: 8 }}>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>
                  • <MakeText>Novice:</MakeText> Gentle warm-up. Mostly obvious placements.
                </MakeText>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>
                  • <MakeText>Skilled:</MakeText> Standard play. A few deductions per row.
                </MakeText>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>
                  • <MakeText>Advanced:</MakeText> Fewer freebies. Plan before you place.
                </MakeText>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>
                  • <MakeText>Expert:</MakeText> Sparse clues. Patience required.
                </MakeText>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>
                  • <MakeText>Fiendish:</MakeText> Very sparse. Long chains of reasoning.
                </MakeText>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>
                  • <MakeText>Ultimate:</MakeText> Minimal clues. The hardest boards we generate.
                </MakeText>
              </View>
            </View>
          </MakeCard>
        </View>
      </View>
    </MakeScreen>
  );
}


