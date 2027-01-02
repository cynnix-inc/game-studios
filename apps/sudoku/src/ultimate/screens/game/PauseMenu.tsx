import React from 'react';
import { Platform, View } from 'react-native';
import { BookOpen, Gamepad2, GraduationCap, House, Maximize2, Play, RotateCcw, Settings, X } from 'lucide-react-native';

import { MakeButton } from '../../../components/make/MakeButton';
import { MakeIconButton } from '../../../components/make/MakeIconButton';
import { LIST_GROUP_GAP, MakeListGroup, MakeListRow } from '../../../components/make/MakeList';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { size, space, type as typeScale } from '../../../theme/tokens';
import { FeedbackButton } from '../../sendFeedback/FeedbackButton';
import { ChoiceRow, SettingsSection, ToggleRow } from '../../components/settings/SettingsControls';
import { HINT_MODE_HELP, HINT_MODE_OPTIONS } from '../gameplayOptionsModel';
import type { HintMode } from '../../../services/settingsModel';
import { oneTimeHelperRows, type OneTimeHelperKind } from './hintDrawerModel';

/**
 * The paused game (design system PauseMenu): "Paused" with a Close that resumes play, the puzzle
 * and its frozen time, the two safe exits side by side (stacked on a phone), help in one labelled
 * group (down arrows open in place, right arrows open another screen), grid and settings in a
 * second group, and Restart alone on a red ground with what it clears, before its confirmation.
 */
export function PauseMenu({
  autoResume,
  confirmRestart,
  wide,
  title,
  pausedAt,
  details,
  rulesTitle,
  ruleLines,
  assists,
  warning,
  onResume,
  onSaveHome,
  onPractice,
  onCustomizeGrid,
  onSettings,
  onRestart,
  onCancelRestart,
  onConfirmRestart,
}: {
  /** Paused because the player left the app: "Welcome back". */
  autoResume: boolean;
  confirmRestart: boolean;
  /** 620 wide and up: Resume and Save and go Home sit side by side. */
  wide: boolean;
  title: string;
  /** "02:18"; null when there is no timer (Zen). */
  pausedAt: string | null;
  /** "Skilled · 0 mistakes · 0 hints". */
  details: { text: string; spoken: string }[];
  rulesTitle: string;
  ruleLines: readonly string[];
  /** The Gameplay assists controls, shown when that row is opened. */
  assists: React.ReactNode;
  /** The unsaved-records warning, when there is one. */
  warning: React.ReactNode;
  onResume: () => void;
  onSaveHome: () => void;
  onPractice: () => void;
  onCustomizeGrid: () => void;
  onSettings: () => void;
  onRestart: () => void;
  onCancelRestart: () => void;
  onConfirmRestart: () => void;
}) {
  const { theme } = useMakeTheme();
  const sideBySide = wide ? { paddingHorizontal: space[4] } : undefined;
  const [rulesOpen, setRulesOpen] = React.useState(false);
  const [assistsOpen, setAssistsOpen] = React.useState(false);

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: size.touch }}>
      <MakeText nativeID="pause-title" accessibilityRole="header" style={[typeScale.title2, { flex: 1, color: theme.text.primary }]}>
        {autoResume ? 'Welcome back' : 'Paused'}
      </MakeText>
      <FeedbackButton place="Paused" />
      <MakeIconButton
        accessibilityLabel={confirmRestart ? 'Cancel restart' : 'Resume game'}
        accessibilityHint={confirmRestart ? 'Return to the paused puzzle' : undefined}
        onPress={confirmRestart ? onCancelRestart : onResume}
        icon={<X size={size.iconLg} color={theme.text.primary} />}
      />
    </View>
  );

  if (confirmRestart) {
    return (
      <View style={{ gap: space[5] }}>
        {header}
        {warning}
        <View style={{ gap: space[4] }}>
          <MakeText nativeID="restart-title" accessibilityRole="header" style={[typeScale.title3, { color: theme.text.primary }]}>
            Restart this puzzle?
          </MakeText>
          <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>
            Your entries and notes will be cleared. The original clues will stay the same.
          </MakeText>
          <MakeButton title="Keep playing" size="lg" onPress={onResume} />
          <MakeButton title="Restart puzzle" accessibilityLabel="Restart puzzle" variant="danger" onPress={onConfirmRestart}
            leftIcon={<RotateCcw size={size.icon} color={theme.danger.text} />} />
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: space[5] }}>
      {header}
      {warning}
      {autoResume ? (
        <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>Your game paused while you were away.</MakeText>
      ) : null}
      {/* Kept available for exploration, separate from the screen's name. */}
      <View role="group" accessibilityLabel="Puzzle details" aria-live="off" style={{ gap: space[1] }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space[3] }}>
          <MakeText style={[typeScale.title3, { flex: 1, color: theme.text.primary }]}>{title}</MakeText>
          {pausedAt ? (
            <MakeText accessibilityLabel={`Paused at ${pausedAt}`}
              style={[typeScale.headline, { color: theme.text.primary, fontVariant: ['tabular-nums'] }]}>
              Paused at {pausedAt}
            </MakeText>
          ) : null}
        </View>
        <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
          {details.map((d, i) => (
            <MakeText key={d.spoken} accessibilityLabel={d.spoken}>{(i ? ' · ' : '') + d.text}</MakeText>
          ))}
        </MakeText>
      </View>

      {/* Side by side, each button is half the sheet: tighter sides keep "Save and go Home" on one line. */}
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: space[3] }}>
        <MakeButton
          nativeID="pause-resume"
          // Always "Resume": the X beside the title is "Resume game", and two controls must not share a name.
          title="Resume"
          accessibilityLabel="Resume"
          size="lg"
          onPress={onResume}
          leftIcon={<Play size={size.icon} color={theme.button.textOnPrimary} />}
          style={wide ? { flex: 1 } : undefined}
          contentStyle={sideBySide}
        />
        <MakeButton
          title="Save and go Home"
          variant="secondary"
          size={wide ? 'lg' : 'md'}
          onPress={onSaveHome}
          leftIcon={<House size={size.icon} color={theme.text.primary} />}
          style={wide ? { flex: 1 } : undefined}
          contentStyle={sideBySide}
        />
      </View>

      <View style={{ gap: LIST_GROUP_GAP }}>
        <MakeListGroup label="Puzzle help" labelSize="headline">
          <View>
            <MakeListRow
              icon={BookOpen}
              title={rulesTitle}
              chevron={rulesOpen ? 'up' : 'down'}
              accessibilityState={{ expanded: rulesOpen }}
              {...(Platform.OS === 'web' ? ({ 'aria-expanded': rulesOpen } as object) : null)}
              onPress={() => setRulesOpen((v) => !v)}
            />
            {rulesOpen ? (
              <View style={{ paddingHorizontal: space[4], paddingBottom: space[4], gap: space[2] }}>
                {ruleLines.map((line) => (
                  <MakeText key={line} style={[typeScale.callout, { color: theme.text.secondary }]}>{line}</MakeText>
                ))}
              </View>
            ) : null}
          </View>
          <View>
            <MakeListRow
              icon={Gamepad2}
              title="Gameplay assists"
              chevron={assistsOpen ? 'up' : 'down'}
              accessibilityState={{ expanded: assistsOpen }}
              {...(Platform.OS === 'web' ? ({ 'aria-expanded': assistsOpen } as object) : null)}
              onPress={() => setAssistsOpen((v) => !v)}
            />
            {assistsOpen ? assists : null}
          </View>
          <MakeListRow icon={GraduationCap} title="Practice techniques" onPress={onPractice} />
        </MakeListGroup>

        <MakeListGroup>
          <MakeListRow icon={Maximize2} title="Customize grid" onPress={onCustomizeGrid} />
          <MakeListRow icon={Settings} title="Settings" onPress={onSettings} />
        </MakeListGroup>

        <MakeListGroup tone="danger">
          <MakeListRow
            icon={RotateCcw}
            title="Restart puzzle"
            subtitle="Clears your entries and notes."
            accessibilityLabel="Restart puzzle"
            accessibilityHint="Clears your entries and notes."
            danger
            onPress={onRestart}
          />
        </MakeListGroup>
      </View>
    </View>
  );
}

/**
 * The controls behind "Gameplay assists", in the same rows as Settings so a switch looks and
 * reads the same in both places. One-time helpers act at once (the menu closes first).
 */
export function GameplayAssists({
  lockMode,
  onToggleLock,
  compactKeypad,
  showDigitCounts,
  autoAdvance,
  onToggle,
  hintMode,
  onHintMode,
  daily,
  helperCost,
  checkCellAvailable,
  onHelper,
}: {
  lockMode: boolean;
  onToggleLock: () => void;
  compactKeypad: boolean;
  showDigitCounts: boolean;
  autoAdvance: boolean;
  onToggle: (key: 'compactKeypad' | 'showDigitCounts' | 'autoAdvance', next: boolean) => void;
  hintMode: HintMode;
  onHintMode: (mode: HintMode) => void;
  daily: boolean;
  helperCost: (kind: OneTimeHelperKind) => string;
  checkCellAvailable: boolean;
  onHelper: (kind: OneTimeHelperKind) => void;
}) {
  const { theme } = useMakeTheme();
  return (
    <SettingsSection>
      <ToggleRow title="Lock mode" detail="Choose a digit, then tap empty squares to place it repeatedly."
        value={lockMode} onChange={onToggleLock} />
      <ToggleRow title="Single-row keypad" value={compactKeypad} onChange={(next) => onToggle('compactKeypad', next)} />
      <ToggleRow title="Show remaining counts" value={showDigitCounts} onChange={(next) => onToggle('showDigitCounts', next)} />
      <ToggleRow title="Auto-advance" detail="After you type a number, selection moves to the next square. Hold Shift to move back."
        value={autoAdvance} onChange={(next) => onToggle('autoAdvance', next)} />
      <ChoiceRow title="Hint mode" value={hintMode}
        options={HINT_MODE_OPTIONS.map((o) => ({ ...o, description: HINT_MODE_HELP[o.value] }))}
        onChange={onHintMode} />
      <View style={{ paddingHorizontal: space[4], paddingTop: space[3], gap: 2 }}>
        <MakeText accessibilityRole="header" style={[typeScale.headline, { color: theme.text.primary }]}>One-time helpers</MakeText>
        <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
          {daily ? 'Each helper adds time to your Daily score.' : 'Each helper counts as one hint.'}
        </MakeText>
      </View>
      {oneTimeHelperRows({ checkCellAvailable }).map((row) => (
        <MakeListRow
          key={row.kind}
          title={row.label + (daily ? ' · ' + helperCost(row.kind) : '')}
          accessibilityLabel={row.label}
          subtitle={row.description}
          chevron="none"
          disabled={row.disabled}
          onPress={() => onHelper(row.kind)}
        />
      ))}
    </SettingsSection>
  );
}
