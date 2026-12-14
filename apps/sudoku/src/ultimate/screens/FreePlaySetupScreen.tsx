import React from 'react';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';

import { DIFFICULTIES, givensForKillerDifficulty } from '@cynnix-studios/sudoku-core';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeSwitch } from '../../components/make/MakeSwitch';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { useSettingsStore } from '../../state/useSettingsStore';
import { usePlayerStore } from '../../state/usePlayerStore';
import { updateLocalSettings } from '../../services/settings';
import { getSettingsToggles, setSettingsToggles } from '../../services/settingsModel';
import type { UltimateDifficulty } from '../navigation/UltimateNavState';
import type { UltimateVariant } from '../variants';

import { Sheet } from '../components/Sheet';
import { Check, ChevronRight } from 'lucide-react-native';
import { FreePlayRow, playable, puzzleName, rules } from './VariantSelectScreen';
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
  onBack: () => void;
  onStart: (args: { variantId: PlayVariant; difficulty: UltimateDifficulty; mode: Mode; gridSize: '9x9' }) => void;
}) {
  const { theme } = useMakeTheme();
  const { height } = useWindowDimensions();
  const compact = height < 740;
  const [variant, setVariant] = React.useState(() => normalizePlayVariant(selectedVariant));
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

  return (
    <Sheet
      title={choosing ? 'Choose Your Puzzle' : 'New Game'}
      onClose={choosing ? () => setChoosing(false) : onBack}
      footer={choosing ? undefined : (
        <>
        {error ? <MakeText accessibilityRole="alert" style={{ color: theme.feedback.errorText, marginBottom: 10 }}>{error}</MakeText> : null}
        <MakeButton title="Start puzzle" elevation="flat" radius={26}
          titleStyle={{ fontSize: 17 }} contentStyle={{ minHeight: 52 }}
          onPress={() => onStart({ variantId: variant, difficulty, mode: zenEnabled ? 'zen' : 'classic', gridSize: '9x9' })}
        />
        </>
      )}
    >
      {choosing ? playable.map(({ id, name }) => (
        <FreePlayRow key={id} minHeight={compact ? 66 : 78} accessibilityLabel={'Play ' + name}
          {...(Platform.OS === 'web' ? { 'aria-describedby': 'rule-' + id } : null)}
          accessibilityHint={rules[id]} accessibilityState={{ selected: id === variant }}
          onPress={() => { setVariant(normalizePlayVariant(id)); setChoosing(false); }}>
          <View style={{ flex: 1, gap: 5 }}>
            <MakeText weight="semibold" style={{ fontSize: 17 }}>{puzzleName(id)}</MakeText>
            <MakeText nativeID={'rule-' + id} tone="secondary" style={{ fontSize: 14, lineHeight: 19 }}>{rules[id]}</MakeText>
          </View>
          {id === variant ? <Check color={theme.accent} size={21} /> : null}
        </FreePlayRow>
      )) : <>
      <Pressable accessibilityRole="button" accessibilityLabel="Change puzzle type" accessibilityHint={rules[variant]}
        onPress={() => setChoosing(true)} style={{ gap: 4, minHeight: 52 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <MakeText weight="semibold" style={{ flex: 1, fontSize: 19 }}>{puzzleName(variant)}</MakeText>
          <MakeText weight="medium" style={{ color: theme.accent, fontSize: 15 }}>Change</MakeText>
          <ChevronRight size={17} color={theme.accent} />
        </View>
        <MakeText tone="secondary" style={{ fontSize: 14, lineHeight: 19 }}>{rules[variant]}</MakeText>
      </Pressable>
      <MakeText weight="semibold" style={{ marginTop: compact ? 10 : 22, marginBottom: 10, fontSize: 16 }}>Select Difficulty</MakeText>
      {variant === 'classic' ? (
        <MakeText tone="secondary" style={{ fontSize: 13, marginBottom: 9 }}>Classic levels reflect the techniques needed.</MakeText>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 }}>
        {DIFFICULTIES.map((level) => {
          const selected = level === difficulty;
          const label = level.charAt(0).toUpperCase() + level.slice(1);
          const count = startingCount(variant, level);
          return (
            <Pressable key={level} accessibilityRole="button" accessibilityLabel={label}
              accessibilityHint={count ?? undefined} accessibilityState={{ selected }}
              {...(Platform.OS === 'web' ? { 'aria-pressed': selected, 'aria-describedby': count ? 'count-' + level : undefined } : null)}
              onPress={() => setDifficulty(level)}
              style={({ pressed }) => ({ width: '48.5%', minHeight: compact ? 45 : 53, borderRadius: 13,
                borderColor: selected ? theme.accent : theme.card.border, borderWidth: 1.5, paddingHorizontal: 10,
                paddingVertical: 6, backgroundColor: pressed || selected ? theme.card.hoverBackground : theme.card.background,
                flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' })}>
              <View style={{ flex: 1, gap: 2 }}>
                <MakeText weight="semibold" style={{ fontSize: 15 }}>{label}</MakeText>
                {count ? <MakeText nativeID={'count-' + level} tone="secondary" style={{ fontSize: 12 }}>{count}</MakeText> : null}
              </View>
              {selected ? <Check size={16} color={theme.accent} /> : null}
            </Pressable>
          );
        })}
      </View>
      <MakeText
        aria-live="polite"
        tone="secondary"
        style={{ fontSize: 14, lineHeight: 19, minHeight: 38, marginVertical: compact ? 7 : 12 }}
      >
        {tips[variant][difficulty]}
      </MakeText>
      <FreePlayRow
        minHeight={compact ? 64 : 76}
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
      >
        <View style={{ flex: 1, gap: 4 }}>
          <MakeText weight="semibold" style={{ fontSize: 16 }}>Zen mode</MakeText>
          <MakeText nativeID="zen-description" tone="secondary" style={{ fontSize: 14, lineHeight: 20 }}>
            {zenDescription}
          </MakeText>
        </View>
        <MakeSwitch decorative value={zenEnabled} />
      </FreePlayRow>
      </>}
    </Sheet>
  );
}
