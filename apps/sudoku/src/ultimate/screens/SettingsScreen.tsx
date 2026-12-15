import React from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Cloud, Gamepad2, Grid3x3, Image as Picture, Palette, Volume2 } from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeSwitch } from '../../components/make/MakeSwitch';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { Slider } from '../../components/Slider';
import { usePlayerStore } from '../../state/usePlayerStore';
import { useSettingsStore } from '../../state/useSettingsStore';
import { HomeScenes } from '../components/HomeScenes';
import { GridCustomizerModal } from '../components/GridCustomizerModal';
import { isHapticsSupported, isSoundSupported, playDigitPlaced, vibrateDigitPlaced } from '../../services/audio';
import {
  AUDIO_LIMITS, getAudioSettings, getGameplaySettings, getMistakeDisplay, getSettingsToggles,
  setAudioSettings, setGameplaySettings, setSettingsToggles, type SettingsToggles,
} from '../../services/settingsModel';
import { updateLocalSettings } from '../../services/settings';
import { cloudSyncRowValue } from './cloudSyncModel';
import { HINT_MODE_OPTIONS, MISTAKE_DISPLAY_OPTIONS } from './gameplayOptionsModel';
import { FreePlayRow } from './VariantSelectScreen';

const themes = [
  { value: 'default', label: 'Default' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'grayscale', label: 'Grayscale' },
  { value: 'device', label: 'Match Device' },
] as const;

const help = {
  logic: 'Get a question about the next move. Tap Why? for the reasoning.',
  assist: 'See the possible digits for the selected square.',
  escalate: 'Start with a question, then see candidates, then reveal the answer.',
  direct: 'Fill the selected square with the answer.',
};

function Label({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={{ flex: 1, gap: 3 }}>
      <MakeText weight="semibold" style={{ fontSize: 16 }}>{title}</MakeText>
      {detail ? <MakeText tone="secondary" style={{ fontSize: 14, lineHeight: 19 }}>{detail}</MakeText> : null}
    </View>
  );
}

function Toggle({ title, detail, value, change }: {
  title: string; detail?: string; value: boolean; change: (next: boolean) => void;
}) {
  return (
    <FreePlayRow
      minHeight={54}
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={detail}
      accessibilityState={{ checked: value }}
      {...(Platform.OS === 'web' ? {
        'aria-checked': value,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key !== ' ') return;
          e.preventDefault();
          if (!e.repeat) change(!value);
        },
      } : null)}
      onPress={() => change(!value)}
    >
      <Label title={title} detail={detail} />
      <MakeSwitch decorative value={value} />
    </FreePlayRow>
  );
}

function Choices<T extends string>({ title, options, value, change }: {
  title: string;
  options: readonly { value: T; label: string; description?: string }[];
  value: T;
  change: (v: T) => void;
}) {
  const { theme } = useMakeTheme();
  const [open, setOpen] = React.useState(false);
  const selected = options.find((o) => o.value === value);
  const trigger = React.useRef<View>(null);
  return (
    <View>
      <Pressable
        ref={trigger}
        accessibilityRole="button"
        accessibilityLabel={'Select ' + title.toLowerCase()}
        accessibilityValue={{ text: selected?.label }}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ minHeight: 56, flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 8,
          borderTopWidth: 1, borderColor: theme.card.border }}
      >
        <MakeText weight="semibold" style={{ flex: 1, fontSize: 16 }}>{title}</MakeText>
        <MakeText tone="secondary" style={{ flexShrink: 1, maxWidth: '51%', fontSize: 14, textAlign: 'right' }}>{selected?.label}</MakeText>
        <ChevronDown size={17} color={theme.text.secondary} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </Pressable>
      {open ? (
        <View accessibilityRole="radiogroup" accessibilityLabel={title} style={{ paddingLeft: 12 }}>
          {options.map((o) => (
            <FreePlayRow key={o.value} minHeight={48} accessibilityRole="radio"
              accessibilityLabel={title + ': ' + o.label} accessibilityHint={o.description}
              accessibilityState={{ checked: value === o.value }}
              {...(Platform.OS === 'web' ? { 'aria-checked': value === o.value } : null)}
              onPress={() => {
                change(o.value);
                setOpen(false);
                if (Platform.OS === 'web') trigger.current?.focus();
              }}
            >
              <Label title={o.label} detail={o.description} />
              {value === o.value ? <Check size={20} color={theme.accent} /> : null}
            </FreePlayRow>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function UltimateSettingsScreen({ onBack, onGuide, onAccount }: { onBack: () => void; onGuide?: () => void; onAccount?: () => void }) {
  const { theme, themeType, setThemeType } = useMakeTheme();
  const { width, height } = useWindowDimensions();
  const [section, setSection] = React.useState<string | null>(null);
  const [gridOpen, setGridOpen] = React.useState(false);
  const deviceId = usePlayerStore((s) => s.deviceId) ?? 'unknown';
  const settings = useSettingsStore((s) => s.settings);
  const syncStatus = useSettingsStore((s) => s.syncStatus);
  const lastSyncAtMs = useSettingsStore((s) => s.lastSyncAtMs);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (syncStatus !== 'ok' || lastSyncAtMs == null) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [syncStatus, lastSyncAtMs]);

  if (!settings) return (
    <MakeScreen><MakeButton title="Back" onPress={onBack} /><MakeText>Loading settings…</MakeText></MakeScreen>
  );

  const toggles = getSettingsToggles(settings);
  const gameplay = getGameplaySettings(settings);
  const audio = getAudioSettings(settings);
  const stamp = () => ({ updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
  const sound = isSoundSupported();
  const haptics = isHapticsSupported();
  const soundSummary = [
    sound && (toggles.soundEnabled ? 'Sound ' + audio.soundVolume + '%' : 'Sound off'),
    haptics && (toggles.hapticsEnabled ? 'Haptics on' : 'Haptics off'),
  ].filter(Boolean).join(' · ');
  const lives = gameplay.livesLimit === 11 ? 'Unlimited' : String(gameplay.livesLimit);
  const toggle = (key: keyof SettingsToggles) => (value: boolean) => {
    updateLocalSettings(setSettingsToggles(settings, { [key]: value }, stamp()));
    if (value && key === 'soundEnabled') playDigitPlaced();
    if (value && key === 'hapticsEnabled') vibrateDigitPlaced();
  };
  function group(title: string, Icon: typeof Gamepad2, detail: string, body?: React.ReactNode) {
    const expanded = section === title;
    return (
      <>
        <FreePlayRow
          minHeight={height < 700 ? 70 : 82}
          divider={title !== 'Gameplay'}
          accessibilityLabel={body ? title : 'Customize Grid'}
          accessibilityHint={detail}
          accessibilityState={body ? { expanded } : {}}
          {...(Platform.OS === 'web' && body ? { 'aria-expanded': expanded } : null)}
          onPress={() => body ? setSection(expanded ? null : title) : setGridOpen(true)}
        >
          <Icon size={21} color={expanded ? theme.accent : theme.text.secondary} />
          <Label title={title} detail={expanded ? undefined : detail} />
          {expanded ? <ChevronDown size={19} color={theme.accent} /> : <ChevronRight size={19} color={theme.text.secondary} />}
        </FreePlayRow>
        {expanded ? <View style={{ paddingBottom: 18, paddingLeft: width < 375 ? 0 : 16 }}>{body}</View> : null}
      </>
    );
  }
  return (
    <MakeScreen scroll={false} style={{ padding: 0 }}>
      <GridCustomizerModal open={gridOpen} onClose={() => setGridOpen(false)} settings={settings} deviceId={deviceId} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: width < 375 ? 16 : 24, paddingTop: height < 700 ? 12 : 28, paddingBottom: 44 }}>
        <View style={{ width: '100%', maxWidth: 560, alignSelf: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 24, gap: 6 }}>
            <MakeButton accessibilityLabel="Back" title="" variant="ghost" elevation="flat"
              leftIcon={<ChevronLeft size={22} color={theme.text.primary} />}
              contentStyle={{ minHeight: 46, minWidth: 46 }} onPress={onBack} />
            <MakeText accessibilityRole="header" weight="bold" style={{ fontSize: 28, letterSpacing: -0.8 }}>Settings</MakeText>
          </View>
          <MakeCard style={{ paddingHorizontal: width < 375 ? 12 : 16 }}>
            {group('Gameplay', Gamepad2, 'Hints, mistakes, lives and Zen mode', <>
              <Choices title="Hint mode" value={gameplay.hintMode}
                options={HINT_MODE_OPTIONS.map((o) => ({ ...o, description: help[o.value] }))}
                change={(hintMode) => updateLocalSettings(setGameplaySettings(settings, { hintMode }, stamp()))} />
              <Choices title="Mistake display" value={getMistakeDisplay(settings)} options={MISTAKE_DISPLAY_OPTIONS}
                change={(mistakeDisplay) => updateLocalSettings(setGameplaySettings(settings, { mistakeDisplay }, stamp()))} />
              <Toggle title="Zen mode" detail="Unlimited lives and no timer for new Free Play games." value={toggles.zenMode} change={toggle('zenMode')} />
              <View style={{ borderTopWidth: 1, borderColor: theme.card.border, paddingVertical: 10, gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Label title="Lives" detail={toggles.zenMode ? 'Zen overrides this limit in Free Play.' : undefined} />
                  <MakeText tone="secondary">{lives}</MakeText>
                </View>
                <Slider accessibilityLabel="Lives limit" disabled={toggles.zenMode} min={0} max={11} step={1} value={gameplay.livesLimit}
                  onChange={(livesLimit) => updateLocalSettings(setGameplaySettings(settings, { livesLimit }, stamp()))} />
              </View>
              <Toggle title="Auto Candidates" detail="Show possible digits in empty squares." value={toggles.autoCandidates} change={toggle('autoCandidates')} />
              <Toggle title="Auto-advance" detail="Move to the next empty square after an entry." value={toggles.autoAdvance} change={toggle('autoAdvance')} />
            </>)}
            {group('Grid Customization', Grid3x3, 'Board size, digits, notes and highlights')}
            {group('Home scenes', Picture, 'Preview, pin or rotate your collection', <HomeScenes />)}
            {group('Preferences', Palette, (themes.find((o) => o.value === themeType)?.label ?? '') + ' theme · Keypad', <>
              <Choices title="Theme" options={themes} value={themeType} change={setThemeType} />
              <Toggle title="Single-row keypad" detail="Off uses two rows on short phones and three elsewhere." value={toggles.compactKeypad} change={toggle('compactKeypad')} />
              <Toggle title="Show remaining counts" detail="Show how many of each digit are left." value={toggles.showDigitCounts} change={toggle('showDigitCounts')} />
            </>)}
            {soundSummary ? group('Sound & Haptics', Volume2, soundSummary, <>
              {sound ? <>
                <Toggle title="Sound Effects" value={toggles.soundEnabled} change={toggle('soundEnabled')} />
                {toggles.soundEnabled ? <View style={{ paddingBottom: 14 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Label title={'Volume · ' + audio.soundVolume + '%'} />
                    <MakeButton title="Test" accessibilityLabel="Play a test sound" variant="ghost" onPress={playDigitPlaced} />
                  </View>
                  <Slider accessibilityLabel="Sound volume" value={audio.soundVolume} min={AUDIO_LIMITS.volume.min}
                    max={AUDIO_LIMITS.volume.max} step={AUDIO_LIMITS.volume.step}
                    onChange={(soundVolume) => updateLocalSettings(setAudioSettings(settings, { soundVolume }, stamp()))} />
                </View> : null}
              </> : null}
              {haptics ? <Toggle title="Haptics" detail="Vibrate gently on entry." value={toggles.hapticsEnabled} change={toggle('hapticsEnabled')} /> : null}
            </>) : null}
          </MakeCard>
          {onGuide || onAccount ? <View style={{ flexDirection: 'row', justifyContent: 'space-evenly', paddingTop: 8 }}>
            {onGuide ? <MakeButton title="How to play" variant="ghost" onPress={onGuide} /> : null}
            {onAccount ? <MakeButton title="Account" variant="ghost" onPress={onAccount} /> : null}
          </View> : null}
          <View style={{ paddingHorizontal: 14, paddingVertical: 20, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Cloud size={18} color={theme.text.secondary} />
            <MakeText tone="secondary" style={{ flex: 1 }}>Settings sync</MakeText>
            <MakeText tone="secondary" style={{ fontSize: 14 }}>{cloudSyncRowValue({ status: syncStatus, lastSyncAtMs, nowMs })}</MakeText>
          </View>
          <View style={{ alignItems: 'center', paddingBottom: 18 }}>
            <MakeText tone="secondary" style={{ textAlign: 'center', fontSize: 14 }}>
              Ultimate Sudoku by Cynnix Studios
            </MakeText>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Email Cynnix Studios support at support@cynnixstudios.com"
              onPress={() => {
                void Linking.openURL('mailto:support@cynnixstudios.com?subject=Ultimate%20Sudoku')
                  .catch(() => Alert.alert('Contact Cynnix Studios', 'Email support@cynnixstudios.com'));
              }}
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <MakeText weight="medium" style={{ fontSize: 15, textDecorationLine: 'underline' }}>
                support@cynnixstudios.com
              </MakeText>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </MakeScreen>
  );
}
