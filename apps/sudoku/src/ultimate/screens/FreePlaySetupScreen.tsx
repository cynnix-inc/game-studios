import React from 'react';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { ArrowLeft, Brain, Crown, Sunrise, Target, Trophy, Zap } from 'lucide-react-native';

import { theme } from '@cynnix-studios/ui';

import { MakeCard } from '../../components/make/MakeCard';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { MakeButton } from '../../components/make/MakeButton';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { useSettingsStore } from '../../state/useSettingsStore';
import { usePlayerStore } from '../../state/usePlayerStore';
import { updateLocalSettings } from '../../services/settings';
import { getSettingsToggles, setSettingsToggles } from '../../services/settingsModel';
import type { UltimateDifficulty } from '../navigation/UltimateNavState';
import { VARIANT_DEFINITIONS, type UltimateVariant } from '../variants';
import { exactCluesForVariantDifficulty, extraRuleLine, normalizePlayVariant } from './game/variantRules';

type Mode = 'classic' | 'zen';

type DifficultyCard = {
  level: UltimateDifficulty;
  icon: React.ComponentType<{ width?: number; height?: number; color?: string }>;
  title: string;
  subtitle: string;
  description: string;
  clues: string;
  iconColor: string;
  iconBg: string;
  iconBorder: string;
};

// Tier names + clue ranges are real (they drive the generator). Copy stays honest:
// no invented success rates, no average times, no technique promises.
// Icon tints match the difficulty badge colors used on the game screen.
const DIFFICULTIES: readonly DifficultyCard[] = [
  {
    level: 'novice',
    icon: Sunrise,
    title: 'Novice',
    subtitle: 'Warm-Up Mode',
    description: 'Gentle warm-up. Mostly obvious placements.',
    clues: '40–45',
    iconColor: '#4ade80',
    iconBg: 'rgba(34,197,94,0.20)',
    iconBorder: 'rgba(34,197,94,0.30)',
  },
  {
    level: 'skilled',
    icon: Target,
    title: 'Skilled',
    subtitle: 'Standard Play',
    description: 'Standard play. A few deductions per row.',
    clues: '32–36',
    iconColor: '#60a5fa',
    iconBg: 'rgba(59,130,246,0.20)',
    iconBorder: 'rgba(59,130,246,0.30)',
  },
  {
    level: 'advanced',
    icon: Brain,
    title: 'Advanced',
    subtitle: "Thinker's Level",
    description: 'Fewer freebies. Plan before you place.',
    clues: '28–32',
    iconColor: '#fb923c',
    iconBg: 'rgba(249,115,22,0.20)',
    iconBorder: 'rgba(249,115,22,0.30)',
  },
  {
    level: 'expert',
    icon: Trophy,
    title: 'Expert',
    subtitle: 'Puzzle Master',
    description: 'Sparse clues. Patience required.',
    clues: '25–28',
    iconColor: '#f87171',
    iconBg: 'rgba(239,68,68,0.20)',
    iconBorder: 'rgba(239,68,68,0.30)',
  },
  {
    level: 'fiendish',
    icon: Zap,
    title: 'Fiendish',
    subtitle: 'Logic Warrior',
    description: 'Very sparse. Long chains of reasoning.',
    clues: '23–25',
    iconColor: '#fb7185',
    iconBg: 'rgba(244,63,94,0.20)',
    iconBorder: 'rgba(244,63,94,0.30)',
  },
  {
    level: 'ultimate',
    icon: Crown,
    title: 'Ultimate',
    subtitle: 'Legend Mode',
    description: 'Minimal clues. The hardest boards we generate.',
    clues: '20–23',
    iconColor: '#fca5a5',
    iconBg: 'rgba(190,18,60,0.20)',
    iconBorder: 'rgba(190,18,60,0.30)',
  },
];

/**
 * Sudoku X tier descriptions.
 *
 * These deliberately describe CLUE COUNT and nothing else. Sudoku X tiers are generated to an exact
 * clue target with a guaranteed unique solution; they are not technique-rated, so no copy here may
 * promise which methods a board will need. The classic descriptions above are not reused for the
 * same reason: they were written for a different, higher clue ladder.
 */
const SUDOKU_X_DESCRIPTIONS: Record<UltimateDifficulty, string> = {
  novice: 'The most clues we give. Room to get used to the diagonals.',
  skilled: 'Fewer clues than Novice.',
  advanced: 'Sparser again. The diagonals carry more of the work.',
  expert: 'Few clues. Expect slower going.',
  fiendish: 'Very few clues.',
  ultimate: 'The fewest clues we generate for Sudoku X.',
};

/**
 * Windoku tier descriptions. The same honesty rule as Sudoku X's: clue count and nothing else —
 * Windoku tiers are generated to an exact clue target with a guaranteed unique solution, they are
 * not technique-rated, so nothing here may promise which methods a board will need. And it is a
 * third, even lower ladder: four whole extra boxes constrain much harder than two diagonals.
 */
const WINDOKU_DESCRIPTIONS: Record<UltimateDifficulty, string> = {
  novice: 'The most clues we give. Room to get used to the shaded boxes.',
  skilled: 'Fewer clues than Novice.',
  advanced: 'Sparser again. The shaded boxes carry more of the work.',
  expert: 'Few clues. Expect slower going.',
  fiendish: 'Very few clues.',
  ultimate: 'The fewest clues we generate for Windoku.',
};

export function UltimateFreePlaySetupScreen({
  selectedVariant,
  onBack,
  onStart,
}: {
  selectedVariant: UltimateVariant;
  onBack: () => void;
  onStart: (args: { difficulty: UltimateDifficulty; mode: Mode; gridSize: '9x9' }) => void;
}) {
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const isLg = width >= 1024;
  const { theme: makeTheme } = useMakeTheme();

  const variantDef = VARIANT_DEFINITIONS[selectedVariant];
  const playVariant = normalizePlayVariant(selectedVariant);
  const isSudokuX = playVariant === 'sudoku-x';
  const isWindoku = playVariant === 'windoku';
  const variantExtraRule = extraRuleLine(playVariant);
  const settings = useSettingsStore((s) => s.settings);
  const deviceId = usePlayerStore((s) => s.deviceId) ?? 'unknown';

  const toggles = settings ? getSettingsToggles(settings) : null;
  const [selectedMode, setSelectedMode] = React.useState<Mode>(() => (toggles?.zenMode ? 'zen' : 'classic'));
  const [gridSize] = React.useState<'9x9'>('9x9');

  // Keep initial mode in sync if settings load after mount.
  React.useEffect(() => {
    if (!toggles) return;
    setSelectedMode(toggles.zenMode ? 'zen' : 'classic');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.updatedAtMs]);

  const persistModeToSettings = React.useCallback(
    (mode: Mode) => {
      setSelectedMode(mode);
      if (!settings) return;
      const zenMode = mode === 'zen';
      const next = setSettingsToggles(settings, { zenMode }, { updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
      updateLocalSettings(next);
    },
    [deviceId, settings],
  );

  return (
    <MakeScreen style={{ padding: isMd ? 32 : 16 }}>
      <View style={{ width: '100%', maxWidth: 1024, alignSelf: 'center' }}>
        {/* Header */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: isMd ? 24 : 16 }}>
          <MakeButton
            accessibilityLabel="Back"
            title="Back"
            variant="ghost"
            elevation="flat"
            onPress={onBack}
            leftIcon={<ArrowLeft width={20} height={20} color={makeTheme.text.primary} />}
            contentStyle={{ paddingVertical: 10, paddingHorizontal: 12 }}
          />

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
            <MakeText style={{ fontSize: isMd ? 30 : 26 }}>{variantDef.icon}</MakeText>
            <View style={{ flexShrink: 1 }}>
              <MakeText weight="bold" style={{ fontSize: isMd ? 24 : 20 }}>
                {variantDef.name}
              </MakeText>
              <MakeText tone="secondary" style={{ fontSize: 14 }}>
                {variantDef.shortDescription}
              </MakeText>
            </View>
          </View>
        </View>

        {/* The variant's extra rule, stated where the player is deciding to play it — not buried
            as a footnote (owner-raised discoverability finding, 2026-08-07). */}
        {variantExtraRule ? (
          <View
            style={{
              borderLeftWidth: 3,
              borderLeftColor: makeTheme.accent,
              paddingLeft: 10,
              marginBottom: isMd ? 20 : 16,
            }}
          >
            <MakeText tone="secondary" style={{ fontSize: 13, lineHeight: 18 }}>
              {variantExtraRule}
            </MakeText>
          </View>
        ) : null}

        {/* Mode selection */}
        <View style={{ marginBottom: 18 }}>
          <MakeText weight="semibold" style={{ marginBottom: 10, fontSize: 16 }}>
            Mode
          </MakeText>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Mode Classic"
              onPress={() => persistModeToSettings('classic')}
              style={({ pressed }) => ({
                flex: 1,
                opacity: pressed ? 0.96 : 1,
              })}
            >
              <MakeCard
                style={{
                  borderRadius: 12,
                  borderColor: selectedMode === 'classic' ? makeTheme.accent : makeTheme.card.border,
                  borderWidth: selectedMode === 'classic' ? 2 : 1,
                }}
              >
                <View style={{ paddingVertical: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                  <MakeText style={{ fontSize: 18 }}>⏱️</MakeText>
                  <View>
                    <MakeText weight="semibold" style={{ fontSize: 14 }}>
                      Classic
                    </MakeText>
                    <MakeText tone="muted" style={{ fontSize: 12 }}>
                      Timed with mistakes
                    </MakeText>
                  </View>
                </View>
              </MakeCard>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Mode Zen"
              onPress={() => persistModeToSettings('zen')}
              style={({ pressed }) => ({
                flex: 1,
                opacity: pressed ? 0.96 : 1,
              })}
            >
              <MakeCard
                style={{
                  borderRadius: 12,
                  borderColor: selectedMode === 'zen' ? makeTheme.accent : makeTheme.card.border,
                  borderWidth: selectedMode === 'zen' ? 2 : 1,
                }}
              >
                <View style={{ paddingVertical: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                  <MakeText style={{ fontSize: 18 }}>🧘</MakeText>
                  <View>
                    <MakeText weight="semibold" style={{ fontSize: 14 }}>
                      Zen
                    </MakeText>
                    <MakeText tone="muted" style={{ fontSize: 12 }}>
                      Relaxed, no pressure
                    </MakeText>
                  </View>
                </View>
              </MakeCard>
            </Pressable>
          </View>
        </View>

        {/* Difficulty selection */}
        <View style={{ marginBottom: 18 }}>
          <MakeText weight="semibold" style={{ marginBottom: 10, fontSize: 16 }}>
            Select Difficulty
          </MakeText>
          {/* Variant tiers are clue-count tiers, not technique-rated ones, and each variant is its
              own ladder. Saying so here is the difference between a label and a claim we cannot
              back. */}
          {isSudokuX ? (
            <MakeText tone="muted" style={{ fontSize: 12, lineHeight: 17, marginBottom: 10 }}>
              Sudoku X tiers are set by how many clues you start with, not by which solving
              techniques a board needs. They are a different scale from Classic — Sudoku X Expert is
              not the same as Classic Expert. Every board has exactly one solution.
            </MakeText>
          ) : null}
          {isWindoku ? (
            <MakeText tone="muted" style={{ fontSize: 12, lineHeight: 17, marginBottom: 10 }}>
              Windoku tiers are set by how many clues you start with, not by which solving
              techniques a board needs. They are a different scale from Classic and from Sudoku X —
              Windoku Expert is not the same as Classic Expert. Every board has exactly one
              solution.
            </MakeText>
          ) : null}
          <View style={{ flexDirection: isLg ? 'row' : 'column', flexWrap: isLg ? 'wrap' : 'nowrap', gap: 12 }}>
            {DIFFICULTIES.map((d) => {
              const Icon = d.icon;
              const cardWidth = isLg ? '32%' : isMd ? '48%' : '100%';
              // Sudoku X has its OWN clue ladder (34/30/27/24/22/20). The classic ranges shown for
              // the same tier names are much higher and would be plainly wrong here: the two
              // diagonals are extra constraint, so a classic clue count makes a far easier board.
              const exactClues = exactCluesForVariantDifficulty(playVariant, d.level);
              const cluesLabel = exactClues == null ? d.clues : String(exactClues);
              const description = isSudokuX
                ? SUDOKU_X_DESCRIPTIONS[d.level]
                : isWindoku
                  ? WINDOKU_DESCRIPTIONS[d.level]
                  : d.description;
              return (
                <Pressable
                  key={d.level}
                  accessibilityRole="button"
                  accessibilityLabel={d.title}
                  onPress={() => onStart({ difficulty: d.level, mode: selectedMode, gridSize })}
                  style={(state) => {
                    const hovered =
                      Platform.OS === 'web' && 'hovered' in state ? Boolean((state as unknown as { hovered?: boolean }).hovered) : false;
                    return {
                      width: cardWidth as unknown as number,
                      opacity: state.pressed ? 0.96 : 1,
                      ...(Platform.OS === 'web'
                        ? ({
                            transform: hovered ? 'scale(1.02)' : 'scale(1)',
                            transition: 'transform 250ms ease, opacity 150ms ease',
                          } as unknown as object)
                        : null),
                    };
                  }}
                >
                  {(state) => {
                    const hovered =
                      Platform.OS === 'web' && 'hovered' in state ? Boolean((state as unknown as { hovered?: boolean }).hovered) : false;
                    return (
                      <MakeCard style={{ borderRadius: 16 }}>
                        <View style={{ padding: 16, gap: 10 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                            <View
                              style={{
                                padding: 10,
                                borderRadius: 12,
                                alignSelf: 'flex-start',
                                backgroundColor: d.iconBg,
                                borderWidth: 1,
                                borderColor: d.iconBorder,
                              }}
                            >
                              <Icon width={20} height={20} color={d.iconColor} />
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <MakeText weight="bold" style={{ fontSize: 18 }}>
                                {d.title}
                              </MakeText>
                              <MakeText tone="secondary" style={{ fontSize: 12, marginTop: 1 }}>
                                {d.subtitle}
                              </MakeText>
                            </View>
                          </View>

                          <MakeText tone="secondary" style={{ fontSize: 12, lineHeight: 16 }}>
                            {description}
                          </MakeText>

                          <View
                            style={{
                              borderTopWidth: 1,
                              borderTopColor: makeTheme.card.border,
                              paddingTop: 10,
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                            }}
                          >
                            <MakeText tone="muted" style={{ fontSize: 11 }}>
                              Clues
                            </MakeText>
                            <MakeText style={{ fontSize: 12, fontVariant: ['tabular-nums'] }}>{cluesLabel}</MakeText>
                          </View>

                          {Platform.OS === 'web' ? (
                            <View style={{ alignItems: 'center', paddingTop: 2 }}>
                              <MakeText style={{ fontSize: 12, color: makeTheme.accent, opacity: hovered ? 1 : 0 }}>
                                Click to play →
                              </MakeText>
                            </View>
                          ) : null}
                        </View>
                      </MakeCard>
                    );
                  }}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Only one grid size exists, so this reads as a quiet statement of fact rather than a
            chooser. There is deliberately no sub-variant picker: offering options the engine
            cannot generate would mean silently playing something else. (The variant rule itself
            moved up under the header — a rule is not a footnote.) */}
        {variantDef.subVariants?.type === 'grid-size' ? (
          <MakeText tone="muted" style={{ fontSize: 12 }}>
            Grid size: 9×9
          </MakeText>
        ) : null}

        <View style={{ height: theme.spacing.xl }} />
      </View>
    </MakeScreen>
  );
}


