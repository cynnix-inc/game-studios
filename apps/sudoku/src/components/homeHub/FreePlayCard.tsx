import React from 'react';
import { Modal, Platform, Pressable, View } from 'react-native';
import { ChevronRight, Play, Plus } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { MakeButton } from '../make/MakeButton';
import { MakeCard } from '../make/MakeCard';
import { MakeText } from '../make/MakeText';
import { useMakeTheme } from '../make/MakeThemeProvider';
import { MakePrimaryIconProgressButton } from '../make/MakePrimaryIconProgressButton';

function rgbaFromHex(hex: string, alpha: number): string {
  const h = hex.startsWith('#') ? hex.slice(1) : hex;
  const expanded =
    h.length === 3 ? `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}` : h.length === 6 ? h : null;
  if (!expanded) return `rgba(0,0,0,${alpha})`;
  const r = Number.parseInt(expanded.slice(0, 2), 16);
  const g = Number.parseInt(expanded.slice(2, 4), 16);
  const b = Number.parseInt(expanded.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return `rgba(0,0,0,${alpha})`;
  return `rgba(${r},${g},${b},${alpha})`;
}

export function FreePlayCard({
  isMd,
  lastDifficultyLabel,
  lastModeLabel,
  hasGameInProgress,
  hasQuickStart,
  progressPct,
  mistakes,
  hintsUsedCount,
  elapsedLabel,
  hideRunStats,
  onSetup,
  onAbandonAndSetup,
  onPrimary,
}: {
  isMd: boolean;
  lastDifficultyLabel: string;
  lastModeLabel: string;
  hasGameInProgress: boolean;
  /** True when a remembered last setup exists, so tapping the card starts a game immediately. */
  hasQuickStart?: boolean;
  progressPct?: number;
  mistakes?: number;
  hintsUsedCount?: number;
  elapsedLabel?: string;
  hideRunStats?: boolean;
  onSetup: () => void;
  onAbandonAndSetup?: () => void | Promise<void>;
  onPrimary: () => void;
}) {
  const { theme: makeTheme } = useMakeTheme();
  const [abandonOpen, setAbandonOpen] = React.useState(false);
  const [hovered, setHovered] = React.useState(false);
  const anchorRef = React.useRef<View>(null);

  const progressClamped = Math.max(0, Math.min(100, Math.round(progressPct ?? 0)));
  const showTooltip = Platform.OS === 'web' && hasGameInProgress && hovered;
  const mistakesLabel = `${mistakes ?? 0} Mistake${(mistakes ?? 0) === 1 ? '' : 's'}`;
  const hintsLabel = `${hintsUsedCount ?? 0} Hint${(hintsUsedCount ?? 0) === 1 ? '' : 's'} Used`;
  const elapsed = elapsedLabel ?? '0:00';
  const buttonSize = 36;
  // Make (Radix): TooltipContent is w-fit with modest padding and sideOffset=0.
  // Our tooltip arrow is rendered slightly outside the box; keep the overall gap effectively ~0.
  const tooltipBottomOffset = buttonSize + 5;

  const tooltipRunStats = hideRunStats ? null : (
    <>
      <MakeText tone="secondary" style={{ fontSize: 12, lineHeight: 16 }}>
        {mistakesLabel}
      </MakeText>
      <MakeText tone="secondary" style={{ fontSize: 12, lineHeight: 16 }}>
        {hintsLabel}
      </MakeText>
      <MakeText tone="secondary" style={{ fontSize: 12, lineHeight: 16 }}>
        Time Elapsed: {elapsed}
      </MakeText>
    </>
  );

  return (
    // Allow overflow so hover tooltip can escape the card bounds (Make parity).
    <MakeCard style={{ borderRadius: 12, overflow: 'visible' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Free Play card"
        onPress={onPrimary}
        style={{ padding: isMd ? 16 : 12 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            <LinearGradient
              colors={makeTheme.button.primaryGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{
                width: isMd ? 32 : 28,
                height: isMd ? 32 : 28,
                borderRadius: 10,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Play width={isMd ? 18 : 16} height={isMd ? 18 : 16} color={makeTheme.button.textOnPrimary} />
            </LinearGradient>

            <View style={{ flex: 1 }}>
              <MakeText weight="semibold" style={{ fontSize: isMd ? 16 : 14 }}>
                {hasGameInProgress ? 'Continue' : 'Free Play'}
              </MakeText>
              <MakeText tone="secondary" style={{ fontSize: 12 }}>
                {hasGameInProgress
                  ? `${lastDifficultyLabel} • ${lastModeLabel} — ${progressClamped}% done`
                  : hasQuickStart
                    ? `${lastDifficultyLabel} • ${lastModeLabel}`
                    : 'Choose your first puzzle'}
              </MakeText>
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {hasGameInProgress ? (
              <View ref={anchorRef} collapsable={false} style={{ position: 'relative' }}>
                <MakePrimaryIconProgressButton
                  accessibilityLabel="Free Play resume"
                  onPress={(e) => {
                    // Stop bubbling to the card-level pressable (web) so onPrimary fires once.
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    (e as any)?.stopPropagation?.();
                    onPrimary();
                  }}
                  onHoverIn={() => {
                    setHovered(true);
                  }}
                  onHoverOut={() => setHovered(false)}
                >
                  <Play width={16} height={16} color={makeTheme.button.textOnPrimary} fill={makeTheme.button.textOnPrimary} />
                  <View
                    style={{
                      width: 24,
                      height: 6,
                      borderRadius: 999,
                      overflow: 'hidden',
                      backgroundColor: rgbaFromHex(makeTheme.button.textOnPrimary, 0.2),
                    }}
                  >
                    <View
                      style={{
                        width: `${Math.max(10, progressClamped)}%`,
                        height: '100%',
                        minWidth: 6,
                        backgroundColor: makeTheme.button.textOnPrimary,
                        opacity: 0.8,
                      }}
                    />
                  </View>
                </MakePrimaryIconProgressButton>

                {showTooltip ? (
                  // Avoid `react-dom` portals in exported builds (we've seen hard crashes when the portal container is unavailable).
                  // Instead, use a fixed-position tooltip on web when we can measure the anchor, and fall back to an in-card tooltip otherwise.
                  <View
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      bottom: tooltipBottomOffset,
                      zIndex: 9999,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: makeTheme.card.border,
                      backgroundColor: makeTheme.card.background,
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      // Positioned inside the card. `position: fixed` was tried here to
                      // escape clipping, but MakeCard's backdrop-filter makes the card a
                      // containing block, so fixed coordinates were measured from the card
                      // and the tooltip landed hundreds of pixels away. The card sets
                      // overflow: visible precisely so an absolutely positioned tooltip can
                      // escape it, which needs no measurement and cannot drift.
                      ...(Platform.OS === 'web'
                        ? ({
                            boxShadow: '0 12px 32px rgba(0,0,0,0.25)',
                            backdropFilter: 'blur(24px)',
                            WebkitBackdropFilter: 'blur(24px)',
                            left: '50%',
                            transform: 'translateX(-50%)',
                            // Make tooltip is w-fit (web-only)
                            width: 'fit-content',
                            maxWidth: 320,
                          } as unknown as object)
                        : null),
                    }}
                  >
                    <View
                      style={{
                        position: 'absolute',
                        bottom: -5,
                        width: 10,
                        height: 10,
                        backgroundColor: makeTheme.card.background,
                        borderRightWidth: 1,
                        borderBottomWidth: 1,
                        borderColor: makeTheme.card.border,
                        ...(Platform.OS === 'web'
                          ? ({
                              backdropFilter: 'blur(24px)',
                              WebkitBackdropFilter: 'blur(24px)',
                              left: '50%',
                              transform: 'translateX(-50%) rotate(45deg)',
                            } as unknown as object)
                          : null),
                      }}
                    />
                    <MakeText style={{ fontSize: 14, lineHeight: 18 }}>Game in Progress</MakeText>
                    <View style={{ height: 4 }} />
                    <View style={{ gap: 2 }}>
                      <MakeText tone="secondary" style={{ fontSize: 12, lineHeight: 16 }}>
                        {lastDifficultyLabel} • {lastModeLabel}
                      </MakeText>
                      <MakeText tone="secondary" style={{ fontSize: 12, lineHeight: 16 }}>
                        {progressClamped}% Complete
                      </MakeText>
                      {tooltipRunStats}
                    </View>
                  </View>
                ) : null}
              </View>
            ) : (
              <MakeButton
                accessibilityLabel="Free Play play"
                title=""
                elevation="flat"
                radius={10}
                onPress={(e) => {
                  // Stop bubbling to the card-level pressable (web) so onPrimary fires once.
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  (e as any)?.stopPropagation?.();
                  onPrimary();
                }}
                leftIcon={<Play width={16} height={16} color={makeTheme.button.textOnPrimary} />}
                contentStyle={{ width: 36, height: 36, paddingVertical: 0, paddingHorizontal: 0 }}
              />
            )}
          </View>
        </View>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Free Play setup"
        onPress={() => {
          if (hasGameInProgress) {
            setAbandonOpen(true);
            return;
          }
          onSetup();
        }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          borderTopWidth: 1,
          borderTopColor: makeTheme.card.border,
          paddingVertical: 9,
          paddingHorizontal: isMd ? 16 : 12,
        }}
      >
        <Plus width={14} height={14} color={makeTheme.text.secondary} />
        <MakeText tone="secondary" style={{ fontSize: 12, flex: 1 }}>
          New game — choose type and difficulty
        </MakeText>
        <ChevronRight width={14} height={14} color={makeTheme.text.secondary} />
      </Pressable>

      {/* Abandon confirm
          On web, `Modal` uses portals internally; avoid mounting it until needed to prevent hard crashes in certain export/hydration states. */}
      {abandonOpen ? (
        <Modal transparent visible animationType="fade" onRequestClose={() => setAbandonOpen(false)}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close abandon dialog"
            onPress={() => setAbandonOpen(false)}
            style={{
              flex: 1,
              padding: 16,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(0,0,0,0.55)',
            }}
          >
            <Pressable
              accessibilityRole="none"
              onPress={(e) => {
                const maybe = e as unknown as { stopPropagation?: () => void };
                maybe.stopPropagation?.();
              }}
              style={{ width: '100%', maxWidth: 420 }}
            >
              <MakeCard style={{ borderRadius: 18 }}>
                <View style={{ padding: 16, gap: 12 }}>
                  <MakeText weight="bold" style={{ fontSize: 18 }}>
                    Abandon Current Game?
                  </MakeText>
                  <MakeText tone="secondary">
                    You have a free play game in progress. Starting a new setup will abandon your current game and you'll lose all progress.
                  </MakeText>

                  <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
                    <MakeButton title="Cancel" variant="secondary" elevation="flat" onPress={() => setAbandonOpen(false)} />
                    <MakeButton
                      title="Abandon & Setup"
                      elevation="flat"
                      onPress={async () => {
                        setAbandonOpen(false);
                        await onAbandonAndSetup?.();
                      }}
                      contentStyle={{ backgroundColor: 'rgba(239,68,68,0.40)', borderColor: 'rgba(239,68,68,0.80)' }}
                    />
                  </View>
                </View>
              </MakeCard>
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </MakeCard>
  );
}


