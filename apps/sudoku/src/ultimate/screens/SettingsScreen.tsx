import React from 'react';
import { Modal, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Cloud,
  Gamepad2,
  Grid3x3,
  Info,
  Lightbulb,
  Maximize2,
  Palette,
  Play,
  Sunrise,
  Vibrate,
  Volume2,
} from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeSwitch } from '../../components/make/MakeSwitch';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { Slider } from '../../components/Slider';
import { usePlayerStore } from '../../state/usePlayerStore';
import { useSettingsStore } from '../../state/useSettingsStore';
import { GridCustomizerModal } from '../components/GridCustomizerModal';
import { isHapticsSupported, isSoundSupported, playDigitPlaced, vibrateDigitPlaced } from '../../services/audio';
import {
  AUDIO_LIMITS,
  getAudioSettings,
  getGameplaySettings,
  getMistakeDisplay,
  getSettingsToggles,
  setAudioSettings,
  setGameplaySettings,
  setSettingsToggles,
} from '../../services/settingsModel';
import { updateLocalSettings } from '../../services/settings';
import { cloudSyncRowValue } from './cloudSyncModel';
import { HINT_MODE_OPTIONS, MISTAKE_DISPLAY_OPTIONS } from './gameplayOptionsModel';

function InfoHelp({ text, label }: { text: string; label: string }) {
  const [open, setOpen] = React.useState(false);
  const [pinned, setPinned] = React.useState(false);
  const { theme: makeTheme } = useMakeTheme();
  const { width: viewportWidth } = useWindowDimensions();
  // 280 is the design width, but it overflows the card (and gets clipped) on a 320px screen.
  const tooltipWidth = Math.max(180, Math.min(280, viewportWidth - 96));

  if (Platform.OS === 'web') {
    const isShown = open || pinned;
    return (
      <View style={{ position: 'relative' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          onHoverIn={() => setOpen(true)}
          onHoverOut={() => {
            if (!pinned) setOpen(false);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            if (!pinned) setOpen(false);
          }}
          onPress={() => setPinned((v) => !v)}
          style={({ pressed }) => ({
            padding: 4,
            borderRadius: 999,
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Info width={14} height={14} color={makeTheme.text.muted} />
        </Pressable>

        {isShown ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 22,
              left: 0,
              width: tooltipWidth,
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: makeTheme.card.border,
              backgroundColor: makeTheme.card.background,
              ...(Platform.OS === 'web'
                ? ({
                    backdropFilter: 'blur(14px)',
                    boxShadow: '0 10px 28px rgba(0,0,0,0.25)',
                  } as unknown as object)
                : null),
            }}
          >
            <MakeText tone="secondary" style={{ fontSize: 12, lineHeight: 16 }}>
              {text}
            </MakeText>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          padding: 4,
          borderRadius: 999,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Info width={14} height={14} color={makeTheme.text.muted} />
      </Pressable>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close help"
          onPress={() => setOpen(false)}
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
              <View style={{ padding: 16 }}>
                <MakeText weight="semibold" style={{ marginBottom: 8 }}>
                  {label}
                </MakeText>
                <MakeText tone="secondary" style={{ lineHeight: 20 }}>
                  {text}
                </MakeText>
                <View style={{ height: 12 }} />
                <MakeButton title="Close" variant="secondary" elevation="flat" onPress={() => setOpen(false)} />
              </View>
            </MakeCard>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

type SelectOption<T extends string> = { value: T; label: string };

function MakeSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  accessibilityLabel,
}: {
  label: string;
  value: T;
  options: readonly [SelectOption<T>, ...SelectOption<T>[]];
  onChange: (next: T) => void;
  disabled?: boolean;
  accessibilityLabel: string;
}) {
  const [open, setOpen] = React.useState(false);
  const { theme: makeTheme } = useMakeTheme();
  const current = options.find((o) => o.value === value) ?? options[0];

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          borderWidth: 1,
          borderColor: makeTheme.input.border,
          backgroundColor: makeTheme.input.background,
          borderRadius: 12,
          paddingHorizontal: 12,
          paddingVertical: 10,
          opacity: disabled ? 0.6 : pressed ? 0.92 : 1,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        })}
      >
        <MakeText>{current.label}</MakeText>
        <ChevronDown width={16} height={16} color={makeTheme.text.muted} />
      </Pressable>

      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Close ${label} picker`}
          onPress={() => setOpen(false)}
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
              <View style={{ padding: 16, gap: 10 }}>
                <MakeText weight="semibold">{label}</MakeText>
                {options.map((opt) => {
                  const selected = opt.value === value;
                  return (
                    <Pressable
                      key={opt.value}
                      accessibilityRole="button"
                      accessibilityLabel={`${label}: ${opt.label}`}
                      onPress={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      style={({ pressed }) => ({
                        paddingVertical: 12,
                        paddingHorizontal: 12,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: selected ? makeTheme.accent : makeTheme.card.border,
                        backgroundColor: makeTheme.card.background,
                        opacity: pressed ? 0.92 : 1,
                      })}
                    >
                      <MakeText weight="semibold" style={{ color: selected ? makeTheme.accent : makeTheme.text.primary }}>
                        {opt.label}
                      </MakeText>
                    </Pressable>
                  );
                })}
                <View style={{ height: 4 }} />
                <MakeButton title="Close" variant="secondary" elevation="flat" onPress={() => setOpen(false)} />
              </View>
            </MakeCard>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

/**
 * Inline segmented chips — a radio group with no popup of any kind.
 * Selection applies immediately via onChange; nothing to open or dismiss.
 */
function SegmentedChips<T extends string>({
  groupLabel,
  value,
  options,
  onChange,
}: {
  groupLabel: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (next: T) => void;
}) {
  const { theme: makeTheme } = useMakeTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={groupLabel}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="radio"
            accessibilityLabel={`${groupLabel}: ${opt.label}`}
            accessibilityState={{ checked: selected }}
            onPress={() => {
              if (!selected) onChange(opt.value);
            }}
            style={({ pressed }) => ({
              paddingVertical: 6,
              paddingHorizontal: 12,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: selected ? makeTheme.accent : makeTheme.input.border,
              backgroundColor: makeTheme.input.background,
              opacity: pressed ? 0.92 : 1,
            })}
          >
            <MakeText
              weight={selected ? 'semibold' : 'regular'}
              style={{ fontSize: 13, color: selected ? makeTheme.accent : makeTheme.text.primary }}
            >
              {opt.label}
            </MakeText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function UltimateSettingsScreen({ onBack }: { onBack: () => void }) {
  const { theme: makeTheme, themeType, setThemeType } = useMakeTheme();
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const isLg = width >= 1024;
  const [language, setLanguage] = React.useState<'en' | 'es' | 'fr' | 'de' | 'ja' | 'zh'>('en');
  const [gridCustomizerOpen, setGridCustomizerOpen] = React.useState(false);

  const deviceId = usePlayerStore((s) => s.deviceId) ?? 'unknown';
  const settings = useSettingsStore((s) => s.settings);

  // Cloud sync row: read-only view of the live settings-sync state (see cloudSyncModel.ts
  // for why this pipeline and not the never-invoked puzzle-save sync).
  const syncStatus = useSettingsStore((s) => s.syncStatus);
  const lastSyncAtMs = useSettingsStore((s) => s.lastSyncAtMs);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  React.useEffect(() => {
    // Keep "Synced · Xm ago" from going stale while the screen sits open. A slow text
    // refresh, not an animation — nothing here moves, so reduced-motion is unaffected.
    if (syncStatus !== 'ok' || lastSyncAtMs == null) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [syncStatus, lastSyncAtMs]);

  if (!settings) {
    return (
      <MakeScreen scroll={false}>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <MakeText weight="bold" style={{ fontSize: 24 }}>
            Settings
          </MakeText>
          <MakeText tone="muted">Loading…</MakeText>
        </View>
      </MakeScreen>
    );
  }

  const toggles = getSettingsToggles(settings);
  const gameplay = getGameplaySettings(settings);
  const audio = getAudioSettings(settings);
  // Capability probes, not hooks: cheap, and they never create an AudioContext.
  // Controls the browser cannot deliver are hidden rather than shown dead.
  const soundSupported = isSoundSupported();
  const hapticsSupported = isHapticsSupported();
  const zenDisabled = toggles.zenMode;
  const mistakeDisplay = getMistakeDisplay(settings);
  const themeOptions: readonly [SelectOption<typeof themeType>, ...SelectOption<typeof themeType>[]] = [
    { value: 'default', label: 'Default' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
    { value: 'grayscale', label: 'Grayscale' },
    { value: 'device', label: 'Match Device' },
  ];
  const languageOptions: readonly [SelectOption<typeof language>, ...SelectOption<typeof language>[]] = [
    { value: 'en', label: 'English' },
    { value: 'es', label: 'Español' },
    { value: 'fr', label: 'Français' },
    { value: 'de', label: 'Deutsch' },
    { value: 'ja', label: '日本語' },
    { value: 'zh', label: '中文' },
  ];
  return (
    <MakeScreen style={{ paddingHorizontal: 0, paddingTop: 32, paddingBottom: 96 }}>
      <View style={{ width: '100%', maxWidth: 896, alignSelf: 'center' }}>
        <GridCustomizerModal open={gridCustomizerOpen} onClose={() => setGridCustomizerOpen(false)} settings={settings} deviceId={deviceId} />
        {/* Header */}
        <View style={{ marginBottom: 32, paddingHorizontal: 16 }}>
          <View style={{ marginBottom: 16, alignSelf: 'flex-start' }}>
        <MakeButton
          accessibilityLabel="Back"
          title="Back"
              variant="ghost"
              elevation="flat"
          onPress={onBack}
              leftIcon={<ArrowLeft width={16} height={16} color={makeTheme.text.primary} />}
              contentStyle={{ paddingVertical: 10, paddingHorizontal: 12 }}
        />
          </View>
          <MakeText weight="bold" style={{ fontSize: isMd ? 36 : 30 }}>
            Settings
          </MakeText>
            </View>

        {/* Sections */}
        <View style={{ paddingHorizontal: 16, gap: 20 }}>

        {/* Gameplay */}
        <MakeCard style={[{ borderRadius: 16 }, Platform.select({ web: { boxShadow: '0 20px 50px rgba(0,0,0,0.20)' } as unknown as object, ios: { shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 10 } }, android: { elevation: 10 } })]}>
          <View style={{ padding: 20, gap: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Gamepad2 width={24} height={24} color={makeTheme.accent} />
              <MakeText weight="semibold" style={{ fontSize: 20 }}>
                Gameplay
              </MakeText>
            </View>

            {/* 2-column layout on desktop */}
            <View style={{ flexDirection: isLg ? 'row' : 'column', flexWrap: isLg ? 'wrap' : 'nowrap', gap: 16 }}>
              <View style={{ width: isLg ? '48%' : '100%', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Grid3x3 width={16} height={16} color={toggles.autoCandidates ? makeTheme.accent : makeTheme.text.muted} />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                  <MakeText tone={toggles.autoCandidates ? 'secondary' : 'muted'} style={{ fontSize: 14 }}>
                    Auto Candidates
                  </MakeText>
                  <InfoHelp label="Auto Candidates help" text="Shows pencil-mark candidates in empty cells. Updates automatically as the board changes." />
                </View>
                <MakeSwitch
                  accessibilityLabel="Auto Candidates"
                  value={toggles.autoCandidates}
                  onChange={(autoCandidates) => {
                    const next = setSettingsToggles(settings, { autoCandidates }, { updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
                updateLocalSettings(next);
              }}
                />
              </View>

              <View style={{ width: isLg ? '48%' : '100%', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <ArrowRight width={16} height={16} color={toggles.autoAdvance ? makeTheme.accent : makeTheme.text.muted} />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                  <MakeText tone={toggles.autoAdvance ? 'secondary' : 'muted'} style={{ fontSize: 14 }}>
                    Auto-advance
                  </MakeText>
                  <InfoHelp label="Auto-advance help" text="After you type a number, selection moves to the next cell. Hold Shift to move backward." />
                </View>
                <MakeSwitch
                  accessibilityLabel="Auto-advance"
                  value={toggles.autoAdvance}
                  onChange={(autoAdvance) => {
                    const next = setSettingsToggles(settings, { autoAdvance }, { updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
                updateLocalSettings(next);
              }}
                />
              </View>

              {/* Zen is a saved preference, so it belongs here as well as on the Free Play setup
                  screen. Both write the same setting and both are the same kind of control (a
                  switch), so the two no longer contradict each other the way a mode-picker did. */}
              <View style={{ width: isLg ? '48%' : '100%', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Sunrise width={16} height={16} color={toggles.zenMode ? makeTheme.accent : makeTheme.text.muted} />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                  <MakeText tone={toggles.zenMode ? 'secondary' : 'muted'} style={{ fontSize: 14 }}>
                    Zen mode
                  </MakeText>
                  <InfoHelp
                    label="Zen mode help"
                    text="Free Play only. Unlimited lives, and the timer, score and mistake count are hidden. Daily Challenge is always played under its own rules and ignores this setting."
                  />
                </View>
                <MakeSwitch
                  accessibilityLabel="Zen mode"
                  value={toggles.zenMode}
                  onChange={(zenMode) => {
                    const next = setSettingsToggles(settings, { zenMode }, { updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
                    updateLocalSettings(next);
                  }}
                />
              </View>

              <View style={{ width: isLg ? '48%' : '100%', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Lightbulb width={16} height={16} color={makeTheme.accent} />
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MakeText tone="secondary" style={{ fontSize: 14 }}>
                      Hint mode
                    </MakeText>
                    <InfoHelp
                      label="Hint mode help"
                      text="Choose how the Hint button helps: • Direct: place a correct digit. • Logic: highlight a solvable cell and explain. • Assist: show candidates and safe numbers. • Escalate: highlight → candidates → reveal."
                    />
                  </View>
                </View>
                <SegmentedChips
                  groupLabel="Hint mode"
                  value={gameplay.hintMode}
                  options={HINT_MODE_OPTIONS}
                  onChange={(hintMode) => {
                    const next = setGameplaySettings(settings, { hintMode }, { updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
                    updateLocalSettings(next);
                  }}
                />
              </View>
            </View>

            <View style={{ height: 1, backgroundColor: makeTheme.card.border, opacity: 0.8 }} />

            {/* Lives Limit (full width) */}
            <View style={{ opacity: zenDisabled ? 0.5 : 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <MakeText tone="secondary" style={{ fontSize: 14 }}>
                    Lives
              </MakeText>
                  <InfoHelp
                    label="Lives help"
                    text="Lives limit how many wrong entries you can make in Free Play. Set to 11 for Unlimited. Disabled in Zen mode (Lives are Unlimited). Daily puzzles use fixed Lives by difficulty; this setting won't override Daily."
                  />
                </View>
                <MakeText style={{ fontSize: 14 }}>{gameplay.livesLimit === 11 ? '∞' : String(gameplay.livesLimit)}</MakeText>
              </View>
              <Slider
                accessibilityLabel="Lives limit"
                // Zen mode means unlimited lives: the control is dimmed, so it must
                // actually be inert (and announce itself as disabled) too.
                disabled={zenDisabled}
                value={gameplay.livesLimit}
                min={0}
                max={11}
                step={1}
                onChange={(livesLimit) => {
                  const next = setGameplaySettings(settings, { livesLimit }, { updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
                  updateLocalSettings(next);
                }}
              />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                <MakeText tone="muted" style={{ fontSize: 12 }}>
                  0
                </MakeText>
                <MakeText tone="muted" style={{ fontSize: 12 }}>
                  ∞
              </MakeText>
              </View>
            </View>

            <View style={{ height: 1, backgroundColor: makeTheme.card.border, opacity: 0.8 }} />

            {/* Mistake display (full width): inline option cards, no popup.
                Display-only — mistake counting, lives and scoring are identical in
                every mode, which is exactly what the help text says. */}
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>
                  Mistake display
                </MakeText>
                <InfoHelp
                  label="Mistake display help"
                  text="Choose how much the board checks while you play. This only changes what you see — a wrong entry always costs a life, and scoring is unchanged. Conflicts are visible duplicates in a row, column, box, or diagonal."
                />
              </View>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel="Mistake display"
                style={{ flexDirection: isLg ? 'row' : 'column', gap: 8 }}
              >
                {MISTAKE_DISPLAY_OPTIONS.map((opt) => {
                  const selected = opt.value === mistakeDisplay;
                  return (
                    <Pressable
                      key={opt.value}
                      accessibilityRole="radio"
                      accessibilityLabel={`Mistake display: ${opt.label}`}
                      accessibilityState={{ checked: selected }}
                      onPress={() => {
                        if (selected) return;
                        const next = setGameplaySettings(
                          settings,
                          { mistakeDisplay: opt.value },
                          { updatedAtMs: Date.now(), updatedByDeviceId: deviceId },
                        );
                        updateLocalSettings(next);
                      }}
                      style={({ pressed }) => ({
                        flex: isLg ? 1 : undefined,
                        borderWidth: 1,
                        borderColor: selected ? makeTheme.accent : makeTheme.input.border,
                        backgroundColor: makeTheme.input.background,
                        borderRadius: 12,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        gap: 4,
                        opacity: pressed ? 0.92 : 1,
                      })}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <MakeText
                          weight="semibold"
                          style={{ fontSize: 14, color: selected ? makeTheme.accent : makeTheme.text.primary }}
                        >
                          {opt.label}
                        </MakeText>
                        {opt.isDefault ? (
                          <View
                            style={{
                              borderRadius: 999,
                              borderWidth: 1,
                              borderColor: makeTheme.card.border,
                              paddingHorizontal: 6,
                              paddingVertical: 1,
                            }}
                          >
                            <MakeText tone="muted" style={{ fontSize: 10 }}>
                              Default
                            </MakeText>
                          </View>
                        ) : null}
                      </View>
                      <MakeText tone="muted" style={{ fontSize: 12, lineHeight: 16 }}>
                        {opt.description}
                      </MakeText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        </MakeCard>

        {/* Grid Customization */}
        <MakeCard
          style={[
            { borderRadius: 16 },
            Platform.select({
              web: { boxShadow: '0 20px 50px rgba(0,0,0,0.20)' } as unknown as object,
              ios: { shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 10 } },
              android: { elevation: 10 },
            }),
          ]}
        >
          <View style={{ padding: 20, gap: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Maximize2 width={24} height={24} color={makeTheme.accent} />
              <MakeText weight="semibold" style={{ fontSize: 20 }}>
                Grid Customization
              </MakeText>
            </View>

            <MakeText tone="secondary" style={{ fontSize: 14 }}>
              Adjust grid size, digit size, note size, and highlight settings with a full-screen preview.
            </MakeText>

            <MakeButton
              title="Customize Grid"
              accessibilityLabel="Customize Grid"
              elevation="flat"
              radius={12}
              onPress={() => setGridCustomizerOpen(true)}
              leftIcon={<Maximize2 width={18} height={18} color={makeTheme.button.textOnPrimary} />}
              contentStyle={{ height: 44, paddingVertical: 0, paddingHorizontal: 18 }}
            />
          </View>
        </MakeCard>

        {/* Sound & Haptics — restored now that these controls actually do something.
            Sound effects are synthesized in the browser (Web Audio, no audio files); haptics
            use navigator.vibrate. Each row is hidden entirely where the browser cannot
            deliver it, rather than showing a switch that does nothing.
            Music is still absent on purpose: a background loop needs a real audio asset, and
            a synthesized one would be unpleasant. Its saved setting is left untouched. */}
        {soundSupported || hapticsSupported ? (
          <MakeCard
            style={[
              { borderRadius: 16 },
              Platform.select({
                web: { boxShadow: '0 20px 50px rgba(0,0,0,0.20)' } as unknown as object,
                ios: { shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 10 } },
                android: { elevation: 10 },
              }),
            ]}
          >
            <View style={{ padding: 20, gap: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Volume2 width={24} height={24} color={makeTheme.accent} />
                <MakeText weight="semibold" style={{ fontSize: 20 }}>
                  Sound & Haptics
                </MakeText>
              </View>

              {soundSupported ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Volume2 width={16} height={16} color={toggles.soundEnabled ? makeTheme.accent : makeTheme.text.muted} />
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, flexShrink: 1 }}>
                      <MakeText tone={toggles.soundEnabled ? 'secondary' : 'muted'} style={{ fontSize: 14 }}>
                        Sound Effects
                      </MakeText>
                      <InfoHelp
                        label="Sound Effects help"
                        text="Short, soft tones when you place a number, make a mistake, and finish a puzzle. Your browser generates them — nothing is downloaded."
                      />
                    </View>
                    <MakeSwitch
                      accessibilityLabel="Sound Effects"
                      value={toggles.soundEnabled}
                      onChange={(soundEnabled) => {
                        const next = setSettingsToggles(settings, { soundEnabled }, { updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
                        updateLocalSettings(next);
                        // Switching it on previews the sound, so the control confirms itself.
                        if (soundEnabled) playDigitPlaced();
                      }}
                    />
                  </View>

                  <View style={{ opacity: toggles.soundEnabled ? 1 : 0.5 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
                      <MakeText tone="secondary" style={{ fontSize: 14 }}>
                        Volume
                      </MakeText>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <MakeText style={{ fontSize: 14, fontVariant: ['tabular-nums'] }}>{`${audio.soundVolume}%`}</MakeText>
                        <MakeButton
                          title="Test"
                          accessibilityLabel="Play a test sound"
                          variant="secondary"
                          elevation="flat"
                          radius={10}
                          disabled={!toggles.soundEnabled}
                          onPress={() => playDigitPlaced()}
                          leftIcon={<Play width={14} height={14} color={makeTheme.text.primary} />}
                          contentGap={6}
                          contentStyle={{ paddingVertical: 6, paddingHorizontal: 12 }}
                          titleStyle={{ fontSize: 13 }}
                        />
                      </View>
                    </View>
                    <Slider
                      accessibilityLabel="Sound volume"
                      disabled={!toggles.soundEnabled}
                      value={audio.soundVolume}
                      min={AUDIO_LIMITS.volume.min}
                      max={AUDIO_LIMITS.volume.max}
                      step={AUDIO_LIMITS.volume.step}
                      onChange={(soundVolume) => {
                        const next = setAudioSettings(settings, { soundVolume }, { updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
                        updateLocalSettings(next);
                      }}
                    />
                  </View>
                </>
              ) : null}

              {soundSupported && hapticsSupported ? (
                <View style={{ height: 1, backgroundColor: makeTheme.card.border, opacity: 0.8 }} />
              ) : null}

              {hapticsSupported ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Vibrate width={16} height={16} color={toggles.hapticsEnabled ? makeTheme.accent : makeTheme.text.muted} />
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, flexShrink: 1 }}>
                    <MakeText tone={toggles.hapticsEnabled ? 'secondary' : 'muted'} style={{ fontSize: 14 }}>
                      Haptics
                    </MakeText>
                    <InfoHelp
                      label="Haptics help"
                      text="A brief buzz on a mistake and a short flourish on a win. Only on devices that can vibrate, which is most phones but not desktops."
                    />
                  </View>
                  <MakeSwitch
                    accessibilityLabel="Haptics"
                    value={toggles.hapticsEnabled}
                    onChange={(hapticsEnabled) => {
                      const next = setSettingsToggles(settings, { hapticsEnabled }, { updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
                      updateLocalSettings(next);
                      // Switching it on buzzes once, so the control confirms itself.
                      if (hapticsEnabled) vibrateDigitPlaced();
                    }}
                  />
                </View>
              ) : null}
            </View>
          </MakeCard>
        ) : null}

        {/* Preferences */}
        <MakeCard
          style={[
            { borderRadius: 16 },
            Platform.select({
              web: { boxShadow: '0 20px 50px rgba(0,0,0,0.20)' } as unknown as object,
              ios: { shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 10 } },
              android: { elevation: 10 },
            }),
          ]}
        >
          <View style={{ padding: 20, gap: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Palette width={24} height={24} color={makeTheme.accent} />
              <MakeText weight="semibold" style={{ fontSize: 20 }}>
                Preferences
              </MakeText>
            </View>

            <View style={{ flexDirection: isLg ? 'row' : 'column', gap: 16 }}>
              <View style={{ flex: 1, gap: 8 }}>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>
                  Theme
                </MakeText>
                <MakeSelect label="Theme" accessibilityLabel="Select theme" value={themeType} options={themeOptions} onChange={setThemeType} />
              </View>

              <View style={{ flex: 1, gap: 8 }}>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>
                  Language
                </MakeText>
                <MakeSelect
                  label="Language"
                  accessibilityLabel="Select language"
                  value={language}
                  options={languageOptions}
                  // UI-only: does not persist or localize yet; kept to match Make layout.
                  onChange={setLanguage}
                />
            <MakeText tone="muted" style={{ fontSize: 12 }}>
                  UI only: localization is not yet wired.
                </MakeText>
              </View>
            </View>

            {/* Cloud sync status (read-only, quiet). Value comes from the live settings-sync
                state; the four labels are the owner-ruled set. No spinner — "Syncing…" is
                static text, so there is nothing to suppress under reduced motion. */}
            <View style={{ height: 1, backgroundColor: makeTheme.card.border, opacity: 0.8 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Cloud width={16} height={16} color={syncStatus === 'ok' ? makeTheme.accent : makeTheme.text.muted} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, flexShrink: 1 }}>
                <MakeText tone="secondary" style={{ fontSize: 14 }}>
                  Cloud sync
                </MakeText>
                <InfoHelp
                  label="Cloud sync help"
                  text="When you're signed in, your settings and stats are backed up to your account. Everything is always saved on this device first, so you can play fully offline. Puzzles in progress stay on this device."
                />
              </View>
              <MakeText tone="muted" style={{ fontSize: 14 }}>
                {cloudSyncRowValue({ status: syncStatus, lastSyncAtMs, nowMs })}
              </MakeText>
            </View>

            {/* Push Notifications toggle removed for the same reason as the audio controls:
                the app never requests permission or sends a notification. The persisted
                field stays put so nothing has to migrate when it is implemented. */}
          </View>
        </MakeCard>

      </View>
      </View>
    </MakeScreen>
  );
}


