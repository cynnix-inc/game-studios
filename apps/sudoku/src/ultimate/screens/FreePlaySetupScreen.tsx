import React from 'react';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';

import { DIFFICULTIES, givensForKillerDifficulty } from '@cynnix-studios/sudoku-core';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCoachPrompt } from '../../components/make/MakeCoachPrompt';
import { MakeListGroup } from '../../components/make/MakeList';
import { MakeSwitch } from '../../components/make/MakeSwitch';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { space, size, type as typeScale } from '../../theme/tokens';
import { useSettingsStore } from '../../state/useSettingsStore';
import { usePlayerStore } from '../../state/usePlayerStore';
import { updateLocalSettings } from '../../services/settings';
import { getSettingsToggles, setSettingsToggles } from '../../services/settingsModel';
import type { UltimateDifficulty } from '../navigation/UltimateNavState';
import type { UltimateVariant } from '../variants';

import { Sheet } from '../components/Sheet';
import { LevelTile } from '../components/setup/LevelTile';
import { PuzzleTypeRow } from '../components/setup/PuzzleTypeRow';
import { ChevronRight, Play } from 'lucide-react-native';
import { playable, puzzleTitle, rules } from './VariantSelectScreen';
import { exactCluesForVariantDifficulty, normalizePlayVariant, type PlayVariant } from './game/variantRules';

type Mode = 'classic' | 'zen';

// Only Classic is technique-rated. These are suggestions to try, never requirements for a variant.
const tips: Record<PlayVariant, Record<UltimateDifficulty, string>> = {
  classic: {
    novice: 'Start with squares that have just one possible digit.',
    skilled: 'Look for pairs in the same row, column or box.',
    advanced: 'Try grouping three candidates across three squares.',
    expert: 'Scan rows and columns for patterns like an X-Wing.',
    fiendish: 'Follow linked candidates to rule out digits.',
    ultimate: 'Try alternating chains or uniqueness techniques.',
  },
  'sudoku-x': {
    novice: 'Check both diagonals before filling the centre.',
    skilled: 'Cross off digits already on the same diagonal.',
    advanced: 'Scan each diagonal for a digit with only one possible spot.',
    expert: 'Look for pairs along each diagonal.',
    fiendish: 'Check where a diagonal and a box share candidates.',
    ultimate: 'Trace the effect of a centre candidate along both diagonals.',
  },
  killer: {
    novice: 'Start with a cage that has one empty square.',
    skilled: 'A two-cell cage totalling 3 must hold 1 and 2.',
    advanced: 'Look for cages with just one possible set of digits.',
    expert: 'Each full row, column or box adds up to 45.',
    fiendish: 'Subtract complete cage totals from 45 to find what’s left in a box.',
    ultimate: 'Compare cage totals with 45 to work out a cell just outside a row.',
  },
  'even-odd': {
    novice: 'Each circle holds 2, 4, 6 or 8.',
    skilled: 'Check which odd digits are missing from each row.',
    advanced: 'Look for two circles with the same pair of possible digits.',
    expert: 'Scan a box for an odd digit with only one possible spot.',
    fiendish: 'Check whether a box forces an even digit into one row.',
    ultimate: 'Use the circles to narrow down pairs and triples.',
  },
  windoku: {
    novice: 'Check each shaded box for a missing digit.',
    skilled: 'Compare a shaded box with the regular boxes it overlaps.',
    advanced: 'Look for pairs inside the shaded boxes.',
    expert: 'Check whether a shaded box forces a digit into one row.',
    fiendish: 'Look for candidates confined to the overlap between two boxes.',
    ultimate: 'Track a digit across the shaded boxes that share a column.',
  },
};

function startingCount(variant: PlayVariant, level: UltimateDifficulty) {
  if (variant === 'killer') {
    const digits = givensForKillerDifficulty(level);
    return digits === 0 ? 'no starting digits' : `${digits} starting digits`;
  }
  const clues = exactCluesForVariantDifficulty(variant, level);
  return clues == null ? null : `${clues} clues`;
}

const zenDescription = 'Unlimited lives, no timer or score.';

export function UltimateFreePlaySetupScreen({
  selectedVariant,
  selectedDifficulty,
  error,
  onBack,
  onStart,
}: {
  selectedVariant: UltimateVariant;
  selectedDifficulty?: UltimateDifficulty;
  error?: string | null;
  /** Close: dismisses New Game, from either step. */
  onBack: () => void;
  onStart: (args: { variantId: PlayVariant; difficulty: UltimateDifficulty; mode: Mode; gridSize: '9x9' }) => void;
}) {
  const { theme } = useMakeTheme();
  const { height } = useWindowDimensions();
  const compact = height < 740;
  const [variant, setVariant] = React.useState(() => normalizePlayVariant(selectedVariant));
  // The puzzle-type list is a second step inside this task: Back returns to difficulty with the
  // current choices kept, Close dismisses New Game.
  const [choosing, setChoosing] = React.useState(false);
  const [difficulty, setDifficulty] = React.useState<UltimateDifficulty>(selectedDifficulty ?? 'novice');
  const settings = useSettingsStore((s) => s.settings);
  const deviceId = usePlayerStore((s) => s.deviceId) ?? 'unknown';
  const zenEnabled = settings ? getSettingsToggles(settings).zenMode : false;

  function toggleZen() {
    if (!settings) return;
    updateLocalSettings(
      setSettingsToggles(settings, { zenMode: !zenEnabled }, { updatedAtMs: Date.now(), updatedByDeviceId: deviceId }),
    );
  }

  const levelNumber = DIFFICULTIES.indexOf(difficulty) + 1;
  const levelName = capitalize(difficulty);
  const sectionGap = compact ? space[3] : space[5];

  return (
    <Sheet
      title={choosing ? 'Puzzle type' : 'New Game'}
      onClose={onBack}
      onBack={choosing ? () => setChoosing(false) : undefined}
      backLabel="Back to New Game"
      footer={choosing ? undefined : (
        <>
          {error ? (
            <MakeText accessibilityRole="alert" style={[typeScale.callout, { color: theme.danger.text, marginBottom: space[2] }]}>
              {error}
            </MakeText>
          ) : null}
          <MakeButton
            title="Start puzzle"
            size="lg"
            leftIcon={<Play size={size.icon} color={theme.button.textOnPrimary} />}
            onPress={() => onStart({ variantId: variant, difficulty, mode: zenEnabled ? 'zen' : 'classic', gridSize: '9x9' })}
          />
        </>
      )}
    >
      {choosing ? (
        <View style={{ gap: space[4] }}>
          <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
            Choose a type to return to difficulty.
          </MakeText>
          <MakeListGroup>
            {playable.map(({ id, name }) => (
              <PuzzleTypeRow
                key={id}
                variant={id as PlayVariant}
                title={puzzleTitle(id)}
                spokenName={name}
                rule={rules[id] ?? ''}
                chosen={id === variant}
                onPress={() => { setVariant(normalizePlayVariant(id)); setChoosing(false); }}
              />
            ))}
          </MakeListGroup>
        </View>
      ) : (
        <View style={{ gap: sectionGap }}>
          <Pressable
            testID="change-puzzle-type"
            accessibilityRole="button"
            accessibilityLabel="Change puzzle type"
            accessibilityHint={`${puzzleTitle(variant)}. ${rules[variant] ?? ''}`}
            onPress={() => setChoosing(true)}
            style={(state) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[3],
              minHeight: size.row,
              paddingVertical: space[3],
              borderTopWidth: 1,
              borderBottomWidth: 1,
              borderColor: theme.card.border,
              backgroundColor: state.pressed || ('hovered' in state && state.hovered) ? theme.card.hoverBackground : 'transparent',
            })}
          >
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <MakeText style={[typeScale.title3, { color: theme.text.primary }]}>{puzzleTitle(variant)}</MakeText>
              <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{rules[variant]}</MakeText>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
              <MakeText style={[typeScale.callout, { color: theme.accent, fontWeight: '700' }]}>Change</MakeText>
              <ChevronRight size={size.iconSm} color={theme.accent} />
            </View>
          </Pressable>

          <View style={{ gap: space[3] }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space[3] }}>
              <MakeText accessibilityRole="header" style={[typeScale.title3, { color: theme.text.primary }]}>
                Select difficulty
              </MakeText>
              <MakeText aria-live="polite" style={[typeScale.callout, { color: theme.text.secondary }]}>
                {`Level ${levelNumber} of 6`}
              </MakeText>
            </View>
            <View style={{ gap: space[2] }}>
              {[0, 1, 2].map((row) => (
                <View key={row} style={{ flexDirection: 'row', gap: space[2] }}>
                  {DIFFICULTIES.slice(row * 2, row * 2 + 2).map((level) => {
                    const count = startingCount(variant, level);
                    return (
                      <LevelTile
                        key={level}
                        testID={`difficulty-${level}`}
                        name={capitalize(level)}
                        level={DIFFICULTIES.indexOf(level) + 1}
                        selected={level === difficulty}
                        compact={compact}
                        detail={count}
                        detailId={`count-${level}`}
                        onPress={() => setDifficulty(level)}
                      />
                    );
                  })}
                </View>
              ))}
            </View>
          </View>

          {/* A line or two of room is kept so the tiles above never move when the tip changes length. */}
          <View aria-live="polite" style={{ minHeight: 64 }}>
            <MakeCoachPrompt testID="level-tip">
              <MakeText style={[typeScale.callout, { color: theme.warmText }]}>
                <MakeText style={[typeScale.callout, { color: theme.warmText, fontWeight: '700' }]}>{levelName}</MakeText>
                {` · ${tips[variant][difficulty]}`}
              </MakeText>
            </MakeCoachPrompt>
          </View>

          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Zen mode"
            accessibilityHint={zenDescription}
            accessibilityState={{ checked: zenEnabled, disabled: !settings }}
            {...(Platform.OS === 'web'
              ? {
                  'aria-checked': zenEnabled,
                  'aria-describedby': 'zen-description',
                  // RN Web maps Enter for a switch but only handles Space on a button.
                  onKeyDown: (event: React.KeyboardEvent) => {
                    if (event.key !== ' ') return;
                    event.preventDefault();
                    if (!event.repeat) toggleZen();
                  },
                }
              : null)}
            disabled={!settings}
            onPress={toggleZen}
            style={(state) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[3],
              minHeight: size.row,
              opacity: state.pressed ? 0.8 : 1,
            })}
          >
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>Zen mode</MakeText>
              <MakeText nativeID="zen-description" style={[typeScale.callout, { color: theme.text.secondary }]}>
                {zenDescription}
              </MakeText>
            </View>
            <MakeSwitch decorative value={zenEnabled} />
          </Pressable>
        </View>
      )}
    </Sheet>
  );
}

function capitalize(level: string) {
  return level.charAt(0).toUpperCase() + level.slice(1);
}
