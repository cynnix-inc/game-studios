import React from 'react';
import { Alert, Linking, Platform, View, useWindowDimensions } from 'react-native';
import { BookOpen, Cloud, CloudOff, Gamepad2, Grid3x3, Image as Picture, Palette, User, Users, Volume2 } from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeListGroup, MakeListRow, LIST_GROUP_GAP } from '../../components/make/MakeList';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeScreenHeader } from '../../components/make/MakeScreenHeader';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { usePlayerStore } from '../../state/usePlayerStore';
import { useSettingsStore } from '../../state/useSettingsStore';
import { size, space, type as typeScale } from '../../theme/tokens';
import { HomeScenes } from '../components/HomeScenes';
import { GridCustomizerModal } from '../components/GridCustomizerModal';
import { ChoiceRow, SettingsSection, SliderRow, ToggleRow } from '../components/settings/SettingsControls';
import { isHapticsSupported, isSoundSupported, playDigitPlaced, vibrateDigitPlaced } from '../../services/audio';
import {
  AUDIO_LIMITS, getAudioSettings, getGameplaySettings, getMistakeDisplay, getSettingsToggles,
  setAudioSettings, setGameplaySettings, setSettingsToggles, type SettingsToggles,
} from '../../services/settingsModel';
import { updateLocalSettings } from '../../services/settings';
import { cloudSyncRowValue } from './cloudSyncModel';
import { HINT_MODE_HELP, HINT_MODE_OPTIONS, MISTAKE_DISPLAY_OPTIONS } from './gameplayOptionsModel';
import { goTo, useFeedback } from '../sendFeedback/useFeedback';

const themes = [
  { value: 'default', label: 'Default' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'grayscale', label: 'Grayscale' },
  { value: 'device', label: 'Match device' },
] as const;


type SectionId = 'gameplay' | 'scenes' | 'theme' | 'sound';

export function UltimateSettingsScreen({ onBack, backLabel = 'Back to Home', onGuide, onAccount, signedIn }: {
  /** Back to whoever opened Settings: Home, or the paused game. */
  onBack: () => void;
  /** Spoken label for the back arrow, naming where it returns ("Back to Home", "Back to game"). */
  backLabel?: string;
  /** Opens How to play over Settings; closing it returns here. */
  onGuide?: () => void;
  /** Guests: opens Sign in over Settings. Signed in: opens the profile. Undefined when accounts are off. */
  onAccount?: () => void;
  /**
   * Whether a player is signed in, so the Account row says the right thing. When the root does not
   * say, a settings sync that has never run (status "idle") is taken to mean a guest.
   */
  signedIn?: boolean;
}) {
  const { theme, themeType, setThemeType } = useMakeTheme();
  const { width } = useWindowDimensions();
  const feedbackOwner = useFeedback((s) => s.access?.owner === true);
  const [section, setSection] = React.useState<SectionId | null>(null);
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

  const header = <MakeScreenHeader title="Settings" onBack={onBack} backLabel={backLabel} />;
  const column = { width: '100%' as const, maxWidth: size.column, alignSelf: 'center' as const };

  if (!settings) return (
    <MakeScreen>
      <View style={column}>
        {header}
        <MakeText style={[typeScale.body, { color: theme.text.secondary, marginTop: space[4] }]}>Loading settings…</MakeText>
      </View>
    </MakeScreen>
  );

  const toggles = getSettingsToggles(settings);
  const gameplay = getGameplaySettings(settings);
  const audio = getAudioSettings(settings);
  const stamp = () => ({ updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
  const sound = isSoundSupported();
  const haptics = isHapticsSupported();
  const soundSummary = [
    sound && (toggles.soundEnabled ? 'Volume ' + audio.soundVolume + '%' : 'Sound off'),
    haptics && (toggles.hapticsEnabled ? 'Haptics on' : 'Haptics off'),
  ].filter(Boolean).join(' · ');
  const lives = gameplay.livesLimit === 11 ? 'Unlimited' : String(gameplay.livesLimit);
  const themeLabel = themes.find((o) => o.value === themeType)?.label ?? '';
  const guest = signedIn === undefined ? syncStatus === 'idle' : !signedIn;
  const toggle = (key: keyof SettingsToggles) => (value: boolean) => {
    updateLocalSettings(setSettingsToggles(settings, { [key]: value }, stamp()));
    if (value && key === 'soundEnabled') playDigitPlaced();
    if (value && key === 'hapticsEnabled') vibrateDigitPlaced();
  };

  /** A row that opens in place (down chevron, up while open). Only one is open at a time. */
  function expander(id: SectionId, icon: typeof Gamepad2, title: string, subtitle: string, body: React.ReactNode) {
    const expanded = section === id;
    return (
      <View>
        <MakeListRow
          icon={icon}
          title={title}
          subtitle={subtitle}
          chevron={expanded ? 'up' : 'down'}
          accessibilityLabel={title}
          accessibilityHint={subtitle}
          accessibilityState={{ expanded }}
          {...(Platform.OS === 'web' ? ({ 'aria-expanded': expanded } as unknown as object) : null)}
          onPress={() => setSection(expanded ? null : id)}
        />
        {expanded ? body : null}
      </View>
    );
  }

  const syncValue = cloudSyncRowValue({ status: syncStatus, lastSyncAtMs, nowMs });
  const SyncIcon = syncStatus === 'idle' ? CloudOff : Cloud;

  return (
    <MakeScreen>
      <GridCustomizerModal open={gridOpen} onClose={() => setGridOpen(false)} settings={settings} deviceId={deviceId} />
      <View style={[column, { paddingTop: width >= 768 ? space[4] : 0, paddingBottom: space[8] }]}>
        {header}
        <View style={{ gap: LIST_GROUP_GAP, marginTop: space[4] }}>
          <MakeListGroup label="Play" labelSize="title3">
            {expander('gameplay', Gamepad2, 'Gameplay', 'Hints, mistakes, lives and Zen mode', (
              <SettingsSection>
                <ChoiceRow title="Hint mode" value={gameplay.hintMode}
                  options={HINT_MODE_OPTIONS.map((o) => ({ ...o, description: HINT_MODE_HELP[o.value] }))}
                  onChange={(hintMode) => updateLocalSettings(setGameplaySettings(settings, { hintMode }, stamp()))} />
                <ChoiceRow title="Mistake display" value={getMistakeDisplay(settings)} options={MISTAKE_DISPLAY_OPTIONS}
                  onChange={(mistakeDisplay) => updateLocalSettings(setGameplaySettings(settings, { mistakeDisplay }, stamp()))} />
                <ToggleRow title="Zen mode" detail="Unlimited lives and no timer for new Free Play games."
                  value={toggles.zenMode} onChange={toggle('zenMode')} />
                <SliderRow title="Lives" valueText={lives} sliderLabel="Lives limit" disabled={toggles.zenMode}
                  detail={toggles.zenMode ? 'Zen mode overrides this limit in Free Play.' : undefined}
                  min={0} max={11} step={1} value={gameplay.livesLimit}
                  onChange={(livesLimit) => updateLocalSettings(setGameplaySettings(settings, { livesLimit }, stamp()))} />
                <ToggleRow title="Auto candidates" detail="Show possible digits in empty squares."
                  value={toggles.autoCandidates} onChange={toggle('autoCandidates')} />
                <ToggleRow title="Auto-advance" detail="Move to the next empty square after an entry."
                  value={toggles.autoAdvance} onChange={toggle('autoAdvance')} />
              </SettingsSection>
            ))}
            <MakeListRow
              icon={Grid3x3}
              title="Customize grid"
              subtitle="Board size, digits, notes and highlights"
              chevron="right"
              accessibilityLabel="Customize grid"
              accessibilityHint="Opens the grid editor with a live preview"
              onPress={() => setGridOpen(true)}
            />
          </MakeListGroup>

          <MakeListGroup label="Look and sound" labelSize="title3">
            {expander('scenes', Picture, 'Home scenes', 'Preview, pin or rotate scenes', (
              <View style={{ padding: space[4], borderTopWidth: 1, borderTopColor: theme.card.border }}><HomeScenes /></View>
            ))}
            {expander('theme', Palette, 'Theme and keypad', themeLabel + ' theme · Keypad layout and counts', (
              <SettingsSection>
                <ChoiceRow title="Theme" options={themes} value={themeType} onChange={setThemeType} />
                <ToggleRow title="Single-row keypad" detail="Off uses two rows on short phones and three elsewhere."
                  value={toggles.compactKeypad} onChange={toggle('compactKeypad')} />
                <ToggleRow title="Show remaining counts" detail="Show how many of each digit are left."
                  value={toggles.showDigitCounts} onChange={toggle('showDigitCounts')} />
              </SettingsSection>
            ))}
            {soundSummary ? expander('sound', Volume2, 'Sound and haptics', soundSummary, (
              <SettingsSection>
                {sound ? <ToggleRow title="Sound effects" value={toggles.soundEnabled} onChange={toggle('soundEnabled')} /> : null}
                {sound && toggles.soundEnabled ? (
                  <SliderRow title="Volume" valueText={audio.soundVolume + '%'} sliderLabel="Sound volume"
                    action={{ title: 'Test', accessibilityLabel: 'Play a test sound', onPress: playDigitPlaced }}
                    value={audio.soundVolume} min={AUDIO_LIMITS.volume.min} max={AUDIO_LIMITS.volume.max}
                    step={AUDIO_LIMITS.volume.step}
                    onChange={(soundVolume) => updateLocalSettings(setAudioSettings(settings, { soundVolume }, stamp()))} />
                ) : null}
                {haptics ? <ToggleRow title="Haptics" detail="Vibrate gently on entry."
                  value={toggles.hapticsEnabled} onChange={toggle('hapticsEnabled')} /> : null}
              </SettingsSection>
            )) : null}
          </MakeListGroup>

          {onGuide || onAccount || feedbackOwner ? (
            <MakeListGroup label="Help and account" labelSize="title3">
              {onGuide ? (
                <MakeListRow icon={BookOpen} title="How to play" subtitle="Learn the rules and try a puzzle" chevron="right"
                  accessibilityLabel="How to play" accessibilityHint="Opens the guide" onPress={onGuide} />
              ) : null}
              {onAccount ? (
                <MakeListRow icon={User} title="Account" chevron="right"
                  subtitle={guest ? 'Sign in to sync settings' : 'Your profile, name and sign out'}
                  accessibilityLabel="Account"
                  accessibilityHint={guest ? 'You will be asked to sign in to sync your settings' : 'Opens your profile'}
                  onPress={onAccount} />
              ) : null}
              {feedbackOwner ? (
                <MakeListRow icon={Users} title="Who can send feedback" subtitle="Add or remove players" chevron="right"
                  onPress={() => goTo({ name: 'people' })} />
              ) : null}
            </MakeListGroup>
          ) : null}

          <View
            accessible
            accessibilityLabel={'Settings sync: ' + syncValue}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[4], minHeight: size.touch }}
          >
            <SyncIcon size={size.icon} color={theme.text.secondary} />
            <MakeText style={[typeScale.callout, { flex: 1, color: theme.text.secondary }]}>Settings sync</MakeText>
            <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>{syncValue}</MakeText>
          </View>
          <View style={{ alignItems: 'center', paddingBottom: space[4] }}>
            <MakeText style={[typeScale.footnote, { textAlign: 'center', color: theme.text.secondary }]}>
              Ultimate Sudoku by Cynnix Studios
            </MakeText>
            <MakeButton
              variant="text"
              compact
              accessibilityRole="link"
              accessibilityLabel="Email Cynnix Studios support at support@cynnixstudios.com"
              title="support@cynnixstudios.com"
              onPress={() => {
                void Linking.openURL('mailto:support@cynnixstudios.com?subject=Ultimate%20Sudoku')
                  .catch(() => Alert.alert('Contact Cynnix Studios', 'Email support@cynnixstudios.com'));
              }}
            />
          </View>
        </View>
      </View>
    </MakeScreen>
  );
}
