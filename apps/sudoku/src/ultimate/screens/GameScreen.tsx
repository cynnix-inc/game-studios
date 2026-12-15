import React from 'react';
import { Animated, AppState, Easing, Image, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { UltimateSettingsScreen } from './SettingsScreen';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eraser,
  Copy,
  Edit3,
  Flame,
  Gamepad2,
  Heart,
  Info,
  Lightbulb,
  Lock,
  House,
  Maximize2,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Settings2,
  X,
  Trophy,
  Undo2,
} from 'lucide-react-native';

import { computeScoreMs, getRunTimerElapsedMs, nowUtcDateKey } from '@cynnix-studios/sudoku-core';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { SudokuGrid } from '../../components/SudokuGrid';
import { hasReadLogicHint, usePlayerStore } from '../../state/usePlayerStore';
import { useSettingsStore } from '../../state/useSettingsStore';
import type { MakeTheme } from '../../theme/makeTheme';
import { formatElapsedSecondsMMSS } from './game/formatTime';
import { resultSummary } from './game/resultSummary';
import { nextCorrection, NO_CORRECTION } from './game/fixedTooltipCorrection';
import {
  CLASSIC_RULE_LINE,
  extraRuleLine,
  normalizePlayVariant,
  parityMarksFor,
  subVariantIdForVariant,
} from './game/variantRules';
import { MakeCard } from '../../components/make/MakeCard';
import { GridCustomizerModal } from '../components/GridCustomizerModal';
import {
  MISTAKE_DISPLAY_DEFAULT,
  getGridHighlightSettings,
  getGameplaySettings,
  getMistakeDisplay,
  getSettingsToggles,
  getUiSizingSettings,
  setGameplaySettings,
  setSettingsToggles,
} from '../../services/settingsModel';
import { updateLocalSettings } from '../../services/settings';
import { feedbackDigitPlaced, feedbackMistake, feedbackWin } from '../../services/audio';
import { refreshAchievements } from '../../services/achievements';
import { ALL_AWARDS, puzzleFingerprint } from '../../services/achievementsModel';
import { readLockModePreference, writeLockModePreference } from '../../services/lockModePreference';
import { isDevToolsAllowed } from '../../services/runtimeEnv';
import { markDailyCompleted, readDailyCompletionIndex } from '../../services/dailyCompletion';
import {
  createClientSubmissionId,
  enqueuePendingDailySubmission,
  flushPendingDailySubmissions,
  getDailyAroundYou,
  isRankableUtcDate,
  isSupabaseConfigured,
} from '../../services/leaderboard';
import { ensureDefaultLeaderboardName, previewLeaderboardName } from '../../services/leaderboardName';
import { trackEvent } from '../../services/telemetry';
import { zenActiveFor } from '../../services/zenMode';
import { completedGroup, playLayout } from './game/playLayout';
import { PlayPrompt, type PlayMessage } from './game/PlayPrompt';
import { MakeDigitPad } from '../components/MakeDigitPad';
import { sceneArt } from '../components/sceneArt';
import { activeAccountId } from '../../services/accountScope';
import { writeLocalSave } from '../../services/saves';
import { OnboardingCoachTip } from './onboarding/OnboardingCoachTip';
import { VariantRuleCard } from './onboarding/VariantRuleCard';
import { recordPersonalBest, type PersonalBestUpdate } from '../../services/personalBests';
import { RecordSaveWarning, useUnsavedRecords } from '../components/RecordSaveWarning';
import { DailyResult } from './game/DailyResult';
import { runDailyCompletion, type DailyCompletionOutcome } from './game/dailyCompletionPipeline';
import { resolveDailyRankAfterCompletion } from './game/dailyRankResolution';
import { canCheckSelectedCell } from './game/checkHints';
import { HINT_HELP, hintCost, hintModeChips, oneTimeHelperRows, toolbarHint } from './game/hintDrawerModel';
import { mistakeDisplayGating, solutionWrongCells } from './game/mistakeDisplayGating';
import { wrongEntryFlashCell } from './game/wrongEntryFlash';
import { announceForScreenReaders, clearBoardAnnouncement, trapFocusWithin } from './game/overlayAccessibility';
import { browserClipboardEnv, copyTextToClipboard } from './game/clipboard';
import { buildDailyShareText } from './game/dailyShareText';
import { computeDailyStreak } from './daily/streakModel';
import { celebrationTimings, type CelebrationTimings } from '../motion/celebration';

type Digit = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

function capitalizeDifficulty(difficulty: string): string {
  if (!difficulty) return difficulty;
  return difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
}

/** Formats a daily date key ("YYYY-MM-DD") as a short header date, e.g. "Aug 4". */
function formatDailyHeaderDate(dateKey: string | null): string | null {
  if (!dateKey) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return null;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[Number(m[2]) - 1];
  if (!month) return null;
  return `${month} ${Number(m[3])}`;
}

function Divider({ color }: { color: string }) {
  return <View style={{ height: 1, backgroundColor: color, opacity: 0.9 }} />;
}

type UnlockedAchievement = { id: string; name: string; earnedText: string };

function ResultAchievements({ items }: { items: readonly UnlockedAchievement[] }) {
  const { theme: makeTheme } = useMakeTheme();
  const [expanded, setExpanded] = React.useState(false);
  const label = items.length === 1 ? '1 achievement unlocked' : `${items.length} achievements unlocked`;
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return (
    <View style={{ width: '100%', borderTopWidth: 1, borderColor: makeTheme.card.border }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={label}
        onPress={() => setExpanded((open) => !open)}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: 58,
          gap: 12,
          paddingVertical: 10,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Award aria-hidden size={21} color={makeTheme.text.secondary} />
        <MakeText weight="semibold" style={{ flex: 1, fontSize: 15 }}>{label}</MakeText>
        <Chevron aria-hidden size={18} color={makeTheme.text.secondary} />
      </Pressable>
      {expanded ? (
        <View style={{ gap: 14, paddingLeft: 33, paddingBottom: 12 }}>
          {items.map((item) => (
            <View key={item.id} accessible accessibilityLabel={`Achievement unlocked: ${item.name}. ${item.earnedText}`} style={{ gap: 3 }}>
              <MakeText weight="semibold" style={{ fontSize: 15 }}>{item.name}</MakeText>
              {item.earnedText ? (
                <MakeText tone="secondary" style={{ fontSize: 14, lineHeight: 20 }}>{item.earnedText}</MakeText>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The win badge: a trophy on a warm halo.
 *
 * Module scope for the same reason as the components below — the screen re-renders every second
 * while the timer runs, and a component declared inside it would be a new type on every tick,
 * restarting the animation forever.
 *
 * With reduced motion the badge renders in its final state: same trophy, same halo, no movement.
 * The celebration is decoration only; every number on the card is text.
 */
function CelebrationBadge({ size, color, timings }: { size: number; color: string; timings: CelebrationTimings }) {
  const pop = React.useRef(new Animated.Value(timings.animate ? 0 : 1)).current;
  const pulse = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    if (!timings.animate) {
      pop.setValue(1);
      pulse.setValue(0);
      return;
    }
    const animation = Animated.parallel([
      Animated.timing(pop, {
        toValue: 1,
        duration: timings.iconPopMs,
        easing: Easing.out(Easing.back(1.6)),
        useNativeDriver: Platform.OS !== 'web',
      }),
      Animated.loop(
        Animated.timing(pulse, {
          toValue: 1,
          duration: timings.ringPulseMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: Platform.OS !== 'web',
        }),
        { iterations: timings.ringPulses },
      ),
    ]);
    animation.start();
    return () => animation.stop();
  }, [pop, pulse, timings]);

  const badge = Math.round(size * 1.8);

  return (
    <View style={{ width: badge, height: badge, alignItems: 'center', justifyContent: 'center' }}>
      {timings.animate ? Array.from({ length: 10 }, (_, index) => {
        const angle = index * Math.PI / 5;
        const distance = badge * (index % 2 ? 0.78 : 0.94);
        const travel = (axis: number) => pulse.interpolate({ inputRange: [0, 1], outputRange: [axis * badge * 0.42, axis * distance] });
        return (
          <Animated.View key={index} pointerEvents="none" style={{
            position: 'absolute', width: 4, height: index % 2 ? 4 : 9, borderRadius: 3, backgroundColor: color,
            opacity: pulse.interpolate({ inputRange: [0, 0.18, 1], outputRange: [0, 1, 0] }),
            transform: [{ translateX: travel(Math.sin(angle)) }, { translateY: travel(-Math.cos(angle)) }, { rotate: angle + 'rad' }],
          }} />
        );
      }) : null}
      {/* Static halo: present in both motion modes so the badge never depends on animation to read. */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          width: badge,
          height: badge,
          borderRadius: 999,
          backgroundColor: color,
          opacity: 0.14,
        }}
      />
      {timings.animate ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: badge,
            height: badge,
            borderRadius: 999,
            borderWidth: 2,
            borderColor: color,
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }],
          }}
        />
      ) : null}
      <Animated.View style={{ transform: [{ scale: pop }] }}>
        <Trophy aria-hidden width={size} height={size} color={color} />
      </Animated.View>
    </View>
  );
}

/**
 * Help tooltip for a menu row.
 *
 * Declared at module scope on purpose: while this lived inside UltimateGameScreen, every render
 * (the timer re-renders the screen once a second) created a new component type, so React threw the
 * subtree away and rebuilt it — the tooltip closed itself within a second and keyboard focus on a
 * menu control was dropped to the page body.
 */
function MenuInfoHelp({ text, label, theme: makeTheme }: { text: string; label: string; theme: MakeTheme }) {
  const [open, setOpen] = React.useState(false);
  const [pinned, setPinned] = React.useState(false);
  const [anchor, setAnchor] = React.useState<{ right: number; bottom: number } | null>(null);
  const iconRef = React.useRef<View | null>(null);
  const tipRef = React.useRef<View | null>(null);
  // The menu drawer animates with a transform, which makes it a containing block
  // for `position: fixed` children — so the viewport coordinates below are applied
  // to the drawer's origin and the tooltip lands elsewhere (measured: 238px off).
  // Correct by measuring where it actually rendered rather than guessing which
  // ancestor captured it.
  const [correction, setCorrection] = React.useState(NO_CORRECTION);
  const { width: windowWidth } = useWindowDimensions();

  const isShown = (open || pinned) && anchor != null;
  // The tooltip used to be anchored inside the row, which the settings card clips
  // (MakeCard sets overflow: hidden), cutting off the start of every sentence. Position it
  // against the viewport from the icon's measured position instead, clamped to stay on screen.
  const tooltipWidth = Math.max(160, Math.min(240, windowWidth - 32));
  const tooltipLeft = anchor
    ? Math.max(16, Math.min(anchor.right - tooltipWidth, Math.max(16, windowWidth - tooltipWidth - 16)))
    : 0;

  // Hooks must run unconditionally, so this lives above the platform branch and
  // no-ops off web (where nothing sets a tooltip ref).
  React.useLayoutEffect(() => {
    if (!isShown || !anchor) return;
    const node = tipRef.current as unknown as { getBoundingClientRect?: () => { top: number; left: number } } | null;
    if (!node?.getBoundingClientRect) return;
    const rect = node.getBoundingClientRect();
    const next = nextCorrection(
      correction,
      { x: tooltipLeft, y: anchor.bottom + 6 },
      { x: rect.left, y: rect.top },
    );
    if (next) setCorrection(next);
  }, [isShown, anchor, tooltipLeft, correction]);

  if (Platform.OS === 'web') {
    const showTooltip = () => {
      iconRef.current?.measureInWindow?.((x, y, w, h) => {
        setAnchor({ right: x + w, bottom: y + h });
        setCorrection(NO_CORRECTION);
      });
      setOpen(true);
    };

    return (
      <View style={{ position: 'relative' }}>
        <Pressable
          ref={iconRef}
          accessibilityRole="button"
          accessibilityLabel={label}
          // The icon glyph is 14px and sits inside a row whose whole surface toggles the setting;
          // without a hit slop most taps aimed at "help" flipped the setting instead.
          hitSlop={12}
          onHoverIn={showTooltip}
          onHoverOut={() => {
            if (!pinned) setOpen(false);
          }}
          onFocus={showTooltip}
          onBlur={() => {
            if (!pinned) setOpen(false);
          }}
          onPress={() => {
            showTooltip();
            setPinned((v) => !v);
          }}
          style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
        >
          <Info aria-hidden width={14} height={14} color={makeTheme.text.muted} />
        </Pressable>

        {isShown && anchor ? (
          <View
            ref={tipRef}
            // hover tooltips should not steal pointer events; keeps hover stable and matches Make's lightweight feel
            pointerEvents="none"
            style={{
              width: tooltipWidth,
              maxWidth: tooltipWidth,
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: makeTheme.card.border,
              backgroundColor: makeTheme.card.background,
              ...({
                position: 'fixed',
                top: anchor.bottom + 6 + correction.y,
                left: tooltipLeft + correction.x,
                zIndex: 100,
                backdropFilter: 'blur(14px)',
                boxShadow: '0 10px 28px rgba(0,0,0,0.25)',
                transition: 'opacity 120ms ease',
              } as unknown as object),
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
        hitSlop={12}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
      >
        <Info aria-hidden width={14} height={14} color={makeTheme.text.muted} />
      </Pressable>

      {open ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close help"
          onPress={() => setOpen(false)}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.55)',
            zIndex: 80,
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <Pressable accessibilityRole="none" onPress={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 420, alignSelf: 'center' }}>
            <MakeCard style={{ borderRadius: 16 }}>
              <View style={{ padding: 16, gap: 10 }}>
                <MakeText weight="bold" style={{ fontSize: 16 }}>
                  Help
                </MakeText>
                <MakeText tone="secondary" style={{ fontSize: 13, lineHeight: 18 }}>
                  {text}
                </MakeText>
                <MakeButton title="Got it" accessibilityLabel="Got it" onPress={() => setOpen(false)} elevation="flat" contentStyle={{ height: 40 }} />
              </View>
            </MakeCard>
          </Pressable>
        </Pressable>
      ) : null}
    </>
  );
}

/** Settings row with a switch. Module scope for the same reason as MenuInfoHelp (see above). */
function SwitchRow({
  label,
  labelRight,
  icon,
  value,
  onToggle,
  disabled,
  right,
  theme: makeTheme,
  hoverBg,
  hoverBgSoft,
}: {
  label: string;
  labelRight?: React.ReactNode;
  icon?: React.ComponentType<{ width?: number; height?: number; color?: string }>;
  value: boolean;
  onToggle: () => void;
  disabled?: boolean;
  right?: React.ReactNode;
  theme: MakeTheme;
  hoverBg: string;
  hoverBgSoft: string;
}) {
  const Icon = icon;
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      {...(Platform.OS === 'web' ? {
        'aria-checked': value,
        onKeyDown: (event: React.KeyboardEvent) => {
          if (disabled || event.key !== ' ' || event.target !== event.currentTarget) return;
          event.preventDefault();
          if (!event.repeat) onToggle();
        },
      } : null)}
      onPress={onToggle}
      disabled={disabled}
      style={(state) => {
        const hovered =
          Platform.OS === 'web' && 'hovered' in state ? Boolean((state as unknown as { hovered?: boolean }).hovered) : false;
        return {
          paddingVertical: 10,
          paddingHorizontal: 6,
          marginHorizontal: -6,
          borderRadius: 10,
          backgroundColor: state.pressed ? hoverBg : Platform.OS === 'web' && hovered ? hoverBgSoft : 'transparent',
          ...(Platform.OS === 'web' ? ({ transition: 'background-color 150ms ease, opacity 150ms ease' } as unknown as object) : null),
          opacity: disabled ? 0.55 : state.pressed ? 0.92 : 1,
        };
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {Icon ? <Icon aria-hidden width={14} height={14} color={value ? makeTheme.accent : makeTheme.text.muted} /> : null}
          <MakeText weight="semibold" tone="secondary">
            {label}
          </MakeText>
          {labelRight}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {right}
          <View
            style={{
              width: 40,
              height: 22,
              borderRadius: 999,
              backgroundColor: value ? makeTheme.accent : makeTheme.card.border,
              justifyContent: 'center',
              paddingHorizontal: 2,
            }}
          >
            <View
              style={{
                width: 18,
                height: 18,
                borderRadius: 9,
                backgroundColor: '#ffffff',
                alignSelf: value ? 'flex-end' : 'flex-start',
              }}
            />
          </View>
        </View>
      </View>
    </Pressable>
  );
}

export function UltimateGameScreen({
  gameType,
  blocked,
  onExitToMenu,
  onStartFreePlay,
  onNewGame,
  onPractice,
  onViewRankings,
}: {
  /** Kept for API compatibility; the redesigned header no longer shows the player name. */
  username: string;
  gameType: 'classic' | 'daily';
  blocked: boolean;
  onExitToMenu: () => void;
  onPractice: () => void;
  onViewRankings: (dateKey: string) => void;
  /** Checks for a saved Classic game before starting Free Play from a Daily. */
  onStartFreePlay: () => void;
  onNewGame?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const isMd = width >= 768;
  const settings = useSettingsStore((s) => s.settings);
  const toggles = settings ? getSettingsToggles(settings) : null;
  const sizing = settings ? getUiSizingSettings(settings) : null;
  const pendingRecords = useUnsavedRecords();
  const layout = playLayout(width, height - (pendingRecords ? 62 : 0), sizing?.gridSizePct, toggles?.compactKeypad);
  const headerHeight = layout.header;
  // Make-like centering: tablet feels like max-w-xl; desktop feels like max-w-2xl.
  const difficulty = usePlayerStore((s) => s.difficulty);
  const variant = usePlayerStore((s) => normalizePlayVariant(s.variantId));
  const puzzle = usePlayerStore((s) => s.puzzle);
  const solution = usePlayerStore((s) => s.solution);
  const givensMask = usePlayerStore((s) => s.givensMask);
  const notes = usePlayerStore((s) => s.notes);
  const notesMode = usePlayerStore((s) => s.notesMode);
  const selectedIndex = usePlayerStore((s) => s.selectedIndex);
  const mistakes = usePlayerStore((s) => s.mistakes);
  const hintsUsedCount = usePlayerStore((s) => s.hintsUsedCount);
  const hintBreakdown = usePlayerStore((s) => s.hintBreakdown);
  const runTimer = usePlayerStore((s) => s.runTimer);
  const runStatus = usePlayerStore((s) => s.runStatus);
  const completedAtMs = usePlayerStore((s) => s.completedAtMs);
  const completionClientSubmissionId = usePlayerStore((s) => s.completionClientSubmissionId);
  const dailyDateKey = usePlayerStore((s) => s.dailyDateKey);
  const canUndo = usePlayerStore((s) => s.undoStack.length > 0);
  const canRedo = usePlayerStore((s) => s.redoStack.length > 0);
  const zenModeAtStart = usePlayerStore((s) => s.zenModeAtStart);
  const zenModeEnabled = zenActiveFor(gameType === 'daily' ? 'daily' : 'free', zenModeAtStart ?? !!toggles?.zenMode);

  const selectCell = usePlayerStore((s) => s.selectCell);
  const inputDigit = usePlayerStore((s) => s.inputDigit);
  // Sound/haptics for digit entry. Deliberately driven by diffing the store around
  // the call rather than by an effect on `mistakes`/`runStatus`: restoring a saved
  // game sets both from the save file, which would fire a mistake sound on load.
  const [hintLogic, setHintLogic] = React.useState<(PlayMessage & { target?: number | null }) | null>(null);
  const [milestone, setMilestone] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!milestone) return;
    const timer = setTimeout(() => setMilestone(null), 1350);
    return () => clearTimeout(timer);
  }, [milestone]);
  const inputDigitWithFeedback = React.useCallback(
    (d: Digit, meta?: Parameters<typeof inputDigit>[1]) => {
      const before = usePlayerStore.getState();
      inputDigit(d, meta);
      const after = usePlayerStore.getState();
      if (after.mistakes > before.mistakes) feedbackMistake();
      else if (after.runStatus === 'completed' && before.runStatus !== 'completed') feedbackWin();
      else if (after.puzzle !== before.puzzle) feedbackDigitPlaced();
      const coached = hintLogic?.target != null && hintLogic.target === before.selectedIndex &&
        before.puzzle !== after.puzzle && after.puzzle[hintLogic.target] === d;
      setMilestone(after.runStatus === 'running' && after.mistakes === before.mistakes
        ? (coached ? `Nice work · ${hintLogic.title}` : completedGroup(before.puzzle, after.puzzle, before.selectedIndex))
        : null);
    },
    [inputDigit, hintLogic],
  );
  const clearCell = usePlayerStore((s) => s.clearCell);
  const toggleNotesMode = usePlayerStore((s) => s.toggleNotesMode);
  const undo = usePlayerStore((s) => s.undo);
  const redo = usePlayerStore((s) => s.redo);
  const hintRevealCellValue = usePlayerStore((s) => s.hintRevealCellValue);
  const hintShowCandidates = usePlayerStore((s) => s.hintShowCandidates);
  const hintExplainTechnique = usePlayerStore((s) => s.hintExplainTechnique);
  const hintCheckSelectedCell = usePlayerStore((s) => s.hintCheckSelectedCell);
  const hintCheckWholeBoard = usePlayerStore((s) => s.hintCheckWholeBoard);
  const hintHighlightNextMove = usePlayerStore((s) => s.hintHighlightNextMove);
  const wrongEntryFlash = usePlayerStore((s) => s.wrongEntryFlash);
  const clearWrongEntryFlash = usePlayerStore((s) => s.clearWrongEntryFlash);
  const isReplay = usePlayerStore((s) => s.isReplay);
  const newPuzzle = usePlayerStore((s) => s.newPuzzle);
  const pauseRun = usePlayerStore((s) => s.pauseRun);
  const resumeRun = usePlayerStore((s) => s.resumeRun);
  const devForceComplete = usePlayerStore((s) => s.devForceComplete);
  const devForceFail = usePlayerStore((s) => s.devForceFail);

  const [menuOpen, setMenuOpen] = React.useState(false);
  const [gridCustomizerOpen, setGridCustomizerOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [confirmRestart, setConfirmRestart] = React.useState(false);
  const modalOpen = blocked || gridCustomizerOpen || settingsOpen;
  const playArea = React.useRef<View | null>(null);
  // Mirror latest Make: when the app auto-pauses due to background/visibility change,
  // show a dedicated "Welcome Back" overlay that hides the puzzle until the user explicitly resumes.
  const [autoResumeNeeded, setAutoResumeNeeded] = React.useState(false);
  const { theme: makeTheme, reducedMotion, resolvedThemeType } = useMakeTheme();
  const isComplete = runStatus === 'completed';
  const isFailed = runStatus === 'failed';
  const [lockMode, setLockMode] = React.useState(false);
  const [lockedDigit, setLockedDigit] = React.useState<Digit | null>(null);

  // Only persist explicit changes. Mounting a game must not overwrite a saved preference
  // before the asynchronous read finishes.
  const lockChanged = React.useRef(false);
  React.useEffect(() => {
    if ((globalThis as { __VISUAL_TEST__?: boolean }).__VISUAL_TEST__) return;
    void readLockModePreference().then((value) => {
      if (!lockChanged.current && typeof value === 'boolean') setLockMode(value);
    }).catch(() => {});
  }, []);

  function toggleLock() {
    lockChanged.current = true;
    setLockedDigit(null);
    setLockMode(!lockMode);
    void writeLockModePreference(!lockMode).catch(() => {});
  }

  // Track latest runStatus to avoid stale closures in background listeners.
  const runStatusRef = React.useRef(runStatus);
  React.useEffect(() => {
    runStatusRef.current = runStatus;
  }, [runStatus]);

  // Defense in depth: leaving the game screen must never leave the run timer running
  // (time spent on the menu or away would otherwise count as play time).
  React.useEffect(() => {
    return () => {
      if (runStatusRef.current === 'running') pauseRun();
    };
  }, [pauseRun]);

  const [nowMs, setNowMs] = React.useState(() => Date.now());
  React.useLayoutEffect(() => {
    // Freeze at the actual pause time. A late tick can change the summary while TalkBack reads it.
    if (runStatus === 'paused') return;
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [runStatus]);

  // Auto-pause on background / tab hidden (parity with legacy screen).
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') return;
      const status = runStatusRef.current;
      // Only a running run can be auto-paused. A finished or failed run has nothing to pause, and
      // arming the "Welcome Back" overlay for it would cover the fresh run started from Try Again.
      if (status !== 'running') return;
      // Auto-pause: do not show in-game menu; show dedicated overlay instead.
      setMenuOpen(false);
      setAutoResumeNeeded(true);
      pauseRun();
    });
    return () => sub.remove();
  }, [pauseRun]);

  // Make parity: Developer Menu can trigger pause/win/lose via a `devTrigger` CustomEvent on web.
  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!isDevToolsAllowed()) return;
    if (typeof window === 'undefined') return;
    if (typeof sessionStorage === 'undefined') return;

    const handler = (e: Event) => {
      const ce = e as CustomEvent;
      const detail = (typeof ce.detail === 'string' ? ce.detail : null) as 'pause' | 'win' | 'lose' | null;
      const fallback = sessionStorage.getItem('devTrigger');
      const trigger = (detail ?? fallback) as 'pause' | 'win' | 'lose' | null;
      if (trigger === 'pause') pauseRun();
      if (trigger === 'win') devForceComplete();
      if (trigger === 'lose') devForceFail();
      sessionStorage.removeItem('devTrigger');
    };

    window.addEventListener('devTrigger' as never, handler as never);
    return () => window.removeEventListener('devTrigger' as never, handler as never);
  }, [pauseRun, devForceComplete, devForceFail]);

  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (typeof document === 'undefined') return;
    const handler = () => {
      if (!document.hidden) return;
      const status = runStatusRef.current;
      // See the AppState listener above: paused/completed/failed runs must not arm the overlay.
      if (status !== 'running') return;
      setMenuOpen(false);
      setAutoResumeNeeded(true);
      pauseRun();
    };
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }, [pauseRun]);

  // Visual tests: allow deterministic snapshots of the auto-resume overlay without relying on
  // browser visibility APIs (which are not controllable in Playwright reliably).
  React.useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (!g || g.__VISUAL_TEST__ !== true) return;
    if (g.__VISUAL_GAME_AUTO_RESUME_OVERLAY__ !== true) return;
    setMenuOpen(false);
    setAutoResumeNeeded(true);
    pauseRun();
  }, [pauseRun]);

  const rawTimeMs = getRunTimerElapsedMs(runTimer, completedAtMs ?? runTimer.pausedAtMs ?? nowMs);
  const elapsedSeconds = Math.floor(rawTimeMs / 1000);
  const timeLabel = formatElapsedSecondsMMSS(elapsedSeconds);
  const difficultyLabel = capitalizeDifficulty(difficulty);

  // Daily streak shown on the win card. Null until it has actually been read back from the stored
  // completion index — the card shows nothing rather than a number we have not verified. The date it
  // was computed for travels with it, so it can never be shown against a different run.
  const [dailyStreak, setDailyStreak] = React.useState<{ dateKey: string; value: number } | null>(null);

  // Achievements earned by THIS run, shown on the win card. Evaluated once per
  // completion via refreshAchievements (persisted + de-duplicated inside the
  // service, so a badge can only ever be "new" once). Fail-soft: an evaluation
  // failure just means no unlock line — the win card never depends on it.
  const [unlockedNow, setUnlockedNow] = React.useState<readonly UnlockedAchievement[]>([]);
  const [rewardSummary, setRewardSummary] = React.useState<string | null>(null);
  const achievementsEvaluatedRef = React.useRef(false);
  React.useEffect(() => {
    if (!isComplete) {
      achievementsEvaluatedRef.current = false;
      setUnlockedNow([]);
      setRewardSummary(null);
      return;
    }
    if (achievementsEvaluatedRef.current) return;
    achievementsEvaluatedRef.current = true;
    const completed = usePlayerStore.getState();
    const facts = {
      mode: gameType === 'daily' ? ('daily' as const) : ('free' as const),
      variantId: variant,
      difficulty,
      mistakesCount: mistakes,
      hintsUsedCount,
      completedAtMs: completedAtMs ?? nowMs,
      dailyDateKey: gameType === 'daily' ? dailyDateKey : null,
      puzzleKey: puzzleFingerprint({
        variantId: variant, puzzle: completed.puzzle, givensMask: completed.givensMask, killerCages: completed.killerCages,
      }),
      isReplay,
      zen: zenModeEnabled,
      rawTimeMs,
    };
    void refreshAchievements({ runFacts: facts })
      .then((r) => {
        // A quick New Puzzle can finish before storage returns the previous game's awards.
        const current = usePlayerStore.getState();
        if (current.runStatus !== 'completed' || current.runId !== completed.runId ||
            current.completedAtMs !== completedAtMs || current.profile !== completed.profile) return;
        setRewardSummary(r.rewardSummary);
        if (r.newlyUnlocked.length === 0) return;
        const names = r.newlyUnlocked.map((u) => {
          const def = ALL_AWARDS.find((d) => d.id === u.id);
          return { id: u.id, name: def?.name ?? u.id, earnedText: def?.earnedText ?? '' };
        });
        setUnlockedNow(names);
        announceForScreenReaders(
          names.length === 1
            ? `Achievement unlocked: ${names[0]!.name}`
            : `${names.length} achievements unlocked: ${names.map((n) => n.name).join(', ')}`,
        );
      })
      .catch(() => {});
  }, [isComplete, gameType, variant, difficulty, mistakes, hintsUsedCount, completedAtMs, nowMs, dailyDateKey,
    isReplay, rawTimeMs, zenModeEnabled]);
  const [shareCopyState, setShareCopyState] = React.useState<'idle' | 'copied' | 'failed'>('idle');
  const winTimings = celebrationTimings({ reducedMotion });

  const player = usePlayerStore((s) => s.profile);
  const userId = player?.mode === 'supabase' ? player.userId : undefined;
  const owner = userId ? 'account:' + userId : 'guest:' + (player?.mode === 'guest' ? player.guestId : '');
  const [publicName, setPublicName] = React.useState<{ userId: string; day: string; label: string } | null>(null);
  const firstMoves = usePlayerStore((s) => s.undoStack.length < 4);
  React.useEffect(() => {
    if (!userId || gameType !== 'daily' || !dailyDateKey || isComplete || !firstMoves || !isRankableUtcDate(dailyDateKey)) return;
    let active = true;
    void (async () => {
      const index = await readDailyCompletionIndex();
      if (!active || index.byDateKey[dailyDateKey]) return;
      const label = await previewLeaderboardName(userId);
      if (label && active) setPublicName({ userId, day: dailyDateKey, label });
    })().catch(() => undefined);
    return () => { active = false; };
  }, [userId, dailyDateKey, gameType, isComplete, firstMoves]);
  const preview = gameType === 'daily' && firstMoves && publicName && publicName.userId === userId && publicName.day === dailyDateKey
    ? publicName.label : null;
  const [best, setBest] = React.useState<PersonalBestUpdate | null>(null);
  const [dailySubmitOutcome, setDailySubmitOutcome] = React.useState<DailyCompletionOutcome['status'] | null>(null);
  const [rank, setRank] = React.useState<number | null>(null);
  const scoreMs = computeScoreMs({ raw_time_ms: rawTimeMs, mistakes_count: mistakes, hint_breakdown: hintBreakdown });
  const completion = React.useRef<{ id: string; owner: string; attempts: number; pending: boolean } | null>(null);

  React.useEffect(() => {
    if (!isComplete) {
      completion.current = null;
      setBest(null);
      setDailySubmitOutcome(null);
      setDailyStreak(null);
      setRank(null);
      return;
    }
    if ((globalThis as { __VISUAL_TEST__?: boolean }).__VISUAL_TEST__) return;
    if (gameType === 'daily' && (variant !== 'classic' || !dailyDateKey)) return;
    // Store completions have a stable id. Keep the same fallback across storage retries too.
    const id = completionClientSubmissionId ?? completion.current?.id ?? createClientSubmissionId();
    if (completion.current?.id !== id) completion.current = { id, owner, attempts: 0, pending: false };
    const entry = completion.current;
    if (entry.owner !== owner) {
      setRank(null);
      setBest(null);
      setDailyStreak(null);
      setDailySubmitOutcome('unconfirmed');
      return;
    }
    if (entry.pending || entry.attempts >= 3) return;
    entry.pending = true;
    entry.attempts += 1;

    const { profile } = usePlayerStore.getState();
    const samePlayer = () => {
      const active = usePlayerStore.getState().profile;
      return active?.mode === 'supabase' ? 'account:' + active.userId === owner
        : 'guest:' + (active?.mode === 'guest' ? active.guestId : '') === owner;
    };
    const current = () => {
      const state = usePlayerStore.getState();
      return samePlayer() && completion.current === entry && state.runStatus === 'completed' && state.completionClientSubmissionId === completionClientSubmissionId;
    };
    const recordTime = (mode: 'free' | 'daily') => {
      void recordPersonalBest({
        profile, mode, variantId: variant, difficulty, rawTimeMs, completedAtMs,
        clientSubmissionId: completionClientSubmissionId, isReplay,
        zen: mode === 'free' && zenModeEnabled,
      }, (update) => { if (current()) setBest(update); });
    };
    if (gameType === 'classic') {
      recordTime('free');
      return;
    }
    if (!dailyDateKey) return;

    void (async () => {
      const outcome = await runDailyCompletion(
        {
          readDailyCompletionIndex: () => readDailyCompletionIndex(userId ?? null),
          markDailyCompleted: (args) => markDailyCompleted(args, userId ?? null),
          flushPendingDailySubmissions,
          enqueuePendingDailySubmission: (score) => enqueuePendingDailySubmission(score, userId),
          canSubmitNow: () => isSupabaseConfigured() && !!userId && samePlayer(),
        },
        {
          dateKey: dailyDateKey, completedAtMs: completedAtMs ?? nowMs, rawTimeMs, scoreMs,
          mistakesCount: mistakes, hintsUsedCount, clientSubmissionId: id, hintBreakdown,
        },
      );
      if (current()) setDailySubmitOutcome(outcome.status);
      if (outcome.status === 'error') {
        // Storage can be temporarily unavailable. The clock tick retries this id at most twice.
        entry.pending = false;
        return;
      }
      if (outcome.status === 'queued' || outcome.status === 'submitted') recordTime('daily');
      if (outcome.status === 'submitted' && userId && samePlayer()) {
        void ensureDefaultLeaderboardName(userId);
        void resolveDailyRankAfterCompletion(
          {
            fetchOwnRow: () => getDailyAroundYou({ utcDate: dailyDateKey, tab: 'score', window: 0, expectedUserId: userId }),
            track: (event) => samePlayer() ? trackEvent(event) : undefined,
          },
          { status: outcome.status, dateKey: dailyDateKey, clientSubmissionId: id },
        ).then((result) => { if (current()) setRank(result.rank); });
      }

      const todayKey = nowUtcDateKey(Date.now());
      if (dailyDateKey !== todayKey || outcome.status === 'replay') return;
      try {
        const index = await readDailyCompletionIndex(userId ?? null);
        if (current()) setDailyStreak({ dateKey: todayKey, value: computeDailyStreak({ todayKey, byDateKey: index.byDateKey }) });
      } catch {
        // No verified streak is available.
      }
    })();
  }, [completedAtMs, completionClientSubmissionId, dailyDateKey, difficulty, gameType, hintBreakdown,
    hintsUsedCount, isComplete, isReplay, mistakes, nowMs, rawTimeMs, scoreMs, variant, zenModeEnabled, userId, owner]);

  // Shareable daily result. Built from the givens mask only — see dailyShareText.ts: the solution is
  // not an input, so the block cannot leak an answer. Free Play has no shared date to compare, so
  // there is nothing honest to post about it.
  const shareText = React.useMemo(() => {
    if (gameType !== 'daily') return null;
    if (!isComplete) return null;
    if (!dailyDateKey) return null;
    return buildDailyShareText({
      dateKey: dailyDateKey,
      difficultyLabel,
      elapsedMs: rawTimeMs,
      scoreMs,
      replay: isReplay || dailySubmitOutcome === 'replay',
      mistakes,
      hintsUsed: hintsUsedCount,
      givensMask,
    });
  }, [dailyDateKey, dailySubmitOutcome, difficultyLabel, gameType, givensMask, hintsUsedCount,
    isComplete, isReplay, mistakes, rawTimeMs, scoreMs]);

  const onSharePress = React.useCallback(() => {
    if (!shareText) return;
    // Native has no clipboard here (no dependency for it): the button is web-only and the block is
    // rendered for manual selection instead.
    if (Platform.OS !== 'web') return;
    void (async () => {
      const ok = await copyTextToClipboard(shareText, browserClipboardEnv());
      setShareCopyState(ok ? 'copied' : 'failed');
      announceForScreenReaders(ok ? 'Result copied to the clipboard.' : 'Copy was blocked. The result text is shown so it can be selected.');
    })();
  }, [shareText]);

  React.useEffect(() => {
    // A blocked clipboard leaves selectable text. Give the player time to select and copy it.
    if (!isComplete) {
      setShareCopyState('idle');
      return;
    }
    if (shareCopyState !== 'copied') return;
    const t = setTimeout(() => setShareCopyState('idle'), 2500);
    return () => clearTimeout(t);
  }, [isComplete, shareCopyState]);

  const openMenu = React.useCallback(() => {
    setMenuOpen(true);
    setConfirmRestart(false);
    setAutoResumeNeeded(false);
    pauseRun();
  }, [pauseRun]);

  const closeMenu = React.useCallback(() => {
    setMenuOpen(false);
    setConfirmRestart(false);
    setAutoResumeNeeded(false);
    resumeRun();
  }, [resumeRun]);

  const [hintCandidates, setHintCandidates] = React.useState<{ cell: number; candidates: ReadonlySet<number>; untilMs: number } | null>(null);
  const [escalateStep, setEscalateStep] = React.useState<0 | 1 | 2>(0);

  // Wrong-entry flash retirement. The store stamps the flash when a mistake is counted; this
  // effect only retires it when its time is up, passing the flash's own expiry as "now" so a stale
  // timer can never clear a newer flash (see clearWrongEntryFlash). Identical under reduced motion
  // on purpose: the treatment is a steady timed highlight — nothing animates, so there is nothing
  // to reduce.
  React.useEffect(() => {
    if (!wrongEntryFlash) return;
    const delayMs = Math.max(0, wrongEntryFlash.untilMs - Date.now());
    const t = setTimeout(() => clearWrongEntryFlash(wrongEntryFlash.untilMs), delayMs);
    return () => clearTimeout(t);
  }, [clearWrongEntryFlash, wrongEntryFlash]);

  // Escape dismisses restart confirmation first. Auto-pause requires explicit resume.
  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (typeof window === 'undefined') return;
    if (!menuOpen || modalOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (confirmRestart) setConfirmRestart(false);
      else closeMenu();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeMenu, menuOpen, modalOpen, confirmRestart]);

  const [rulesExpanded, setRulesExpanded] = React.useState(false);
  const [gameplayExpanded, setGameplayExpanded] = React.useState(false);

  // Focus handling for the blocking overlays. They are plain absolutely-positioned views rather
  // than modals, so nothing moved keyboard focus into them and Tab kept walking the board behind
  // the scrim. trapFocusWithin moves focus in, keeps Tab inside, and restores it on close (web only).
  const terminalOverlayRef = React.useRef<View | null>(null);
  const menuPanelRef = React.useRef<View | null>(null);

  React.useEffect(() => {
    if (Platform.OS !== 'web' || modalOpen) return;
    if (isComplete || isFailed) return trapFocusWithin(terminalOverlayRef.current);
    if (autoResumeNeeded || menuOpen) {
      clearBoardAnnouncement();
      return trapFocusWithin(menuPanelRef.current, confirmRestart ? undefined : 'pause-resume');
    }
    return undefined;
  }, [isComplete, isFailed, menuOpen, autoResumeNeeded, modalOpen, confirmRestart]);

  // The end of a run is silent for screen readers otherwise: the overlay just appears and further
  // digit input is ignored by the store with no explanation.
  React.useEffect(() => {
    if (isComplete) announceForScreenReaders('Puzzle complete.');
    else if (isFailed) announceForScreenReaders('Game over. You ran out of lives.');
  }, [isComplete, isFailed]);

  const deviceId = usePlayerStore((s) => s.deviceId) ?? 'unknown';
  const gameplay = settings ? getGameplaySettings(settings) : null;
  // Header lives model (mirrors usePlayerStore's getLivesLimit): Zen implies Unlimited; 11 = Unlimited.
  const livesLimit = zenModeEnabled ? 11 : gameplay?.livesLimit ?? 11;
  const livesInfinite = livesLimit === 11;
  const livesRemaining = Math.max(0, livesLimit - mistakes);
  // Name the variant in the header: two boards that look alike are played under different rules,
  // so "Free Play" alone would leave the player guessing which one they are on.
  const variantLabel =
    variant === 'sudoku-x'
      ? 'Sudoku X'
      : variant === 'windoku'
        ? 'Windoku'
        : variant === 'even-odd'
          ? 'Even/Odd'
          : variant === 'killer'
            ? 'Killer'
            : 'Classic';
  const variantExtraRule = extraRuleLine(variant);
  // Derived from the solution, never stored — see parityMarksFor. Null off Even/Odd.
  const killerCages = usePlayerStore((s) => s.killerCages);
  const killerCageOf = usePlayerStore((s) => s.killerCageOf);
  const parityMarks = React.useMemo(
    () => parityMarksFor(variant, solution as unknown as number[]),
    [variant, solution],
  );
  const headerTitle = gameType === 'daily' ? 'Daily Challenge' : variantLabel;
  const headerDate = gameType === 'daily' ? formatDailyHeaderDate(dailyDateKey) : null;
  const headerSubtitle = headerDate ? `${difficultyLabel} · ${headerDate}` : isReplay ? `${difficultyLabel} · Replay` : difficultyLabel;
  // Clear ephemeral hint affordances when selection changes or after a short timeout.
  React.useEffect(() => {
    if (!hintCandidates) return;
    if (selectedIndex == null || hintCandidates.cell !== selectedIndex) {
      setHintCandidates(null);
      return;
    }
    const t = setInterval(() => {
      if (Date.now() >= hintCandidates.untilMs) setHintCandidates(null);
    }, 250);
    return () => clearInterval(t);
  }, [hintCandidates, selectedIndex]);

  // Hints and accumulated steps belong to one position, including its notes.
  React.useEffect(() => {
    setEscalateStep(0);
    setHintLogic(null);
    setHintCandidates(null);
  }, [gameplay?.hintMode, puzzle, notes]);

  const onHintPress = React.useCallback(() => {
    const mode = gameplay?.hintMode ?? 'logic';

    function doDirect() {
      hintRevealCellValue();
      setHintCandidates(null);
      setHintLogic(null);
      setEscalateStep(0);
    }

    /** True when a technique was actually taught (and therefore charged). */
    function doLogic(): boolean {
      const res = hintExplainTechnique();
      if (!res) return false;
      // Logic step doesn't show candidates by default; keep assist cleared.
      setHintCandidates(null);
      if (res.kind === 'unavailable') {
        // No step exists on this board. Say so — nothing was charged for it.
        setHintLogic({ title: res.title, body: res.body });
        return false;
      }
      setHintLogic({
        title: res.title,
        body: res.body,
        prompt: res.prompt,
        step: res,
        target: res.placesDigit ? res.focusCell : null,
      });
      return true;
    }

    function doAssist(): boolean {
      const c = hintShowCandidates();
      if (!c || selectedIndex == null) return false;
      setHintCandidates({ cell: selectedIndex, candidates: c, untilMs: Date.now() + 6000 });
      setHintLogic(null);
      return true;
    }

    if (mode === 'direct') {
      doDirect();
      return;
    }
    if (mode === 'logic') {
      // Logic teaches or explains why it can't. It no longer silently spends an Assist hint on the
      // player's behalf when there is nothing to teach.
      doLogic();
      return;
    }
    if (mode === 'assist') {
      doAssist();
      return;
    }

    // Escalate: logic → candidates → reveal
    if (escalateStep === 0) {
      // An unavailable explanation is free. The next tap explicitly requests Assist.
      doLogic();
      setEscalateStep(1);
      return;
    }
    if (escalateStep === 1) {
      if (doAssist()) setEscalateStep(2);
      return;
    }
    doDirect();
  }, [escalateStep, gameplay, hintExplainTechnique, hintRevealCellValue, hintShowCandidates, selectedIndex]);

  /**
   * One-time helpers from the drawer (owner ruling 2026-08-05: check_selected_cell,
   * check_whole_board, highlight_next_move). Unlike the Hint mode chips above them, these are not
   * modes for the Hint button — pressing one performs the hint once, right now.
   *
   * They act on the live run, and the drawer pauses it, so the drawer is closed (resuming the run)
   * first — the store rightly refuses hint actions while the timer is frozen. Escalate's chain is
   * untouched: these never advance or reset it.
   */
  const runOneShotHint = React.useCallback(
    (kind: 'check_selected_cell' | 'check_whole_board' | 'highlight_next_move') => {
      if (menuOpen || autoResumeNeeded) closeMenu();

      if (kind === 'check_selected_cell') {
        const res = hintCheckSelectedCell();
        if (!res) return;
        setHintCandidates(null);
        setHintLogic({ title: res.title, body: res.body });
        return;
      }

      if (kind === 'check_whole_board') {
        const res = hintCheckWholeBoard();
        if (!res) return;
        setHintCandidates(null);
        setHintLogic({ title: res.title, body: res.body });
        return;
      }

      const res = hintHighlightNextMove();
      if (!res) return;
      if (res.kind === 'highlighted') {
        // The whole difference from the Logic hint: the square is selected, nothing is explained.
        // No overlay — but a screen-reader player must still learn that the selection moved.
        setHintCandidates(null);
        setHintLogic(null);
        if (res.cell !== selectedIndex) setEscalateStep(0);
        announceForScreenReaders('Selected the square where the next move is.');
        return;
      }
      // Honest degradation (nothing was charged): say why there is nothing to point at.
      setHintLogic({ title: res.title, body: res.body });
    },
    [autoResumeNeeded, closeMenu, hintCheckSelectedCell, hintCheckWholeBoard, hintHighlightNextMove, menuOpen, selectedIndex],
  );

  // The per-square check needs one of the player's own entries selected; the drawer row is
  // disabled (not hidden) otherwise, so the requirement is discoverable.
  const checkCellAvailable = canCheckSelectedCell({
    selectedIndex,
    puzzle: puzzle as unknown as number[],
    givensMask,
  });

  // Direct and Assist act on the selected square, so they need one. Logic reads the whole board and
  // selects the square it is talking about itself — requiring a selection first would make the
  // teaching hint the only one you have to set up before you can ask for it.
  const hint = toolbarHint(gameplay?.hintMode ?? 'logic', escalateStep, !!toggles?.autoCandidates);
  const hintDisabled = hint.action !== 'logic' &&
    (selectedIndex == null || givensMask[selectedIndex] || (hint.action === 'assist' && !!puzzle[selectedIndex]));
  const paid = usePlayerStore(hasReadLogicHint);
  const hintLabel = gameType === 'daily' && !(paid && hint.action === 'logic') ? hint.label + ' ' + hint.cost : hint.label;
  const gridHighlights = settings ? getGridHighlightSettings(settings) : null;

  // Mistake display (Settings-screen choice; deliberately NOT a drawer control — checking
  // behaviour is a settings-level decision). Display-only: counting, lives, scoring and telemetry
  // are identical in every mode. Read live from settings so a mid-run change applies immediately.
  // Unloaded settings read as the default, which is today's shipped behaviour ('collision').
  const mistakeDisplay = settings ? getMistakeDisplay(settings) : MISTAKE_DISPLAY_DEFAULT;
  const displayGating = React.useMemo(() => mistakeDisplayGating(mistakeDisplay), [mistakeDisplay]);
  // 'full' mode's persistent wrong set: one pass per board change, then Set lookups per cell —
  // never a per-cell solution comparison on every render. Null in the other two modes.
  const solutionWrong = React.useMemo(
    () =>
      solutionWrongCells({
        gating: displayGating,
        puzzle: puzzle as unknown as number[],
        solution: solution as unknown as number[],
        givensMask,
      }),
    [displayGating, puzzle, solution, givensMask],
  );

  const counts = React.useMemo(() => {
    const values = Array.from({ length: 10 }, () => 0);
    for (const d of puzzle) if (d >= 1 && d <= 9) values[d] = (values[d] ?? 0) + 1;
    return values;
  }, [puzzle]);
  const canErase = selectedIndex != null && !givensMask[selectedIndex] &&
    (!!puzzle[selectedIndex] || !!notes[selectedIndex]?.size);
  const showingHint = hint.action === 'logic' && !!hintLogic?.prompt;
  // Reclaim padding inside the fixed guidance slot, without shifting the board or keys.
  const tightHint = !!hintLogic?.step && layout.prompt < 82;
  const keypadRows = Math.ceil(9 / layout.columns);
  const controlsHeight = layout.prompt + layout.tools + layout.toolGap +
    keypadRows * layout.keyHeight + (keypadRows - 1) * layout.keyGap;
  const showShortcuts = Platform.OS === 'web' && width >= 900 && layout.board >= controlsHeight + 88;
  const playTools = [
    { text: 'Undo', icon: Undo2, disabled: !canUndo, onPress: undo },
    ...(canRedo ? [{ text: 'Redo', icon: Redo2, onPress: redo }] : []),
    { text: 'Erase', icon: Eraser, disabled: !canErase, onPress: clearCell },
    { text: 'Notes', icon: Edit3, label: notesMode ? 'Notes on' : 'Notes off', active: notesMode, onPress: toggleNotesMode },
    { text: 'Lock', icon: Lock, label: lockMode ? 'Lock mode on' : 'Lock mode off', active: lockMode, onPress: toggleLock },
    { id: 'hint', text: showingHint ? 'Hide hint' : hintLabel, icon: Lightbulb, disabled: hintDisabled, active: showingHint,
      onPress: showingHint ? () => setHintLogic(null) : onHintPress },
  ];
  const hideCoach = !!preview || !!hintLogic || !!milestone || !!hintCandidates || lockMode;

  const menuHoverBg = resolvedThemeType === 'light' ? 'rgba(15,23,42,0.05)' : 'rgba(255,255,255,0.08)';
  const menuHoverBgSoft = resolvedThemeType === 'light' ? 'rgba(15,23,42,0.035)' : 'rgba(255,255,255,0.05)';

  // The autosave is debounced. A quick Play again must persist the terminal
  // position before a new run can take over its slot. Writes are serialized
  // by boardSlots with any earlier save still in flight.
  const boardOwner = React.useRef(activeAccountId());
  const replacingResult = React.useRef(false);
  const [resultSave, setResultSave] = React.useState<'idle' | 'saving' | 'error'>('idle');
  const saveThenPlay = async (play: () => void) => {
    const finished = usePlayerStore.getState();
    if (replacingResult.current || (finished.runStatus !== 'completed' && finished.runStatus !== 'failed')) return;
    if (activeAccountId() !== boardOwner.current) return onExitToMenu();
    replacingResult.current = true;
    setResultSave('saving');
    try {
      await writeLocalSave();
    } catch {
      setResultSave('error');
      replacingResult.current = false;
      return;
    }
    replacingResult.current = false;
    setResultSave('idle');
    if (activeAccountId() !== boardOwner.current || usePlayerStore.getState().runId !== finished.runId) return;
    play();
  };

  const resetRunControls = () => {
    setLockedDigit(null);
    setHintCandidates(null);
    setHintLogic(null);
    setEscalateStep(0);
    setAutoResumeNeeded(false);
  };

  const restartDailyRun = () => {
    resetRunControls();
    usePlayerStore.getState().restartDaily();
  };

  const startNewFreePlayRun = () => {
    resetRunControls();
    if (gameType === 'daily') {
      // Check for a saved game before leaving the Daily.
      onStartFreePlay();
    } else {
      newPuzzle(difficulty, { variantId: variant, subVariantId: subVariantIdForVariant(variant) });
    }
  };

  const tryAgain = () => {
    if (gameType === 'daily') return restartDailyRun();
    resetRunControls();
    usePlayerStore.getState().restartFreePlay();
  };

  const dailyWin = isComplete && gameType === 'daily' && dailyDateKey;
  const compactWin = !!dailyWin && height < 720;
  const mainAction = dailyWin ? 'View rankings' : resultSave === 'error' ? 'Retry save' : isFailed ? 'Try Again' : 'Play again';
  const result = isComplete || isFailed ? resultSummary({ isComplete, mistakes, hintsUsedCount, zenModeEnabled, timeLabel }) : null;

  if (settingsOpen) return <UltimateSettingsScreen onBack={() => setSettingsOpen(false)} />;

  const paused = menuOpen || autoResumeNeeded;
  return (
    <MakeScreen id="sudoku-play" scroll={false} style={{ padding: 0 }}>
      {result ? (
        <View
          ref={terminalOverlayRef}
          role="dialog"
          aria-modal
          accessibilityViewIsModal
          accessibilityLabel={isComplete ? 'Puzzle complete' : 'Game over'}
          style={{ position: 'absolute', inset: 0, zIndex: 90, backgroundColor: makeTheme.backgroundGradient[0] }}
        >
          {/* Let the entire result scroll when the player expands awards or enlarges text. */}
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: compactWin ? 10 : 20 }}
          >
            <View style={{ width: '100%', maxWidth: 420, minHeight: Math.min(650, Math.max(0, height - 40)) }}>
              {gameType === 'classic' && height >= 640 ? (
                <Image aria-hidden source={sceneArt['first-light']} resizeMode="cover"
                  accessible={false} style={{ width: '100%', height: Math.min(172, height * 0.18), borderRadius: 18, marginBottom: 8 }} />
              ) : null}
              <MakeText weight="medium" tone="secondary" style={{ textAlign: 'center', fontSize: 15, paddingVertical: 10 }}>
                {[gameType === 'daily' ? 'Daily Challenge' : variantLabel, headerDate, difficultyLabel, zenModeEnabled && 'Zen']
                  .filter(Boolean).join(' · ')}
              </MakeText>

              <View style={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: compactWin ? 8 : 26, gap: compactWin ? 7 : 14 }}>
                {isComplete ? (
                  <CelebrationBadge size={compactWin || gameType === 'classic' ? 30 : isMd ? 50 : 44} color={makeTheme.accentWarm} timings={winTimings} />
                ) : (
                  <AlertTriangle aria-hidden size={48} color={makeTheme.feedback.errorText} />
                )}
                <MakeText accessibilityRole="header" weight="bold" style={{ fontSize: isMd ? 36 : 31, textAlign: 'center' }}>
                  {result.headline}
                </MakeText>
                {isFailed ? <MakeText tone="secondary" style={{ fontSize: 16 }}>Out of lives. Try this puzzle again.</MakeText> : null}
                <RecordSaveWarning />
                <View style={{ flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 5 }}>
                  <MakeText accessibilityLabel={`Mistakes: ${mistakes}`} tone="secondary" style={{ fontSize: 16 }}>
                    {result.mistakes}
                  </MakeText>
                  <MakeText accessibilityLabel={`Hints used: ${hintsUsedCount}`} tone="secondary" style={{ fontSize: 16 }}>
                    {result.hints}
                  </MakeText>
                </View>
                {dailyWin ? (
                  <DailyResult day={dailyWin} rawTimeMs={rawTimeMs} scoreMs={scoreMs} mistakes={mistakes} status={dailySubmitOutcome}
                    rank={rank} guest={!userId} />
                ) : result.time ? (
                  <MakeText
                    accessibilityLabel={`Time: ${timeLabel}`}
                    weight="semibold"
                    style={{ fontSize: isFailed ? 26 : 48, letterSpacing: -1, fontVariant: ['tabular-nums'] }}
                  >
                    {result.time}
                  </MakeText>
                ) : null}
                {best || dailyStreak ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 12 }}>
                    {isComplete && best ? (
                      <MakeText weight="semibold" accessibilityLiveRegion="polite"
                        style={{ fontSize: 15, color: makeTheme.accent, textAlign: 'center' }}>
                        {best.kind === 'first' ? 'First recorded time' : 'New personal best'}
                        {best.previousMs != null && best.previousMs - best.rawTimeMs >= 100
                          ? ' · ' + ((best.previousMs - best.rawTimeMs) / 1000).toFixed(1) + 's faster' : ''}
                      </MakeText>
                    ) : null}
                    {isComplete && dailyStreak && dailyStreak.dateKey === dailyDateKey && dailyStreak.value > 0 ? (
                      <View
                        accessible
                        accessibilityLabel={`Daily streak: ${dailyStreak.value} ${dailyStreak.value === 1 ? 'day' : 'days'}`}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                      >
                        <Flame aria-hidden size={17} color={makeTheme.accentWarm} />
                        <MakeText weight="medium" tone="secondary" style={{ fontSize: 15 }}>{dailyStreak.value}-day streak</MakeText>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>

              {isComplete && unlockedNow.length > 0 ? <ResultAchievements items={unlockedNow} /> : null}
              {isComplete && rewardSummary ? (
                <MakeText tone="secondary" accessibilityLiveRegion="polite" style={{ fontSize: 14, textAlign: 'center', lineHeight: 20 }}>
                  {rewardSummary}
                </MakeText>
              ) : null}

              <View style={{ marginTop: compactWin ? 10 : 24, gap: 6 }}>
                {resultSave === 'error' ? (
                  <MakeText accessibilityRole="alert" style={{ color: makeTheme.feedback.errorText, textAlign: 'center' }}>
                    Could not save this result. Free up storage and try again.
                  </MakeText>
                ) : null}
                <MakeButton
                  title={mainAction}
                  accessibilityLabel={mainAction}
                  disabled={resultSave === 'saving'}
                  onPress={dailyWin ? () => onViewRankings(dailyWin) : () => void saveThenPlay(isFailed ? tryAgain : startNewFreePlayRun)}
                  elevation="flat"
                  radius={14}
                  titleStyle={{ fontSize: 17 }}
                  contentStyle={{ minHeight: 54 }}
                />
                <View style={{ flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 4 }}>
                  {onNewGame || dailyWin ? (
                    <MakeButton title="New game" accessibilityLabel="New game" variant="ghost" onPress={onNewGame ?? startNewFreePlayRun}
                      disabled={resultSave === 'saving'}
                      titleStyle={{ fontSize: 14, color: makeTheme.text.secondary }}
                      contentStyle={{ minHeight: 46, paddingHorizontal: 6 }} />
                  ) : null}
                  {dailyWin && dailySubmitOutcome === 'error' ? (
                    <MakeButton title="Retry save" accessibilityLabel="Retry save" variant="ghost"
                      onPress={() => {
                        const entry = completion.current;
                        if (!entry || entry.pending || entry.owner !== owner) return;
                        entry.attempts = 0;
                        setDailySubmitOutcome(null);
                        setNowMs(Date.now());
                      }}
                      contentStyle={{ minHeight: 46, paddingHorizontal: 6 }} />
                  ) : dailyWin ? (
                    <MakeButton
                      title={resultSave === 'error' ? 'Retry save' : 'Replay'}
                      accessibilityLabel={resultSave === 'error' ? 'Retry save' : 'Restart'}
                      variant="ghost"
                      disabled={resultSave === 'saving' || dailySubmitOutcome == null}
                      onPress={() => void saveThenPlay(restartDailyRun)}
                      titleStyle={{ fontSize: 14, color: makeTheme.text.secondary }}
                      contentStyle={{ minHeight: 46, paddingHorizontal: 6 }}
                    />
                  ) : null}
                  {shareText && Platform.OS === 'web' ? (
                    <MakeButton
                      title={shareCopyState === 'copied' ? 'Copied' : shareCopyState === 'failed' ? 'Copy blocked' : 'Share'}
                      accessibilityLabel={
                        shareCopyState === 'copied'
                          ? 'Result copied'
                          : shareCopyState === 'failed'
                            ? 'Copy blocked, select the text below'
                            : 'Share result'
                      }
                      accessibilityHint="Copies a spoiler-free result without any puzzle digits."
                      variant="ghost"
                      onPress={onSharePress}
                      contentGap={6}
                      leftIcon={width < 375 ? undefined :
                        shareCopyState === 'copied' ? (
                          <Check aria-hidden size={16} color={makeTheme.accent} />
                        ) : (
                          <Copy aria-hidden size={16} color={makeTheme.text.secondary} />
                        )
                      }
                      titleStyle={{ fontSize: 14, color: makeTheme.text.secondary }}
                      contentStyle={{ minHeight: 46, paddingHorizontal: 6 }}
                    />
                  ) : null}
                  <MakeButton
                    title="Home"
                    accessibilityLabel="Exit to Menu"
                    disabled={resultSave === 'saving'}
                    variant="ghost"
                    onPress={onExitToMenu}
                    titleStyle={{ fontSize: 15, color: makeTheme.text.secondary }}
                    contentStyle={{ minHeight: 46, paddingHorizontal: 6 }}
                  />
                </View>
                {shareText && (Platform.OS !== 'web' || shareCopyState === 'failed') ? (
                  <MakeText selectable tone="secondary" style={{ fontSize: 14, lineHeight: 20, textAlign: 'center' }}>
                    {shareText}
                  </MakeText>
                ) : null}
              </View>
            </View>
          </ScrollView>
        </View>
      ) : null}

      <View style={{
        display: paused || result ? 'none' : 'flex',
        position: 'absolute', left: 0, right: 0, top: 0, zIndex: 40,
        paddingHorizontal: layout.padding, height: headerHeight, justifyContent: 'center',
      }}>
        <View style={{ width: layout.width, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <MakeText weight="semibold" numberOfLines={1} style={{ fontSize: isMd ? 25 : width < 360 ? 17 : 21 }}>
              {headerTitle}
            </MakeText>
            <MakeText tone="secondary" numberOfLines={1} style={{ fontSize: 14 }}>
              {zenModeEnabled ? 'Zen · ' + headerSubtitle : headerSubtitle}
            </MakeText>
          </View>
          {lockMode ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Turn off lock mode"
              accessibilityHint={lockedDigit ? `Locked to ${lockedDigit}` : 'Choose a digit to lock'}
              onPress={toggleLock}
              style={{ minHeight: 44, minWidth: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}
            >
              <Lock aria-hidden size={17} color={makeTheme.accent} />
              {lockedDigit ? <MakeText weight="semibold" style={{ color: makeTheme.accent }}>{lockedDigit}</MakeText> : null}
            </Pressable>
          ) : null}
          {!zenModeEnabled && !paused && !result ? (
            <View style={{ flexDirection: width < 400 && lockMode ? 'column-reverse' : 'row',
              alignItems: 'center', gap: width < 400 && lockMode ? 1 : 10 }}>
              {!livesInfinite || mistakeDisplay !== 'finished' ? (
                <View accessible accessibilityLabel={livesInfinite ? `Mistakes: ${mistakes}` : `Lives: ${livesRemaining} of ${livesLimit} remaining`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  {livesInfinite
                    ? <AlertTriangle aria-hidden size={15} color={mistakes ? makeTheme.feedback.errorText : makeTheme.text.secondary} />
                    : <Heart aria-hidden size={15} fill={makeTheme.accentWarm} color={makeTheme.accentWarm} />}
                  <MakeText tone="secondary" style={{ fontSize: 14 }}>{livesInfinite ? mistakes : livesRemaining}</MakeText>
                </View>
              ) : null}
              <MakeText accessibilityLabel={`Time: ${timeLabel}`} weight="semibold"
                style={{ fontSize: isMd ? 20 : 17, color: makeTheme.text.secondary, fontVariant: ['tabular-nums'] }}>
                {timeLabel}
              </MakeText>
            </View>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Menu"
            accessibilityHint="Pause or resume the puzzle and change gameplay options"
            onPress={openMenu}
            style={({ pressed }) => ({
              height: 44, width: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
              backgroundColor: pressed ? menuHoverBg : makeTheme.button.secondaryBackground,
            })}
          >
            <Pause aria-hidden size={21} color={makeTheme.text.primary} />
          </Pressable>
        </View>
      </View>

      <GridCustomizerModal
        open={gridCustomizerOpen}
        onClose={() => setGridCustomizerOpen(false)}
        settings={settings ?? { schemaVersion: 1, kind: 'sudoku_settings', updatedAtMs: 0, updatedByDeviceId: deviceId, extra: {} }}
        deviceId={deviceId}
      />

      {paused && !result ? (
        // Pause replaces the board. TalkBack re-reads all static text on every focus change
        // when this full screen is a dialog. Only the restart confirmation is modal.
        <View ref={menuPanelRef} role={confirmRestart ? 'dialog' : 'region'}
          aria-modal={confirmRestart || undefined} accessibilityViewIsModal={confirmRestart}
          aria-labelledby={confirmRestart ? 'restart-title' : 'pause-title'}
          style={{ position: 'absolute', inset: 0, zIndex: 50, backgroundColor: makeTheme.backgroundGradient[0] }}>
          <ScrollView key={confirmRestart ? 'restart' : 'pause'}
            contentContainerStyle={{ flexGrow: 1, padding: isMd ? 28 : 16, alignItems: 'center' }}>
            <View style={{ width: '100%', maxWidth: 470, gap: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}>
                <MakeText nativeID="pause-title" accessibilityRole="header" weight="bold" style={{ flex: 1, fontSize: 26 }}>
                  {autoResumeNeeded ? 'Welcome Back!' : 'Paused'}
                </MakeText>
                <Pressable accessibilityRole="button" accessibilityLabel={confirmRestart ? 'Cancel restart' : 'Close menu'}
                  accessibilityHint={confirmRestart ? 'Return to the paused puzzle' : 'Resume playing'}
                  onPress={confirmRestart ? () => setConfirmRestart(false) : closeMenu}
                  style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                  <X aria-hidden size={22} color={makeTheme.text.secondary} />
                </Pressable>
              </View>
              <RecordSaveWarning />
              {confirmRestart ? (
                <View style={{ gap: 18, paddingTop: 20 }}>
                  <MakeText nativeID="restart-title" accessibilityRole="header" weight="semibold" style={{ fontSize: 23 }}>Restart this puzzle?</MakeText>
                  <MakeText tone="secondary" style={{ fontSize: 16, lineHeight: 23 }}>
                    Your entries and notes will be cleared. The original clues will stay the same.
                  </MakeText>
                  <MakeButton title="Keep playing" onPress={closeMenu} elevation="flat" contentStyle={{ minHeight: 52 }} />
                  <MakeButton title="Restart puzzle" accessibilityLabel="Restart puzzle" variant="ghost"
                    titleStyle={{ color: makeTheme.destructive.text }} contentStyle={{ minHeight: 48 }}
                    onPress={() => {
                      setLockedDigit(null);
                      tryAgain();
                      setConfirmRestart(false);
                      setMenuOpen(false);
                    }} />
                </View>
              ) : (
                <>
                  {autoResumeNeeded ? (
                    <MakeText tone="secondary">Your game paused while you were away.</MakeText>
                  ) : null}
                  {/* Keep these details available for exploration, separate from the dialog name. */}
                  <View role="group" accessibilityLabel="Puzzle details" aria-live="off" style={{ gap: 5, paddingVertical: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <MakeText weight="semibold" style={{ flex: 1, fontSize: 20 }}>{headerTitle}</MakeText>
                      {!zenModeEnabled ? (
                        <MakeText weight="semibold" accessibilityLabel={`Time: ${timeLabel}`}
                          style={{ fontSize: 20, fontVariant: ['tabular-nums'] }}>{timeLabel}</MakeText>
                      ) : null}
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      <MakeText tone="secondary">{zenModeEnabled ? headerSubtitle + ' · Zen' : headerSubtitle}</MakeText>
                      <MakeText tone="secondary" accessibilityLabel={`Mistakes: ${mistakes}`}>· {mistakes} {mistakes === 1 ? 'mistake' : 'mistakes'}</MakeText>
                      <MakeText tone="secondary" accessibilityLabel={`Hints used: ${hintsUsedCount}`}>· {hintsUsedCount} {hintsUsedCount === 1 ? 'hint' : 'hints'}</MakeText>
                    </View>
                  </View>
                  <MakeButton nativeID="pause-resume" title={autoResumeNeeded ? 'Resume Game' : 'Resume'} accessibilityLabel={autoResumeNeeded ? 'Resume Game' : 'Resume'}
                    onPress={closeMenu} leftIcon={<Play aria-hidden size={18} color={makeTheme.button.textOnPrimary} />}
                    elevation="flat" contentStyle={{ minHeight: 52 }} />
                  <View style={{ gap: 1 }}>
                    <View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Rules — ${variantLabel}`}
                        accessibilityState={{ expanded: rulesExpanded }}
                        onPress={() => setRulesExpanded((v) => !v)}
                        style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 10 }}
                      >
                        <BookOpen aria-hidden size={20} color={makeTheme.accent} />
                        <MakeText style={{ flex: 1 }}>{`Rules — ${variantLabel}`}</MakeText>
                        {rulesExpanded ? <ChevronUp aria-hidden size={20} color={makeTheme.text.muted} /> : <ChevronDown aria-hidden size={20} color={makeTheme.text.muted} />}
                      </Pressable>
                      {rulesExpanded ? (
                        <View style={{ paddingHorizontal: 16, paddingBottom: 16, gap: 8 }}>
                          <MakeText tone="secondary" style={{ fontSize: 14, lineHeight: 20 }}>{CLASSIC_RULE_LINE}</MakeText>
                          {variantExtraRule ? (
                            <MakeText tone="secondary" style={{ fontSize: 14, lineHeight: 20 }}>{variantExtraRule}</MakeText>
                          ) : null}
                          {Platform.OS === 'web' ? (
                            <MakeText tone="muted" style={{ fontSize: 13, lineHeight: 19 }}>
                              N for notes · U to undo · R to redo · Delete to erase · Esc to close a hint or pause
                            </MakeText>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                    <Divider color={makeTheme.card.border} />
                    <View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Gameplay Assists"
                        accessibilityState={{ expanded: gameplayExpanded }}
                        onPress={() => setGameplayExpanded((v) => !v)}
                        style={(state) => ({
                          paddingHorizontal: 16,
                          paddingVertical: 12,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          backgroundColor: Platform.OS === 'web' && 'hovered' in state && state.hovered ? menuHoverBg : 'transparent',
                        })}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          <Gamepad2 aria-hidden width={20} height={20} color={makeTheme.accent} />
                          <MakeText>Gameplay Assists</MakeText>
                        </View>
                        {gameplayExpanded ? <ChevronUp aria-hidden width={20} height={20} color={makeTheme.text.muted} /> : <ChevronDown aria-hidden width={20} height={20} color={makeTheme.text.muted} />}
                      </Pressable>
                      {gameplayExpanded ? (
                        <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 10 }}>
                          <Divider color={makeTheme.card.border} />
                          {!settings || !toggles || !gameplay ? (
                            <MakeText tone="muted" style={{ fontSize: 12 }}>
                              Loading settings…
                            </MakeText>
                          ) : (
                            <View style={{ gap: 6 }}>
                              <SwitchRow
                                theme={makeTheme}
                                hoverBg={menuHoverBg}
                                hoverBgSoft={menuHoverBgSoft}
                                label="Lock mode"
                                icon={Lock}
                                value={lockMode}
                                onToggle={toggleLock}
                                labelRight={<MenuInfoHelp theme={makeTheme} label="Lock mode help" text="Choose a digit, then tap empty squares to place it repeatedly." />}
                              />
                              {([
                                ['compactKeypad', 'Single-row keypad'],
                                ['showDigitCounts', 'Show remaining counts'],
                              ] as const).map(([key, label]) => (
                                <SwitchRow
                                  key={key}
                                  theme={makeTheme}
                                  hoverBg={menuHoverBg}
                                  hoverBgSoft={menuHoverBgSoft}
                                  label={label}
                                  value={toggles[key]}
                                  onToggle={() => updateLocalSettings(setSettingsToggles(settings, { [key]: !toggles[key] },
                                    { updatedAtMs: Date.now(), updatedByDeviceId: deviceId }))}
                                />
                              ))}
                              <SwitchRow
                                theme={makeTheme}
                                hoverBg={menuHoverBg}
                                hoverBgSoft={menuHoverBgSoft}
                                label="Auto-advance"
                                icon={ArrowRight}
                                labelRight={
                                  <MenuInfoHelp
                                    theme={makeTheme}
                                    label="Auto-advance help"
                                    text="After you type a number, selection moves to the next cell. Hold Shift to move backward."
                                  />
                                }
                                value={toggles.autoAdvance}
                                onToggle={() => {
                                  const next = setSettingsToggles(settings, { autoAdvance: !toggles.autoAdvance }, { updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
                                  updateLocalSettings(next);
                                }}
                              />

                              {/* Hint mode: four segmented chips, inline (the old "Hint Type" fake dropdown
                                  opened a modal picker — three layers to change one setting). One hint
                                  button, one behaviour; the current mode is visibly selected. Persistence
                                  is unchanged: setGameplaySettings → updateLocalSettings. */}
                              <View style={{ gap: 8 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                  <Lightbulb aria-hidden width={14} height={14} color={makeTheme.accent} />
                                  <MakeText weight="semibold" tone="secondary">
                                    Hint mode
                                  </MakeText>
                                  <MenuInfoHelp
                                    theme={makeTheme}
                                    label="Hint mode help"
                                    text={HINT_HELP}
                                  />
                                </View>

                                <View style={{ flexDirection: 'row', gap: 6 }}>
                                  {hintModeChips(gameplay.hintMode).map((chip) => (
                                    <Pressable
                                      key={chip.mode}
                                      accessibilityRole="radio"
                                      accessibilityLabel={chip.label}
                                      accessibilityState={{ checked: chip.selected }}
                                      {...(Platform.OS === 'web' ? { 'aria-checked': chip.selected } : null)}
                                      onPress={() => {
                                        const next = setGameplaySettings(settings, { hintMode: chip.mode }, { updatedAtMs: Date.now(), updatedByDeviceId: deviceId });
                                        updateLocalSettings(next);
                                      }}
                                      style={({ pressed }) => ({
                                        flex: 1,
                                        height: 36,
                                        borderRadius: 10,
                                        borderWidth: 1,
                                        borderColor: chip.selected ? makeTheme.accent : makeTheme.card.border,
                                        backgroundColor: makeTheme.card.background,
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        opacity: pressed ? 0.92 : 1,
                                      })}
                                    >
                                      <MakeText
                                        weight="semibold"
                                        style={{ fontSize: 12, color: chip.selected ? makeTheme.accent : makeTheme.text.secondary }}
                                      >
                                        {chip.label}
                                      </MakeText>
                                    </Pressable>
                                  ))}
                                </View>
                              </View>

                              {/* One-time helpers: visible rows, not nested behind a picker. Each acts
                                  immediately (runOneShotHint closes the drawer, resuming the run, first). */}
                              <Divider color={makeTheme.card.border} />
                              <View style={{ gap: 8 }}>
                                <MakeText weight="semibold" tone="secondary">
                                  One-time helpers
                                </MakeText>
                                <MakeText tone="muted" style={{ fontSize: 12 }}>
                                  {gameType === 'daily' ? 'Each helper adds time to your Daily score.' : 'Each helper counts as one hint.'}
                                </MakeText>
                                {oneTimeHelperRows({ checkCellAvailable }).map((row) => (
                                  <Pressable
                                    key={row.kind}
                                    accessibilityRole="button"
                                    accessibilityLabel={row.label}
                                    accessibilityState={{ disabled: row.disabled }}
                                    disabled={row.disabled}
                                    onPress={() => runOneShotHint(row.kind)}
                                    style={({ pressed }) => ({
                                      paddingHorizontal: 12,
                                      paddingVertical: 10,
                                      borderRadius: 12,
                                      borderWidth: 1,
                                      borderColor: makeTheme.card.border,
                                      backgroundColor: makeTheme.card.background,
                                      opacity: row.disabled ? 0.55 : pressed ? 0.92 : 1,
                                    })}
                                  >
                                    <MakeText weight="semibold" style={{ color: makeTheme.text.primary }}>
                                      {row.label}{gameType === 'daily' ? ' · ' + hintCost(row.kind) : ''}
                                    </MakeText>
                                    <MakeText tone="muted" style={{ fontSize: 12, lineHeight: 16, marginTop: 2 }}>
                                      {row.description}
                                    </MakeText>
                                  </Pressable>
                                ))}
                              </View>
                            </View>
                          )}
                        </View>
                      ) : null}
                    </View>
                    {[
                      { label: 'Practice techniques', icon: BookOpen, action: onPractice },
                      { label: 'Customize Grid', icon: Maximize2, action: () => setGridCustomizerOpen(true) },
                      { label: 'Settings', icon: Settings2, action: () => setSettingsOpen(true) },
                      { label: 'Restart puzzle', name: 'Restart', icon: RotateCcw, action: () => setConfirmRestart(true) },
                      { label: 'Save and go Home', name: 'Exit', icon: House, action: onExitToMenu },
                    ].map(({ label, name, icon: Icon, action }) => (
                      <React.Fragment key={label}>
                        <Divider color={makeTheme.card.border} />
                        <Pressable accessibilityRole="button" accessibilityLabel={name ?? label}
                          accessibilityHint={name === 'Exit' ? label : undefined} onPress={action}
                          style={({ pressed }) => ({
                            flexDirection: 'row', paddingHorizontal: 16, minHeight: 51, gap: 10, alignItems: 'center',
                            backgroundColor: pressed ? menuHoverBg : undefined,
                          })}>
                          <Icon aria-hidden size={20} color={makeTheme.accent} />
                          <MakeText style={{ flex: 1 }}>{label}</MakeText>
                          <ChevronRight aria-hidden size={19} color={makeTheme.text.muted} />
                        </Pressable>
                      </React.Fragment>
                    ))}
                  </View>
                </>
              )}
            </View>
          </ScrollView>
        </View>
      ) : null}

      <View style={{ flex: 1, paddingTop: headerHeight, display: paused || result ? 'none' : 'flex' }}>
        {!paused && !result ? <RecordSaveWarning /> : null}
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: layout.bottom, alignItems: 'center' }}
        >
          <View ref={playArea} style={{
            width: layout.width, flexDirection: layout.sideBySide ? 'row' : 'column',
            alignItems: 'center', gap: layout.gap,
          }}>
            <View testID="puzzle-board" style={{ width: layout.board, height: layout.board }}>
              <SudokuGrid
                keyboardScope={menuOpen || modalOpen || autoResumeNeeded || isComplete || isFailed ? null : playArea}
                puzzle={puzzle}
                givensMask={givensMask}
                variant={variant}
                parityMarks={parityMarks}
                cages={killerCages}
                cageOf={killerCageOf}
                notes={notes}
                notesMode={notesMode}
                selectedIndex={selectedIndex}
                uiSizing={sizing ?? undefined}
                cellSizePx={variant === 'killer' ? (layout.board - 10) / 9 : layout.cell}
                autoCandidatesEnabled={toggles?.autoCandidates ?? false}
                logicHint={hintLogic?.step}
                hintCandidates={
                  hintCandidates && selectedIndex != null && hintCandidates.cell === selectedIndex ? { cell: hintCandidates.cell, candidates: hintCandidates.candidates } : null
                }
                // Mistake display gates what wrongness is SHOWN (mistakeDisplayGating.ts);
                // counting, lives and scoring are untouched by all three modes.
                showConflicts={displayGating.showConflicts}
                // Wrong-entry flash: paints the cell whose counted mistake just happened via the
                // grid's own error treatment, until the store retires it (~1.5s) or the entry is
                // undone/corrected — whichever comes first. Steady highlight, no animation, so it
                // is identical under reduced motion. Gated off in 'finished' (no ambient
                // wrongness UI) and in 'full' (the same cell is already persistently marked via
                // errorCells — persistent supersedes the flash, explicitly).
                flashCell={
                  displayGating.flashEnabled
                    ? wrongEntryFlashCell({
                        flash: wrongEntryFlash,
                        puzzle: puzzle as unknown as number[],
                        solution: solution as unknown as number[],
                        givensMask,
                      })
                    : null
                }
                // 'full' mode only: every entry that differs from the solution stays marked with
                // the same error treatment until corrected. Null in the other modes.
                errorCells={solutionWrong}
                highlightContrast={gridHighlights?.highlightContrast}
                highlightAssistance={gridHighlights?.highlightAssistance}
                onNavigateCell={(i) => {
                  if (selectedIndex === i) return;
                  setHintCandidates(null);
                  setHintLogic(null);
                  setEscalateStep(0);
                  selectCell(i);
                }}
                onSelectCell={(i) => {
                  if (selectedIndex !== i) {
                    setHintCandidates(null);
                    setHintLogic(null);
                    setEscalateStep(0);
                  }
                  // Lock mode (Make behavior):
                  // - tapping a filled cell locks to that digit
                  // - tapping any editable cell places/toggles the locked digit (notes mode respected)
                  selectCell(i);
                  if (!lockMode) return;

                  const cellValue = puzzle[i] ?? 0;
                  // Critical: tapping a filled cell should NEVER mutate the grid; it only updates the lock selection.
                  // Previously, tapping a user-filled cell would call inputDigit with the same value and toggle/erase it.
                  if (cellValue !== 0) {
                    setLockedDigit(cellValue as Digit);
                    return;
                  }

                  const digitToUse = lockedDigit as Digit | null;
                  if (digitToUse == null) return;
                  if (givensMask[i]) return;
                  if (runStatus === 'completed') return;

                  inputDigitWithFeedback(digitToUse);
                }}
                onDigit={(d, meta) => {
                  if (lockMode) {
                    // In lock mode, digit input chooses the locked digit instead of editing the selected cell.
                    setLockedDigit((prev) => (prev === d ? null : d));
                    return;
                  }
                  inputDigitWithFeedback(d, meta);
                }}
                onClear={clearCell}
                onToggleNotesMode={toggleNotesMode}
                onUndo={undo}
                onRedo={redo}
                onEscape={() => {
                  if (menuOpen) closeMenu();
                  else if (hintLogic) setHintLogic(null);
                  else if (hintCandidates) setHintCandidates(null);
                  else openMenu();
                }}
              />
            </View>
            <View style={{ width: layout.panel }}>
              <View testID="play-guidance" style={{ height: layout.prompt, justifyContent: 'center', paddingVertical: tightHint ? 1 : 3 }}>
                {hintLogic ? (
                  <PlayPrompt
                    key={hintLogic.body}
                    message={hintLogic}
                    tight={tightHint}
                    dismissLabel="Close hint"
                    dismiss={() => setHintLogic(null)}
                  />
                ) : milestone ? (
                  <MakeText accessibilityLiveRegion="polite" weight="semibold" style={{ color: makeTheme.accent, textAlign: 'center' }}>
                    {milestone}
                  </MakeText>
                ) : hintCandidates ? (
                  <MakeText accessibilityLiveRegion="polite" style={{ textAlign: 'center', fontSize: 15 }}>
                    Possible digits · {Array.from(hintCandidates.candidates).join(', ')}
                  </MakeText>
                ) : lockMode && !lockedDigit ? (
                    <MakeText tone="secondary" style={{ textAlign: 'center', fontSize: 14 }}>
                      Choose a digit, then tap empty squares.
                    </MakeText>
                ) : preview ? (
                  <MakeText tone="secondary" accessibilityLiveRegion="polite" style={{ fontSize: 14, textAlign: 'center' }}>
                    {preview}
                  </MakeText>
                ) : (
                  <VariantRuleCard variant={variant} />
                )}
                <OnboardingCoachTip anchor="digitPad" hidden={hideCoach} />
                <OnboardingCoachTip anchor="notes" hidden={hideCoach} />
                <OnboardingCoachTip anchor="hint" hidden={hideCoach} />
              </View>

              <View testID="play-tools" style={{ flexDirection: 'row', marginBottom: layout.toolGap }}>
                {playTools.map(({ id, text, label, icon: Icon, active, disabled, onPress }) => {
                  const inactive = disabled || isComplete || isFailed;
                  // Notes and Lock are toggles. Hint opens guidance, so announcing it as
                  // an on/off switch obscures the action when its label changes to Hide hint.
                  const pressed = id === 'hint' ? undefined : active;
                  // Keep the Daily time cost legible when Redo joins the row on a narrow screen.
                  const longHint = id === 'hint' && text.length >= 8;
                  const stackLabel = longHint && layout.panel / playTools.length < 58;
                  const color = active ? (id === 'hint' && resolvedThemeType !== 'light' ? makeTheme.accentWarm : makeTheme.accent)
                    : makeTheme.text.secondary;
                  return (
                    <Pressable
                      key={id ?? text}
                      accessibilityRole="button"
                      accessibilityLabel={label ?? text}
                      accessibilityState={{ disabled: inactive, selected: pressed }}
                      aria-expanded={id === 'hint' && hint.action === 'logic' ? showingHint : undefined}
                      {...(Platform.OS === 'web' ? { 'aria-pressed': pressed } : {})}
                      disabled={inactive}
                      onPress={onPress}
                      style={(state) => ({
                        flex: longHint && !stackLabel ? 1.35 : 1, minWidth: 44, height: layout.tools, borderRadius: 10, gap: 3,
                        alignItems: 'center', justifyContent: 'center',
                        backgroundColor: active || state.pressed || ('hovered' in state && state.hovered) ? menuHoverBg : 'transparent',
                        opacity: inactive ? 0.5 : state.pressed ? 0.7 : 1,
                      })}
                    >
                      {/* The button owns the spoken label. TalkBack otherwise reads the SVG and caption again. */}
                      {!stackLabel ? <Icon aria-hidden size={layout.tools < 50 ? 19 : 22} color={color} /> : null}
                      <MakeText aria-hidden weight="semibold" style={{ color, fontSize: text.length > 8 ? 11 : 13, lineHeight: 16, textAlign: 'center' }}>
                        {stackLabel ? text.replace(' ', '\n') : text}
                      </MakeText>
                    </Pressable>
                  );
                })}
              </View>
              <MakeDigitPad
                single={layout.single}
                columns={layout.columns}
                width={layout.panel}
                keyHeight={layout.keyHeight}
                gap={layout.single ? 3 : layout.keyGap}
                showCounts={!!toggles?.showDigitCounts}
                lockMode={lockMode}
                lockedDigit={lockedDigit}
                highlightDigits={hintCandidates?.candidates}
                digitCounts={counts}
                selectedCellDigit={selectedIndex != null && !givensMask[selectedIndex] ? puzzle[selectedIndex] : null}
                disabled={isComplete || isFailed || (!lockMode && selectedIndex == null)}
                onDigit={(d) => {
                  if (lockMode) {
                    setLockedDigit((prev) => (prev === d ? null : d));
                    return;
                  }
                  setHintCandidates(null);
                  inputDigitWithFeedback(d);
                }}
              />
              {showShortcuts ? (
                <MakeText tone="secondary" style={{ position: 'absolute', top: '100%', width: '100%', paddingTop: 16,
                  textAlign: 'center', fontSize: 12, lineHeight: 18 }}>
                  N Notes · U Undo · R Redo · Del Erase · Esc Pause
                </MakeText>
              ) : null}
            </View>
          </View>
          {solution.length === 0 ? <MakeText tone="muted">Loading puzzle…</MakeText> : null}
        </ScrollView>
      </View>
    </MakeScreen>
  );
}
