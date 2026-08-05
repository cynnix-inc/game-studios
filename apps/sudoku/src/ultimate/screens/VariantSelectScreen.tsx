import React from 'react';
import { Platform, ScrollView, useWindowDimensions, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';

import { theme } from '@cynnix-studios/ui';

import { MakeCard } from '../../components/make/MakeCard';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { MakeButton } from '../../components/make/MakeButton';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { VARIANT_DEFINITIONS, type UltimateVariant, type VariantDefinition } from '../variants';

const USAGE_KEY = 'variantUsageStats'; // Keep Make parity.

function readUsageStatsWeb(): Partial<Record<UltimateVariant, number>> {
  try {
    const raw = window.localStorage.getItem(USAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Partial<Record<UltimateVariant, number>>;
  } catch {
    return {};
  }
}

function writeUsageStatsWeb(stats: Partial<Record<UltimateVariant, number>>) {
  try {
    window.localStorage.setItem(USAGE_KEY, JSON.stringify(stats));
  } catch {
    // ignore
  }
}

export function UltimateVariantSelectScreen({
  onBack,
  onSelectVariant,
}: {
  onBack: () => void;
  onSelectVariant: (variant: UltimateVariant) => void;
}) {
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const { theme: makeTheme } = useMakeTheme();

  const [usageStats, setUsageStats] = React.useState<Partial<Record<UltimateVariant, number>>>(() => ({}));

  React.useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    setUsageStats(readUsageStatsWeb());
  }, []);

  const handleSelectVariant = React.useCallback(
    (variant: UltimateVariant) => {
      const def = VARIANT_DEFINITIONS[variant];
      if (def.comingSoon) return;

      // Best-effort web persistence (Make behavior).
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const next: Partial<Record<UltimateVariant, number>> = {
          ...usageStats,
          [variant]: (usageStats[variant] ?? 0) + 1,
        };
        setUsageStats(next);
        writeUsageStatsWeb(next);
      }

      onSelectVariant(variant);
    },
    [onSelectVariant, usageStats],
  );

  // Cards are built from the definitions, so a variant appears here the moment it is genuinely
  // playable and never before. `comingSoon` is the single switch.
  const playable = React.useMemo(
    () =>
      (Object.values(VARIANT_DEFINITIONS) as VariantDefinition[])
        .filter((d) => !d.comingSoon)
        .sort((a, b) => a.popularityRank - b.popularityRank),
    [],
  );

  const upcomingLabel = React.useMemo(() => {
    const names = (Object.values(VARIANT_DEFINITIONS) as VariantDefinition[])
      .filter((d) => d.comingSoon)
      .sort((a, b) => a.popularityRank - b.popularityRank)
      .map((d) => d.name.replace(/ Sudoku$/, ''));
    if (names.length === 0) return null;
    return `${names.slice(0, 2).join(' · ')}${names.length > 2 ? ' · more' : ''}`;
  }, []);

  return (
    <MakeScreen style={{ padding: isMd ? 32 : 16 }} scroll={false}>
      <View style={{ flex: 1, width: '100%', maxWidth: 672, alignSelf: 'center' }}>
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
          <View style={{ flexShrink: 1 }}>
            <MakeText weight="bold" style={{ fontSize: isMd ? 26 : 22 }}>
              Choose Your Puzzle
            </MakeText>
            <MakeText tone="secondary" style={{ fontSize: 14 }}>
              Select a sudoku variant to play
            </MakeText>
          </View>
        </View>

        {/* One card per playable variant. */}
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: theme.spacing.md }}>
          {playable.map((def) => {
            const plays = usageStats[def.id] ?? 0;
            return (
              <MakeCard key={def.id} style={{ borderRadius: 16 }}>
                <View style={{ padding: isMd ? 24 : 16, gap: 14 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                    <MakeText style={{ fontSize: isMd ? 34 : 28 }}>{def.icon}</MakeText>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <MakeText weight="bold" style={{ fontSize: isMd ? 22 : 18 }}>
                        {def.name}
                      </MakeText>
                      <MakeText tone="secondary" style={{ fontSize: 13, marginTop: 2 }}>
                        {def.shortDescription}
                      </MakeText>
                    </View>
                    {plays > 0 ? (
                      <View
                        style={{
                          borderRadius: 8,
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          backgroundColor: makeTheme.button.secondaryBackground,
                          borderWidth: 1,
                          borderColor: makeTheme.card.border,
                        }}
                      >
                        <MakeText style={{ fontSize: 11, fontVariant: ['tabular-nums'] }}>{plays}x</MakeText>
                      </View>
                    ) : null}
                  </View>

                  <MakeText tone="muted" style={{ fontSize: 13, lineHeight: 18 }}>
                    {def.description}
                  </MakeText>

                  <MakeButton
                    title="Play"
                    accessibilityLabel={`Play ${def.name}`}
                    elevation="flat"
                    radius={12}
                    onPress={() => handleSelectVariant(def.id)}
                    contentStyle={{ height: 44, paddingVertical: 0, paddingHorizontal: 18 }}
                  />
                </View>
              </MakeCard>
            );
          })}

          {/* Compact teaser for future variants (no placeholder card wall). */}
          {upcomingLabel ? (
            <View
              style={{
                borderRadius: 12,
                borderWidth: 1,
                borderColor: makeTheme.card.border,
                paddingVertical: 10,
                paddingHorizontal: 14,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 6,
              }}
            >
              <MakeText tone="secondary" style={{ fontSize: 13 }} weight="medium">
                More variants coming
              </MakeText>
              <MakeText tone="muted" style={{ fontSize: 12 }}>
                {upcomingLabel}
              </MakeText>
            </View>
          ) : null}
        </ScrollView>
      </View>
    </MakeScreen>
  );
}
