import React from 'react';
import { Animated, AppState, Easing, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { BlurView } from 'expo-blur';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  CircleX,
  Clock,
  Copy,
  Edit3,
  Flame,
  Gamepad2,
  Heart,
  Info,
  Lightbulb,
  Lock,
  LogOut,
  Maximize2,
  Menu,
  Play,
  RotateCcw,
  Trophy,
  Undo2,
} from 'lucide-react-native';

import { computeScoreMs, getRunTimerElapsedMs, nowUtcDateKey } from '@cynnix-studios/sudoku-core';
import { theme } from '@cynnix-studios/ui';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { SudokuGrid } from '../../components/SudokuGrid';
import { usePlayerStore } from '../../state/usePlayerStore';
import { useSettingsStore } from '../../state/useSettingsStore';
import type { MakeTheme } from '../../theme/makeTheme';
import { formatElapsedSecondsMMSS } from './game/formatTime';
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
  UI_SIZING_LIMITS,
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
import { ACHIEVEMENT_DEFS } from '../../services/achievementsModel';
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
import { ensureDefaultLeaderboardName } from '../../services/leaderboardName';
import { trackEvent } from '../../services/telemetry';
import { zenActiveFor } from '../../services/zenMode';
import { MakeDigitPad } from '../components/MakeDigitPad';
import { OnboardingCoachTip } from './onboarding/OnboardingCoachTip';
import { VariantRuleCard } from './onboarding/VariantRuleCard';
import { runDailyCompletion } from './game/dailyCompletionPipeline';
import { resolveDailyRankAfterCompletion } from './game/dailyRankResolution';
import { canCheckSelectedCell } from './game/checkHints';
import { hintModeChips, oneTimeHelperRows } from './game/hintDrawerModel';
import { mistakeDisplayGating, solutionWrongCells } from './game/mistakeDisplayGating';
import { wrongEntryFlashCell } from './game/wrongEntryFlash';
import { announceForScreenReaders, trapFocusWithin } from './game/overlayAccessibility';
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

/**
 * One stat on the end-of-run card (Time / Mistakes / Hints). Module scope like the other
 * card pieces: the screen re-renders once a second while the timer runs.
 */
function ResultStatTile({
  icon,
  label,
  value,
  valueColor,
  accessibilityLabel,
  theme: makeTheme,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  valueColor: string;
  accessibilityLabel: string;
  theme: MakeTheme;
}) {
  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      style={{
        flex: 1,
        alignItems: 'center',
        gap: 4,
        paddingVertical: 12,
        paddingHorizontal: 4,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: makeTheme.card.border,
        backgroundColor: makeTheme.input.background,
      }}
    >
      {icon}
      <MakeText weight="bold" style={{ fontSize: 20, color: valueColor, fontVariant: ['tabular-nums'] }}>
        {value}
      </MakeText>
      <MakeText tone="muted" style={{ fontSize: 10, letterSpacing: 1, textTransform: 'uppercase' }}>
        {label}
      </MakeText>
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
        <Trophy width={size} height={size} color={color} />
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
          <Info width={14} height={14} color={makeTheme.text.muted} />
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
        <Info width={14} height={14} color={makeTheme.text.muted} />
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
          {Icon ? <Icon width={14} height={14} color={value ? makeTheme.accent : makeTheme.text.muted} /> : null}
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
  onExitToMenu,
  onStartFreePlay,
}: {
  /** Kept for API compatibility; the redesigned header no longer shows the player name. */
  username: string;
  gameType: 'classic' | 'daily';
  onExitToMenu: () => void;
  /** Flips the nav layer to a classic free-play game surface (the store is already dealt). */
  onStartFreePlay: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const isMd = width >= 768;
  const isLg = width >= 1024;
  const isXl = width >= 1280;
  const headerHeight = isMd ? 80 : 64;
  // Make-like centering: tablet feels like max-w-xl; desktop feels like max-w-2xl.
  const menuMaxWidth = isLg ? 672 : isMd ? 576 : 520;
  const maxMenuHeight = Math.max(260, Math.floor(height - headerHeight - 16));

  // Match Make spacing: px-2 on mobile, md:px-4.
  const horizontalPadding = isMd ? 16 : 8;
  // Make container widths: max-w-2xl, lg:max-w-4xl, xl:max-w-5xl.
  const containerMaxWidth = isXl ? 1024 : isLg ? 896 : 672;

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

  const selectCell = usePlayerStore((s) => s.selectCell);
  const inputDigit = usePlayerStore((s) => s.inputDigit);
  // Sound/haptics for digit entry. Deliberately driven by diffing the store around
  // the call rather than by an effect on `mistakes`/`runStatus`: restoring a saved
  // game sets both from the save file, which would fire a mistake sound on load.
  const inputDigitWithFeedback = React.useCallback(
    (d: Digit, meta?: Parameters<typeof inputDigit>[1]) => {
      const before = usePlayerStore.getState();
      inputDigit(d, meta);
      const after = usePlayerStore.getState();
      if (after.mistakes > before.mistakes) feedbackMistake();
      else if (after.runStatus === 'completed' && before.runStatus !== 'completed') feedbackWin();
      else if (after.puzzle !== before.puzzle) feedbackDigitPlaced();
    },
    [inputDigit],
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
  const newPuzzle = usePlayerStore((s) => s.newPuzzle);
  const pauseRun = usePlayerStore((s) => s.pauseRun);
  const resumeRun = usePlayerStore((s) => s.resumeRun);
  const devForceComplete = usePlayerStore((s) => s.devForceComplete);
  const devForceFail = usePlayerStore((s) => s.devForceFail);

  const [menuOpen, setMenuOpen] = React.useState(false);
  // Mirror latest Make: when the app auto-pauses due to background/visibility change,
  // show a dedicated "Welcome Back" overlay that hides the puzzle until the user explicitly resumes.
  const [autoResumeNeeded, setAutoResumeNeeded] = React.useState(false);
  const { theme: makeTheme, reducedMotion, resolvedThemeType } = useMakeTheme();
  const isComplete = runStatus === 'completed';
  const isFailed = runStatus === 'failed';
  const [lockMode, setLockMode] = React.useState(false);
  const [lockedDigit, setLockedDigit] = React.useState<Digit | null>(null);

  // Make parity: lock mode preference is remembered locally (and can be reset via Developer Menu).
  React.useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (g?.__VISUAL_TEST__ === true) return;
    void (async () => {
      const pref = await readLockModePreference();
      if (typeof pref === 'boolean') setLockMode(pref);
    })();
  }, []);

  React.useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (g?.__VISUAL_TEST__ === true) return;
    // Storage can be blocked or full; losing a lock-mode preference is not worth
    // an unhandled rejection.
    void writeLockModePreference(lockMode).catch(() => {});
  }, [lockMode]);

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
  React.useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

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

  const elapsedSeconds = Math.floor(getRunTimerElapsedMs(runTimer, nowMs) / 1000);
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
  const [unlockedNow, setUnlockedNow] = React.useState<ReadonlyArray<{ id: string; name: string; earnedText: string }>>([]);
  const achievementsEvaluatedRef = React.useRef(false);
  React.useEffect(() => {
    if (!isComplete) {
      achievementsEvaluatedRef.current = false;
      setUnlockedNow([]);
      return;
    }
    if (achievementsEvaluatedRef.current) return;
    achievementsEvaluatedRef.current = true;
    const facts = {
      mode: gameType === 'daily' ? ('daily' as const) : ('free' as const),
      variantId: variant,
      difficulty,
      mistakesCount: mistakes,
      hintsUsedCount,
      completedAtMs: completedAtMs ?? nowMs,
      dailyDateKey: gameType === 'daily' ? dailyDateKey : null,
    };
    void refreshAchievements({ runFacts: facts })
      .then((r) => {
        if (r.newlyUnlocked.length === 0) return;
        const names = r.newlyUnlocked.map((u) => {
          const def = ACHIEVEMENT_DEFS.find((d) => d.id === u.id);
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
  }, [isComplete, gameType, variant, difficulty, mistakes, hintsUsedCount, completedAtMs, nowMs, dailyDateKey]);
  const [shareCopyState, setShareCopyState] = React.useState<'idle' | 'copied' | 'failed'>('idle');
  const winTimings = celebrationTimings({ reducedMotion });

  // Whether this run's ranked score actually reached the server, shown on the win card.
  // 'queued' is the honest state that used to be silent: the score is safe on this device and
  // will be retried, but it is NOT on the leaderboard yet — finishing a ranked daily and
  // silently not counting is exactly what makes players stop trusting the game.
  const [dailySubmitOutcome, setDailySubmitOutcome] = React.useState<'submitted' | 'queued' | null>(null);

  React.useEffect(() => {
    if (!isComplete) setDailySubmitOutcome(null);
  }, [isComplete]);

  // Persist daily completion state for the redesigned Daily Challenges screen.
  const wroteCompletionRef = React.useRef(false);
  const completionAttemptsRef = React.useRef(0);
  React.useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (g?.__VISUAL_TEST__ === true) return;
    if (gameType !== 'daily') return;
    // Belt and braces: the ranked daily leaderboard is classic-only. The server scores a classic
    // board and the wire format has no field for a variant, so a variant run must never reach it.
    // Today it cannot — Sudoku X is only reachable through Free Play, which sets gameType
    // 'classic', and loadDaily always installs a classic board — but that is two indirect facts
    // holding the line. This makes it one direct one that survives a nav change.
    if (variant !== 'classic') return;
    if (!isComplete) return;
    if (!dailyDateKey) return;
    if (wroteCompletionRef.current) return;
    wroteCompletionRef.current = true;

    const rawTimeMs = getRunTimerElapsedMs(runTimer, completedAtMs ?? nowMs);
    const scoreMs = computeScoreMs({
      raw_time_ms: rawTimeMs,
      mistakes_count: mistakes,
      hint_breakdown: hintBreakdown,
    });

    void (async () => {
      // The same id complete_puzzle carried as correlation_id, so daily_rank_resolved below can be
      // joined to the completion it belongs to.
      const clientSubmissionId = completionClientSubmissionId ?? createClientSubmissionId();

      // Ordering, replay handling and error containment live in runDailyCompletion (unit tested):
      // the ranked submission is queued before the date is marked complete and before any network
      // call, replays never overwrite the first run's stats, and nothing here can throw.
      // Score is computed server-side from raw_time_ms/mistakes/hints (client is untrusted).
      const outcome = await runDailyCompletion(
        {
          readDailyCompletionIndex,
          markDailyCompleted,
          enqueuePendingDailySubmission,
          flushPendingDailySubmissions,
          canSubmitNow: () => isSupabaseConfigured() && usePlayerStore.getState().profile?.mode === 'supabase',
        },
        {
          dateKey: dailyDateKey,
          completedAtMs: completedAtMs ?? nowMs,
          rawTimeMs,
          scoreMs,
          mistakesCount: mistakes,
          hintsUsedCount,
          clientSubmissionId,
          hintBreakdown,
        },
      );

      // Storage corruption / quota / auth failures used to reject silently and, because the guard
      // ref was already set, never retry. Release the guard so a later render can try again — a few
      // times only, so a permanently broken storage layer does not spin once a second.
      if (outcome.status === 'error') {
        completionAttemptsRef.current += 1;
        if (completionAttemptsRef.current < 3) wroteCompletionRef.current = false;
        return;
      }

      // Ranked-submission status for the win card. Replays and archive days are not ranked
      // submissions at all, so they show nothing rather than a misleading "queued".
      if (isRankableUtcDate(dailyDateKey)) {
        if (outcome.status === 'submitted') setDailySubmitOutcome('submitted');
        else if (outcome.status === 'queued') setDailySubmitOutcome('queued');
      }

      // A first-ever submission just created this player's leaderboard profile with a
      // server-invented "Player-AB12". Swap it for a name derived from their account right
      // away, so even their first row on the board reads like a person. Fail-soft; a name the
      // player chose is never overwritten (see ensureDefaultLeaderboardName).
      if (outcome.status === 'submitted') void ensureDefaultLeaderboardName();

      // daily_rank_resolved (owner ruling 2026-08-05): complete_puzzle said ranked=null because the
      // rank does not exist until the server accepts the score. Once the submission actually went
      // through, ask the leaderboard for our own row and report the resolved rank. Entirely
      // fail-soft (unit tested in dailyRankResolution.ts): a miss just means no event this session.
      void resolveDailyRankAfterCompletion(
        {
          fetchOwnRow: () => getDailyAroundYou({ utcDate: dailyDateKey, tab: 'score', window: 0 }),
          track: trackEvent,
        },
        { status: outcome.status, dateKey: dailyDateKey, clientSubmissionId },
      );

      // Streak for the win card, read back from the stored completion index AFTER this run was
      // written to it — so the number on screen is the same one the Daily screen will show.
      // Archive days do not count towards the streak (the calendar says so), so a replay of an
      // older date shows no streak at all rather than today's unrelated number.
      const todayKey = nowUtcDateKey(Date.now());
      if (dailyDateKey !== todayKey) return;
      try {
        const index = await readDailyCompletionIndex();
        setDailyStreak({ dateKey: todayKey, value: computeDailyStreak({ todayKey, byDateKey: index.byDateKey }) });
      } catch {
        // Unreadable storage: show no streak rather than a made-up one.
      }
    })();
  }, [completedAtMs, completionClientSubmissionId, dailyDateKey, gameType, hintBreakdown, hintsUsedCount, isComplete, mistakes, nowMs, runTimer, variant]);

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
      elapsedMs: getRunTimerElapsedMs(runTimer, completedAtMs ?? nowMs),
      mistakes,
      hintsUsed: hintsUsedCount,
      givensMask,
    });
  }, [completedAtMs, dailyDateKey, difficultyLabel, gameType, givensMask, hintsUsedCount, isComplete, mistakes, nowMs, runTimer]);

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
    if (shareCopyState === 'idle') return;
    const t = setTimeout(() => setShareCopyState('idle'), 2500);
    return () => clearTimeout(t);
  }, [shareCopyState]);

  const openMenu = React.useCallback(() => {
    setMenuOpen(true);
    setAutoResumeNeeded(false);
    pauseRun();
  }, [pauseRun]);

  const closeMenu = React.useCallback(() => {
    setMenuOpen(false);
    resumeRun();
  }, [resumeRun]);

  const [hintCandidates, setHintCandidates] = React.useState<{ cell: number; candidates: ReadonlySet<number>; untilMs: number } | null>(null);
  // `taught` separates a real technique lesson (title is the technique's name) from the honest
  // "there is no step here" message, which is deliberately not charged as a hint.
  // `tag` overrides the overlay's small header line: the same card also serves the one-time check
  // hints, whose results are not logic lessons and must not be labelled as one.
  const [hintLogic, setHintLogic] = React.useState<{ title: string; body: string; taught: boolean; footer: string | null; tag?: string } | null>(null);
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

  // Web: allow Esc to close the in-game menu (even when the grid isn't focused).
  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (typeof window === 'undefined') return;
    if (!menuOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      closeMenu();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeMenu, menuOpen]);

  // Menu slide animation (Make: slide-down panel). Tests force reduced motion.
  const menuAnim = React.useRef(new Animated.Value(0)).current;
  const [menuPanelHeight, setMenuPanelHeight] = React.useState(520);
  // The panel stays mounted (it must keep measuring its own height), so once it has finished
  // sliding away it is marked inert: no pointer events, no tab stops, not in the accessibility
  // tree. Before this, "closed" was only a transform, and the invisible Restart button sat two Tab
  // stops from the header — pressing Enter there wiped the run with no confirmation.
  const [menuInert, setMenuInert] = React.useState(true);
  React.useEffect(() => {
    const duration = reducedMotion ? 0 : 300;
    if (menuOpen) setMenuInert(false);
    const animation = Animated.timing(menuAnim, {
      toValue: menuOpen ? 1 : 0,
      duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start(({ finished }) => {
      if (finished && !menuOpen) setMenuInert(true);
    });
    return () => animation.stop();
  }, [menuAnim, menuOpen, reducedMotion]);

  const menuTranslateY = menuAnim.interpolate({
    inputRange: [0, 1],
    // Use measured height so the menu fully hides when closed (no "leftover strip").
    // Closed: fully off-screen above.
    // Open: explicitly positioned just below the header (never "behind" it).
    outputRange: [-Math.max(0, menuPanelHeight), headerHeight],
  });

  const [gameplayExpanded, setGameplayExpanded] = React.useState(false);
  const [gridCustomizerOpen, setGridCustomizerOpen] = React.useState(false);

  // Focus handling for the blocking overlays. They are plain absolutely-positioned views rather
  // than modals, so nothing moved keyboard focus into them and Tab kept walking the board behind
  // the scrim. trapFocusWithin moves focus in, keeps Tab inside, and restores it on close (web only).
  const terminalOverlayRef = React.useRef<View | null>(null);
  const autoResumeOverlayRef = React.useRef<View | null>(null);
  const menuPanelRef = React.useRef<View | null>(null);
  const logicHintRef = React.useRef<View | null>(null);

  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!isComplete && !isFailed) return;
    return trapFocusWithin(terminalOverlayRef.current);
  }, [isComplete, isFailed]);

  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!autoResumeNeeded) return;
    return trapFocusWithin(autoResumeOverlayRef.current);
  }, [autoResumeNeeded]);

  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!menuOpen) return;
    return trapFocusWithin(menuPanelRef.current);
  }, [menuOpen]);

  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!hintLogic) return;
    return trapFocusWithin(logicHintRef.current);
  }, [hintLogic]);

  // The end of a run is silent for screen readers otherwise: the overlay just appears and further
  // digit input is ignored by the store with no explanation.
  React.useEffect(() => {
    if (isComplete) announceForScreenReaders('Puzzle complete.');
    else if (isFailed) announceForScreenReaders('Game over. You ran out of lives.');
  }, [isComplete, isFailed]);

  const settings = useSettingsStore((s) => s.settings);
  const deviceId = usePlayerStore((s) => s.deviceId) ?? 'unknown';
  const toggles = settings ? getSettingsToggles(settings) : null;
  const gameplay = settings ? getGameplaySettings(settings) : null;
  // Zen is Free Play only — a Daily run ignores the saved toggle entirely (see services/zenMode).
  const zenModeEnabled = zenActiveFor(gameType === 'daily' ? 'daily' : 'free', !!toggles?.zenMode);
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
  const headerTitle = gameType === 'daily' ? 'Daily Challenge' : variant === 'classic' ? 'Free Play' : variantLabel;
  const headerDate = gameType === 'daily' ? formatDailyHeaderDate(dailyDateKey) : null;
  const headerSubtitle = headerDate ? `${difficultyLabel} · ${headerDate}` : difficultyLabel;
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

  React.useEffect(() => {
    // If the user changes hint mode, reset the escalate chain.
    setEscalateStep(0);
  }, [gameplay?.hintMode]);

  const onHintPress = React.useCallback(() => {
    if (!gameplay) {
      // Default to direct if settings haven't loaded yet.
      hintRevealCellValue();
      setHintCandidates(null);
      setHintLogic(null);
      setEscalateStep(0);
      return;
    }

    const mode = gameplay.hintMode;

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
        setHintLogic({ title: res.title, body: res.body, taught: false, footer: null });
        return false;
      }
      setHintLogic({
        title: res.title,
        body: res.body,
        taught: true,
        footer: res.focusCell != null ? 'Close this to see the square it points at, selected on the board.' : null,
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
      if (doLogic()) {
        setEscalateStep(1);
        return;
      }
      // Nothing to teach on this board: escalate straight to candidates rather than making the
      // player press again for a step that does not exist. If that fails too, the honest message
      // doLogic() just posted stays on screen.
      if (doAssist()) setEscalateStep(2);
      return;
    }
    if (escalateStep === 1) {
      setEscalateStep(2);
      doAssist();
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
      if (menuOpen) closeMenu();

      if (kind === 'check_selected_cell') {
        const res = hintCheckSelectedCell();
        if (!res) return;
        setHintCandidates(null);
        setHintLogic({ title: res.title, body: res.body, taught: true, footer: null, tag: 'Check hint' });
        return;
      }

      if (kind === 'check_whole_board') {
        const res = hintCheckWholeBoard();
        if (!res) return;
        setHintCandidates(null);
        setHintLogic({ title: res.title, body: res.body, taught: res.kind === 'counted', footer: null, tag: 'Check hint' });
        return;
      }

      const res = hintHighlightNextMove();
      if (!res) return;
      if (res.kind === 'highlighted') {
        // The whole difference from the Logic hint: the square is selected, nothing is explained.
        // No overlay — but a screen-reader player must still learn that the selection moved.
        setHintCandidates(null);
        setHintLogic(null);
        announceForScreenReaders('Selected the square where the next move is.');
        return;
      }
      // Honest degradation (nothing was charged): say why there is nothing to point at.
      setHintLogic({ title: res.title, body: res.body, taught: false, footer: null, tag: 'Hint' });
    },
    [closeMenu, hintCheckSelectedCell, hintCheckWholeBoard, hintHighlightNextMove, menuOpen],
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
  const hintNeedsSelectedCell =
    gameplay?.hintMode === 'logic' ? false : gameplay?.hintMode === 'escalate' ? escalateStep > 0 : true;
  const sizing = settings ? getUiSizingSettings(settings) : null;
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

  // --- Grid + keypad sizing ---
  // Goal (Midnight Focus layout requirement):
  // - the default game view (board + keypad + tools) must fit WITHOUT scrolling on any viewport
  //   from 320x568 up: the board sizes itself to min(available width, available height minus
  //   header/keypad/tools chrome), staying square (aspect ratio 1)
  // - grid never exceeds viewport width (no horizontal scroll)
  // - keypad matches the grid's overall width
  const contentMaxWidth = Math.min(containerMaxWidth, Math.max(0, Math.floor(width - horizontalPadding * 2)));
  // Sizing constants:
  // - board card padding: p-2 (8) / md:p-3 (12)
  // - controls padding: px-3 (12) / md:px-6 (24)
  const boardCardPad = isMd ? 12 : 8;
  // Card chrome: padding on both sides + the MakeCard 1px border on both sides.
  const boardCardChrome = 2 * boardCardPad + 2;
  // Board chrome inside the card: 2px frame edge ×2 + 2px box separators ×2 (must match SudokuGrid).
  const boardChrome = 8;
  // Fixed heights for the rows below the board (must match MakeDigitPad / the tools row below).
  const padKeyHeight = isMd ? 64 : 48;
  const toolButtonHeight = isMd ? 64 : 56;
  const boardPadGap = isMd ? 16 : 12; // gap between board card and keypad
  const padToolsGap = isMd ? 12 : 8; // gap between keypad and tools row
  const shortcutsHintHeight = isMd ? 29 : 0; // keyboard-shortcuts hint line (+ its gap), md only
  const contentTopPad = isMd ? 16 : 12;
  const contentBottomPad = theme.spacing.md;
  // Compute a base cell size that fits the viewport (both axes) at scale=1.0, then apply Make-style scaling.
  // Board outer size = 9*cell + boardChrome. Card outer size = board outer size + boardCardChrome.
  // Important: avoid `floor()` so the board can fill the available width exactly (prevents a ring gap around the grid).
  const rawCellFromViewport = (contentMaxWidth - boardCardChrome - boardChrome) / 9;
  // Vertical budget: everything except the board card itself.
  const availableBoardOuter =
    height -
    headerHeight -
    contentTopPad -
    contentBottomPad -
    boardPadGap -
    padKeyHeight -
    padToolsGap -
    toolButtonHeight -
    shortcutsHintHeight;
  const rawCellFromHeight = (availableBoardOuter - boardCardChrome - boardChrome) / 9;
  const baseCellFromViewport = Math.max(20, Math.min(96, Math.min(rawCellFromViewport, rawCellFromHeight)));
  const stackBaseWidth = 9 * baseCellFromViewport + boardChrome + boardCardChrome;
  const stackBaseHeight =
    9 * baseCellFromViewport + boardChrome + boardCardChrome + boardPadGap + padKeyHeight + padToolsGap + toolButtonHeight + shortcutsHintHeight;
  const desiredScale = (sizing?.gridSizePct ?? UI_SIZING_LIMITS.gridSizePct.default) / 100;
  const availableStackHeight = Math.max(0, height - headerHeight - contentTopPad - contentBottomPad);
  // Cap the user's grid-size scale so the scaled stack still fits both axes (no scrolling).
  const maxScaleToFit = Math.min(
    stackBaseWidth > 0 ? contentMaxWidth / stackBaseWidth : 1,
    stackBaseHeight > 0 ? availableStackHeight / stackBaseHeight : 1,
  );
  const effectiveScale = Math.min(desiredScale, maxScaleToFit);
  // Header content should not exceed the effective game area width (grid stack after scaling).
  const headerContentMaxWidth = Math.max(0, Math.floor(stackBaseWidth * effectiveScale));

  const menuHoverBg = resolvedThemeType === 'light' ? 'rgba(15,23,42,0.05)' : 'rgba(255,255,255,0.08)';
  // Behind-card fill to reduce board bleed-through between stacked menu cards (Make's menu sits on a strong blurred scrim).
  const menuUnderlayBg = resolvedThemeType === 'light' ? 'rgba(15,23,42,0.10)' : 'rgba(0,0,0,0.35)';
  const menuHoverBgSoft = resolvedThemeType === 'light' ? 'rgba(15,23,42,0.035)' : 'rgba(255,255,255,0.05)';


  // Reset transient run UI and deal the daily again — used by the end-of-run card in both
  // endings (primary "Restart" after a loss, quiet option after a win).
  const restartDailyRun = () => {
    setLockedDigit(null);
    setLockMode(false);
    setHintCandidates(null);
    setHintLogic(null);
    setEscalateStep(0);
    setAutoResumeNeeded(false);
    const key = usePlayerStore.getState().dailyDateKey;
    if (key) void usePlayerStore.getState().loadDaily(key);
    else void usePlayerStore.getState().loadTodayDaily();
  };

  // Deal a fresh free-play board at this run's difficulty and flip the nav layer to the
  // classic game surface — "New Puzzle" on a daily's end-of-run card. newPuzzle already
  // clears the daily state in the store; onStartFreePlay keeps the screen prop honest.
  const startNewFreePlayRun = () => {
    setLockedDigit(null);
    setLockMode(false);
    setHintCandidates(null);
    setHintLogic(null);
    setEscalateStep(0);
    setAutoResumeNeeded(false);
    newPuzzle(difficulty, { variantId: variant, subVariantId: subVariantIdForVariant(variant) });
    onStartFreePlay();
  };

  return (
    <MakeScreen scroll={false} style={{ padding: 0 }}>
      {/* Win / Lose modals (Make parity): show a blocking overlay when the run ends. */}
      {isComplete || isFailed ? (
        <Pressable
          ref={terminalOverlayRef}
          accessibilityRole="none"
          accessibilityViewIsModal
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            // Cover the header too: it must not stay interactive behind the terminal overlay
            // (its menu button would otherwise toggle an invisible panel underneath).
            top: 0,
            bottom: 0,
            zIndex: 90,
            backgroundColor: 'rgba(0,0,0,0.78)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 16,
            ...(Platform.OS === 'web' ? ({ backdropFilter: 'blur(18px)' } as unknown as object) : null),
          }}
        >
          {Platform.OS !== 'web' ? <BlurView intensity={24} tint="dark" style={{ position: 'absolute', inset: 0 }} /> : null}
          {/* The win card carries more than the old placeholder did (stats, streak, share block), so
              it scrolls rather than being clipped on short viewports. */}
          <ScrollView
            style={{ width: '100%', maxHeight: Math.max(240, height - 32) }}
            contentContainerStyle={{ alignItems: 'center', justifyContent: 'center', flexGrow: 1 }}
          >
            <View style={{ width: '100%', maxWidth: 460, alignSelf: 'center' }}>
            <MakeCard
              style={{
                borderRadius: 20,
                padding: isMd ? 24 : 18,
                // Winning takes the warm accent the theme reserves for celebration; losing keeps the
                // destructive red. The two endings must never be mistakable for each other.
                // (accentWarm is a 6-digit hex in every theme, so the alpha suffix is safe.)
                borderColor: isComplete ? `${makeTheme.accentWarm}66` : makeTheme.destructive.border,
              }}
            >
              <View style={{ alignItems: 'center', gap: 14 }}>
                {/* Hero: badge, verdict, context chip. */}
                <View style={{ alignItems: 'center', gap: 8 }}>
                  {isComplete ? (
                    <CelebrationBadge size={isMd ? 44 : 38} color={makeTheme.accentWarm} timings={winTimings} />
                  ) : (
                    <View
                      style={{
                        width: isMd ? 79 : 68,
                        height: isMd ? 79 : 68,
                        borderRadius: 999,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: makeTheme.destructive.background,
                        borderWidth: 1,
                        borderColor: makeTheme.destructive.border,
                      }}
                    >
                      <AlertTriangle width={isMd ? 38 : 32} height={isMd ? 38 : 32} color={makeTheme.board.errorDigit} />
                    </View>
                  )}
                  <MakeText
                    weight="bold"
                    style={{
                      fontSize: isMd ? 28 : 23,
                      textAlign: 'center',
                      color: isComplete ? makeTheme.accentWarm : makeTheme.text.primary,
                    }}
                  >
                    {isComplete ? 'Puzzle Complete!' : 'Game Over'}
                  </MakeText>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingHorizontal: 12,
                      paddingVertical: 5,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: makeTheme.card.border,
                      backgroundColor: makeTheme.input.background,
                    }}
                  >
                    <MakeText tone="secondary" style={{ fontSize: 12, textAlign: 'center' }}>
                      {zenModeEnabled ? headerTitle : `${headerTitle} · ${difficultyLabel}`}
                    </MakeText>
                  </View>
                  {isFailed ? (
                    <MakeText tone="secondary" style={{ fontSize: 13, textAlign: 'center' }}>
                      You ran out of lives.
                    </MakeText>
                  ) : null}
                </View>

                {zenModeEnabled ? (
                  <MakeText tone="muted" style={{ fontSize: 12, textAlign: 'center', fontVariant: ['tabular-nums'] }}>
                    Mistakes: {mistakes} • Hints: {hintsUsedCount} • Time: {timeLabel}
                  </MakeText>
                ) : (
                  <View style={{ flexDirection: 'row', width: '100%', gap: 8 }}>
                    <ResultStatTile
                      theme={makeTheme}
                      icon={<Clock width={15} height={15} color={makeTheme.text.muted} />}
                      label="Time"
                      value={timeLabel}
                      valueColor={makeTheme.text.primary}
                      accessibilityLabel={`Time: ${timeLabel}`}
                    />
                    <ResultStatTile
                      theme={makeTheme}
                      icon={<CircleX width={15} height={15} color={makeTheme.text.muted} />}
                      label="Mistakes"
                      value={String(mistakes)}
                      valueColor={mistakes > 0 ? makeTheme.board.errorDigit : makeTheme.text.primary}
                      accessibilityLabel={`Mistakes: ${mistakes}`}
                    />
                    <ResultStatTile
                      theme={makeTheme}
                      icon={<Lightbulb width={15} height={15} color={makeTheme.text.muted} />}
                      label="Hints"
                      value={String(hintsUsedCount)}
                      valueColor={makeTheme.text.primary}
                      accessibilityLabel={`Hints used: ${hintsUsedCount}`}
                    />
                  </View>
                )}

                {/* Streak is only shown once it has been read back from the stored completion index,
                    and only for today's daily — archive replays do not count towards it. */}
                {isComplete && dailyStreak != null && dailyStreak.dateKey === dailyDateKey && dailyStreak.value > 0 ? (
                  <View
                    accessible
                    accessibilityLabel={`Daily streak: ${dailyStreak.value} ${dailyStreak.value === 1 ? 'day' : 'days'}`}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 14,
                      paddingVertical: 7,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: `${makeTheme.accentWarm}66`,
                      backgroundColor: `${makeTheme.accentWarm}1A`,
                    }}
                  >
                    <Flame width={14} height={14} color={makeTheme.accentWarm} />
                    <MakeText weight="semibold" style={{ fontSize: 12, color: makeTheme.accentWarm }}>
                      {dailyStreak.value === 1 ? '1 day streak' : `${dailyStreak.value} day streak`}
                    </MakeText>
                  </View>
                ) : null}

                {/* Ranked-submission status. The 'queued' line is the fix for the silent-failure
                    gap: a score that has not reached the leaderboard must say so. */}
                {isComplete && dailySubmitOutcome === 'queued' ? (
                  <MakeText
                    tone="secondary"
                    accessibilityLiveRegion="polite"
                    style={{ fontSize: 12, textAlign: 'center', lineHeight: 17 }}
                  >
                    Your score is saved on this device and hasn’t reached the leaderboard yet.
                    It will be submitted automatically next time the game connects.
                  </MakeText>
                ) : null}

                {/* Achievements this run earned, grouped in one section with each badge's
                    plain-English deed. Static — the unlock is information, not decoration,
                    so it renders identically under reduced motion. */}
                {isComplete && unlockedNow.length > 0 ? (
                  <View
                    style={{
                      width: '100%',
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: makeTheme.card.border,
                      backgroundColor: makeTheme.input.background,
                      padding: 12,
                      gap: 10,
                    }}
                  >
                    <MakeText
                      tone="muted"
                      style={{ fontSize: 10, letterSpacing: 1, textTransform: 'uppercase', textAlign: 'center' }}
                    >
                      {unlockedNow.length === 1 ? 'Achievement unlocked' : `${unlockedNow.length} achievements unlocked`}
                    </MakeText>
                    {unlockedNow.map((u) => (
                      <View
                        key={u.id}
                        accessible
                        accessibilityLabel={`Achievement unlocked: ${u.name}. ${u.earnedText}`}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
                      >
                        <View
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: 999,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: `${makeTheme.accentWarm}1F`,
                          }}
                        >
                          <Trophy width={14} height={14} color={makeTheme.accentWarm} />
                        </View>
                        <View style={{ flex: 1, gap: 1 }}>
                          <MakeText weight="semibold" style={{ fontSize: 13, color: makeTheme.text.primary }}>
                            {u.name}
                          </MakeText>
                          {u.earnedText ? (
                            <MakeText tone="muted" style={{ fontSize: 11, lineHeight: 15 }}>
                              {u.earnedText}
                            </MakeText>
                          ) : null}
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}

                <View style={{ width: '100%', gap: 10, marginTop: 2 }}>
                  <Divider color={makeTheme.card.border} />
                  {gameType === 'classic' ? (
                    <MakeButton
                      title={isFailed ? 'Try Again' : 'New Puzzle'}
                      accessibilityLabel={isFailed ? 'Try Again' : 'New Puzzle'}
                      onPress={() => {
                        setLockedDigit(null);
                        setLockMode(false);
                        setHintCandidates(null);
                        setHintLogic(null);
                        setEscalateStep(0);
                        // The new run starts running: never leave a stale "Welcome Back" overlay armed over it.
                        setAutoResumeNeeded(false);
                        // Stay on the variant being played: "New Puzzle" in a Sudoku X run must
                        // deal another Sudoku X board, not quietly drop back to classic.
                        newPuzzle(difficulty, { variantId: variant, subVariantId: subVariantIdForVariant(variant) });
                      }}
                      elevation="flat"
                      radius={12}
                      contentStyle={{ height: 44, paddingVertical: 0, paddingHorizontal: 18 }}
                    />
                  ) : isComplete ? (
                    // A finished daily is done for the day: keep-playing is the main action,
                    // and it deals a fresh free-play board rather than replaying today's puzzle.
                    <MakeButton
                      title="New Puzzle"
                      accessibilityLabel="New Puzzle"
                      onPress={startNewFreePlayRun}
                      elevation="flat"
                      radius={12}
                      contentStyle={{ height: 44, paddingVertical: 0, paddingHorizontal: 18 }}
                    />
                  ) : (
                    // A failed daily: retrying today's puzzle is the main action.
                    <MakeButton
                      title="Restart"
                      accessibilityLabel="Restart"
                      onPress={restartDailyRun}
                      elevation="flat"
                      radius={12}
                      contentStyle={{ height: 44, paddingVertical: 0, paddingHorizontal: 18 }}
                    />
                  )}

                  {gameType === 'classic' ? (
                    <MakeButton
                      title="Exit to Menu"
                      accessibilityLabel="Exit to Menu"
                      variant="ghost"
                      elevation="flat"
                      radius={12}
                      onPress={() => onExitToMenu()}
                      contentStyle={{ height: 44, paddingVertical: 0, paddingHorizontal: 18 }}
                    />
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {isComplete ? (
                        <MakeButton
                          title="Restart"
                          accessibilityLabel="Restart"
                          variant="ghost"
                          elevation="flat"
                          radius={12}
                          onPress={restartDailyRun}
                          style={{ flex: 1 }}
                          contentStyle={{ height: 44, paddingVertical: 0, paddingHorizontal: 12 }}
                        />
                      ) : (
                        <MakeButton
                          title="New Puzzle"
                          accessibilityLabel="New Puzzle"
                          variant="ghost"
                          elevation="flat"
                          radius={12}
                          onPress={startNewFreePlayRun}
                          style={{ flex: 1 }}
                          contentStyle={{ height: 44, paddingVertical: 0, paddingHorizontal: 12 }}
                        />
                      )}
                      <MakeButton
                        title="Exit to Menu"
                        accessibilityLabel="Exit to Menu"
                        variant="ghost"
                        elevation="flat"
                        radius={12}
                        onPress={() => onExitToMenu()}
                        style={{ flex: 1 }}
                        contentStyle={{ height: 44, paddingVertical: 0, paddingHorizontal: 12 }}
                      />
                    </View>
                  )}
                </View>

                {/* Share is an aside, not an action: a compact copy pill under the buttons. */}
                {shareText ? (
                  <View style={{ width: '100%', gap: 6, alignItems: 'center' }}>
                    {Platform.OS === 'web' ? (
                      <MakeButton
                        title={shareCopyState === 'copied' ? 'Copied' : shareCopyState === 'failed' ? 'Copy blocked' : 'Share result'}
                        accessibilityLabel={
                          shareCopyState === 'copied'
                            ? 'Result copied'
                            : shareCopyState === 'failed'
                              ? 'Copy blocked, select the text below'
                              : 'Share result'
                        }
                        variant="secondary"
                        elevation="flat"
                        radius={999}
                        onPress={onSharePress}
                        contentGap={6}
                        leftIcon={
                          shareCopyState === 'copied' ? (
                            <Check width={14} height={14} color={makeTheme.accentWarm} />
                          ) : (
                            <Copy width={14} height={14} color={makeTheme.text.secondary} />
                          )
                        }
                        titleStyle={{ fontSize: 12 }}
                        contentStyle={{ height: 32, paddingVertical: 0, paddingHorizontal: 14, borderColor: makeTheme.card.border }}
                      />
                    ) : null}
                    {/* Off the web there is no clipboard to write to, and a blocked copy needs a
                        manual route: show the block itself so it can be selected. */}
                    {Platform.OS !== 'web' || shareCopyState === 'failed' ? (
                      <MakeText selectable tone="secondary" style={{ fontSize: 12, lineHeight: 18, textAlign: 'center' }}>
                        {shareText}
                      </MakeText>
                    ) : null}
                    <MakeText tone="muted" style={{ fontSize: 10, textAlign: 'center', lineHeight: 14 }}>
                      Spoiler-free: no digits, just how much of each block you filled in yourself.
                    </MakeText>
                  </View>
                ) : null}
              </View>
            </MakeCard>
            </View>
          </ScrollView>
        </Pressable>
      ) : null}

      {/* Header (fixed) */}
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, zIndex: 40 }}>
        <View style={{ backgroundColor: makeTheme.card.background, borderBottomWidth: 1, borderBottomColor: makeTheme.card.border }}>
          <BlurView intensity={18} tint="dark" style={{ position: 'absolute', inset: 0 }} />
          <View style={{ height: headerHeight, paddingHorizontal: isMd ? 24 : 12, justifyContent: 'center' }}>
            <View style={{ maxWidth: headerContentMaxWidth, alignSelf: 'center', width: '100%' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: isMd ? 16 : 10 }}>
                {/* Left: menu + title/subtitle (subtitle hidden in Zen Mode) */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: isMd ? 16 : 8, flexShrink: 1, minWidth: 0 }}>
                  <Pressable
                    accessibilityRole="button"
                    // Show "Resume" only when the in-game menu panel is open.
                    // When the app auto-pauses due to backgrounding/visibility, we still show "Menu" to avoid the
                    // header icon appearing to "flip" unexpectedly while the player is actively playing.
                    accessibilityLabel={menuOpen ? 'Resume' : 'Menu'}
                    onPress={() => (menuOpen ? closeMenu() : openMenu())}
                    style={(state) => ({
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      alignItems: 'center',
                      justifyContent: 'center',
                          backgroundColor:
                            Platform.OS === 'web' && 'hovered' in state && (state as unknown as { hovered?: boolean }).hovered
                              ? makeTheme.card.background
                              : 'transparent',
                      opacity: state.pressed ? 0.85 : 1,
                      ...(Platform.OS === 'web'
                        ? ({
                            transition: 'background-color 200ms ease, opacity 150ms ease',
                          } as unknown as object)
                        : null),
                    })}
                  >
                    {menuOpen ? (
                      <Play width={isMd ? 24 : 20} height={isMd ? 24 : 20} color={makeTheme.text.primary} />
                    ) : (
                      <Menu width={isMd ? 24 : 20} height={isMd ? 24 : 20} color={makeTheme.text.primary} />
                    )}
                  </Pressable>

                  {/* Title + one-line subtitle (difficulty · date for daily; difficulty only for free play) */}
                  <View style={{ flexShrink: 1 }}>
                    <MakeText weight="semibold" numberOfLines={1} style={{ fontSize: isMd ? 16 : 14 }}>
                      {headerTitle}
                    </MakeText>
                    {zenModeEnabled ? null : (
                      <MakeText tone="muted" numberOfLines={1} style={{ fontSize: 12 }}>
                        {headerSubtitle}
                      </MakeText>
                    )}
                  </View>
                </View>

                {/* Right: hearts (finite lives) or mistakes count (unlimited lives), above the timer */}
                {zenModeEnabled ? null : (
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    {livesInfinite ? (
                      <View
                        accessible
                        accessibilityLabel={`Mistakes: ${mistakes}`}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                      >
                        <AlertTriangle
                          width={isMd ? 16 : 14}
                          height={isMd ? 16 : 14}
                          color={mistakes > 0 ? makeTheme.board.errorDigit : makeTheme.text.muted}
                        />
                        <MakeText
                          weight="semibold"
                          style={{
                            fontSize: isMd ? 14 : 13,
                            fontVariant: ['tabular-nums'],
                            color: mistakes > 0 ? makeTheme.board.errorDigit : makeTheme.text.secondary,
                          }}
                        >
                          {mistakes}
                        </MakeText>
                      </View>
                    ) : (
                      <View
                        accessible
                        accessibilityLabel={`Lives: ${livesRemaining} of ${livesLimit} remaining`}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}
                      >
                        {Array.from({ length: livesLimit }).map((_, i) => {
                          const lost = i >= livesRemaining;
                          return (
                            <View key={String(i)} style={{ opacity: lost ? 0.35 : 1 }}>
                              <Heart
                                width={isMd ? 16 : 14}
                                height={isMd ? 16 : 14}
                                color={lost ? makeTheme.text.muted : makeTheme.accentWarm}
                                fill={lost ? 'none' : makeTheme.accentWarm}
                              />
                            </View>
                          );
                        })}
                      </View>
                    )}

                    <View accessible accessibilityLabel={`Time: ${timeLabel}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Clock width={isMd ? 16 : 14} height={isMd ? 16 : 14} color={makeTheme.text.muted} />
                      <MakeText
                        weight="semibold"
                        style={{ fontSize: isMd ? 16 : 14, color: makeTheme.accent, fontVariant: ['tabular-nums'] }}
                      >
                        {timeLabel}
                      </MakeText>
                    </View>
                  </View>
                )}
              </View>
            </View>
          </View>
        </View>
      </View>

      {/* Overlay when menu open */}
      {menuOpen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          onPress={closeMenu}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: headerHeight,
            bottom: 0,
            zIndex: 20,
          }}
        >
          {/* Make parity: strong dim + blur backdrop so the game doesn't bleed through menu gaps */}
          <View style={{ position: 'absolute', inset: 0 }}>
            {Platform.OS !== 'web' ? <BlurView intensity={32} tint="dark" style={{ position: 'absolute', inset: 0 }} /> : null}
            <View
              style={{
                position: 'absolute',
                inset: 0,
                backgroundColor: 'rgba(0,0,0,0.78)',
                ...(Platform.OS === 'web' ? ({ backdropFilter: 'blur(18px)' } as unknown as object) : null),
              }}
            />
          </View>
        </Pressable>
      ) : null}

      {/* Logic hint overlay (Make: Logic) */}
      {hintLogic ? (
        <Pressable
          ref={logicHintRef}
          accessibilityRole="button"
          accessibilityLabel="Close logic hint"
          onPress={() => setHintLogic(null)}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.60)',
            zIndex: 70,
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <Pressable accessibilityRole="none" onPress={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 420, alignSelf: 'center' }}>
            <MakeCard style={{ borderRadius: 16 }}>
              <View style={{ padding: 16, gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Lightbulb width={16} height={16} color={makeTheme.accent} />
                  <MakeText tone="muted" style={{ fontSize: 12 }}>
                    {hintLogic.tag ?? (hintLogic.taught ? 'Logic hint · technique' : 'Logic hint')}
                  </MakeText>
                </View>
                <MakeText weight="bold" style={{ fontSize: 18 }}>
                  {hintLogic.title}
                </MakeText>
                <MakeText tone="secondary" style={{ fontSize: 13, lineHeight: 18 }}>
                  {hintLogic.body}
                </MakeText>
                {hintLogic.footer ? (
                  <MakeText tone="muted" style={{ fontSize: 12, lineHeight: 16 }}>
                    {hintLogic.footer}
                  </MakeText>
                ) : null}
                <MakeButton title="Got it" accessibilityLabel="Got it" onPress={() => setHintLogic(null)} elevation="flat" contentStyle={{ height: 40 }} />
              </View>
            </MakeCard>
          </Pressable>
        </Pressable>
      ) : null}

      <GridCustomizerModal
        open={gridCustomizerOpen}
        onClose={() => setGridCustomizerOpen(false)}
        settings={settings ?? { schemaVersion: 1, kind: 'sudoku_settings', updatedAtMs: 0, updatedByDeviceId: deviceId, extra: {} }}
        deviceId={deviceId}
      />

      {/* Slide-down menu (simplified first pass) */}
      <Animated.View
        ref={menuPanelRef}
        pointerEvents={menuInert ? 'none' : 'auto'}
        accessibilityElementsHidden={menuInert}
        importantForAccessibility={menuInert ? 'no-hide-descendants' : 'auto'}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          zIndex: 30,
          transform: [{ translateY: menuTranslateY }],
          // Web: visibility:hidden also removes the panel's controls from the tab order, while
          // keeping layout (the panel must still measure its own height).
          ...(Platform.OS === 'web' ? ({ visibility: menuInert ? 'hidden' : 'visible' } as unknown as object) : null),
        }}
      >
        {/* Important: keep this container transparent.
            The menu UI itself (buttons/cards) already renders its own glass background.
            A solid full-width background here creates the "purple slab + sharp line" artifact. */}
        <View
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            if (typeof h === 'number' && Number.isFinite(h) && h > 0) setMenuPanelHeight(Math.ceil(h));
          }}
        >
          <ScrollView
            style={{ maxHeight: maxMenuHeight }}
            contentContainerStyle={{ paddingHorizontal: isMd ? 24 : 16, paddingVertical: isMd ? 24 : 16 }}
          >
            <View style={{ width: '100%', maxWidth: menuMaxWidth, alignSelf: 'center' }}>
              {/* Underlay fills the gaps between cards so the board doesn't show through the menu stack. */}
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: 0,
                  bottom: 0,
                  borderRadius: 18,
                  backgroundColor: menuUnderlayBg,
                }}
              />
              <View style={{ gap: 12 }}>
              {/* Run summary: keeps time/mistakes/hints reachable now that the header is compact. */}
              {zenModeEnabled ? null : (
                <MakeCard style={{ borderRadius: 12 }}>
                  <View style={{ paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row' }}>
                    <View accessible accessibilityLabel={`Time: ${timeLabel}`} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
                      <MakeText tone="muted" style={{ fontSize: 12 }}>
                        Time
                      </MakeText>
                      <MakeText weight="semibold" style={{ fontSize: 16, color: makeTheme.accent, fontVariant: ['tabular-nums'] }}>
                        {timeLabel}
                      </MakeText>
                    </View>
                    <View accessible accessibilityLabel={`Mistakes: ${mistakes}`} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
                      <MakeText tone="muted" style={{ fontSize: 12 }}>
                        Mistakes
                      </MakeText>
                      <MakeText
                        weight="semibold"
                        style={{
                          fontSize: 16,
                          color: mistakes > 0 ? makeTheme.board.errorDigit : makeTheme.text.primary,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {mistakes}
                      </MakeText>
                    </View>
                    <View accessible accessibilityLabel={`Hints used: ${hintsUsedCount}`} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
                      <MakeText tone="muted" style={{ fontSize: 12 }}>
                        Hints
                      </MakeText>
                      <MakeText weight="semibold" style={{ fontSize: 16, fontVariant: ['tabular-nums'] }}>
                        {hintsUsedCount}
                      </MakeText>
                    </View>
                  </View>
                </MakeCard>
              )}

              {/* Action buttons */}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <MakeButton
                  accessibilityLabel="Resume"
                  title={isMd ? 'Resume' : ''}
                  onPress={closeMenu}
                  style={{ flex: 1 }}
                  leftIcon={<Play width={18} height={18} color={makeTheme.button.textOnPrimary} />}
                  contentStyle={{ height: 44 }}
                />
                <MakeButton
                  accessibilityLabel="Restart"
                  title={isMd ? 'Restart' : ''}
                  variant="secondary"
                  onPress={() => {
                    // Make parity: restarting clears transient input modes / hint UI.
                    setLockedDigit(null);
                    setLockMode(false);
                    setHintCandidates(null);
                    setHintLogic(null);
                    setEscalateStep(0);
                    setAutoResumeNeeded(false);
                    if (gameType === 'daily') {
                      const key = usePlayerStore.getState().dailyDateKey;
                      if (key) void usePlayerStore.getState().loadDaily(key);
                      else void usePlayerStore.getState().loadTodayDaily();
                    } else {
                      usePlayerStore
                        .getState()
                        .newPuzzle(difficulty, { variantId: variant, subVariantId: subVariantIdForVariant(variant) });
                    }
                    closeMenu();
                  }}
                  style={{ flex: 1 }}
                  leftIcon={<RotateCcw width={18} height={18} color={makeTheme.text.primary} />}
                  contentStyle={{ height: 44 }}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Exit"
                  onPress={() => {
                    // Exit must leave the run paused (openMenu already paused it): do NOT go
                    // through closeMenu(), which resumes the timer and would count menu/away
                    // time as play time.
                    setMenuOpen(false);
                    onExitToMenu();
                  }}
                  style={(state) => ({
                    flex: 1,
                    height: 44,
                    borderRadius: 16,
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexDirection: 'row',
                    gap: 10,
                    backgroundColor: makeTheme.destructive.background,
                    borderWidth: 1,
                    borderColor: makeTheme.destructive.border,
                    opacity: state.pressed ? 0.92 : 1,
                    ...(Platform.OS === 'web'
                      ? ({
                          transition: 'opacity 150ms ease',
                        } as unknown as object)
                      : null),
                  })}
                >
                  <LogOut width={18} height={18} color={makeTheme.destructive.text} />
                  {isMd ? (
                    <MakeText weight="semibold" style={{ color: makeTheme.destructive.text }}>
                      Exit
                    </MakeText>
                  ) : null}
                </Pressable>
              </View>

              {/* Rules: the variant's rule is always one tap away, not only a first-play card. */}
              <MakeCard style={{ borderRadius: 12 }}>
                <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <BookOpen width={20} height={20} color={makeTheme.accent} />
                    <MakeText>{`Rules — ${variantLabel}`}</MakeText>
                  </View>
                  <MakeText tone="secondary" style={{ fontSize: 13, lineHeight: 18 }}>
                    {CLASSIC_RULE_LINE}
                  </MakeText>
                  {variantExtraRule ? (
                    <MakeText tone="secondary" style={{ fontSize: 13, lineHeight: 18 }}>
                      {variantExtraRule}
                    </MakeText>
                  ) : null}
                </View>
              </MakeCard>

              {/* Collapsible sections */}
              <MakeCard style={{ borderRadius: 12 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Gameplay Assists"
                onPress={() => setGameplayExpanded((v) => !v)}
                style={(state) => ({
                  paddingHorizontal: 16,
                  paddingVertical: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                          backgroundColor:
                            Platform.OS === 'web' && 'hovered' in state && (state as unknown as { hovered?: boolean }).hovered ? menuHoverBg : 'transparent',
                })}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Gamepad2 width={20} height={20} color={makeTheme.accent} />
                  <MakeText>Gameplay Assists</MakeText>
                </View>
                {gameplayExpanded ? <ChevronUp width={20} height={20} color={makeTheme.text.muted} /> : <ChevronDown width={20} height={20} color={makeTheme.text.muted} />}
              </Pressable>
              {gameplayExpanded ? (
                <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 10 }}>
                  <Divider color={makeTheme.card.border} />
                  {!settings || !toggles || !gameplay ? (
                    <MakeText tone="muted" style={{ fontSize: 12 }}>
                      Loading settings…
                    </MakeText>
                  ) : (
                    <View style={{ paddingTop: 12, gap: 10 }}>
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
                          <Lightbulb width={14} height={14} color={makeTheme.accent} />
                          <MakeText weight="semibold" tone="secondary">
                            Hint mode
                          </MakeText>
                          <MenuInfoHelp
                            theme={makeTheme}
                            label="Hint mode help"
                            text="Choose how Hint helps: Direct places a correct digit. Logic highlights a solvable cell. Assist shows candidates and safe numbers. Escalate steps through help levels."
                          />
                        </View>

                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {hintModeChips(gameplay.hintMode).map((chip) => (
                            <Pressable
                              key={chip.mode}
                              accessibilityRole="radio"
                              accessibilityLabel={chip.label}
                              accessibilityState={{ checked: chip.selected }}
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
                          Used right away — each adds a score penalty like any hint.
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
                              {row.label}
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
            </MakeCard>

              <MakeCard style={{ borderRadius: 12 }}>
                <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Maximize2 width={20} height={20} color={makeTheme.accent} />
                    <MakeText>Grid Customization</MakeText>
                  </View>
                  <MakeText tone="secondary" style={{ fontSize: 13 }}>
                    Adjust grid size, digit size, note size, and highlight settings with a full-screen preview.
                  </MakeText>
                  <MakeButton
                    accessibilityLabel="Customize Grid"
                    title="Customize Grid"
                    onPress={() => setGridCustomizerOpen(true)}
                    elevation="flat"
                    leftIcon={<Maximize2 width={18} height={18} color={makeTheme.button.textOnPrimary} />}
                    contentStyle={{ height: 44 }}
                  />
                </View>
              </MakeCard>
              </View>
            </View>
          </ScrollView>
        </View>
      </Animated.View>

      {/* Content (scrolls; header stays fixed) */}
      <View style={{ flex: 1, paddingTop: headerHeight }}>
        {/* Auto-Resume Overlay (latest Make): masks the puzzle after background/visibility auto-pause */}
        {autoResumeNeeded ? (
          <Pressable
            ref={autoResumeOverlayRef}
            accessibilityRole="none"
            accessibilityViewIsModal
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              bottom: 0,
              zIndex: 80,
              // Board must be hidden while paused: same dim + blur treatment as the manual pause menu.
              backgroundColor: 'rgba(0,0,0,0.78)',
              justifyContent: 'center',
              alignItems: 'center',
              padding: 16,
              ...(Platform.OS === 'web' ? ({ backdropFilter: 'blur(18px)' } as unknown as object) : null),
            }}
          >
            {Platform.OS !== 'web' ? <BlurView intensity={24} tint="dark" style={{ position: 'absolute', inset: 0 }} /> : null}

            <View style={{ width: '100%', maxWidth: 420 }}>
              <MakeCard style={{ borderRadius: 18 }}>
                <View style={{ padding: isMd ? 24 : 20, gap: 16 }}>
                  {/* Icon */}
                  <View style={{ alignItems: 'center' }}>
                    <View
                      style={{
                        width: isMd ? 80 : 64,
                        height: isMd ? 80 : 64,
                        borderRadius: 999,
                        overflow: 'hidden',
                      }}
                    >
                      <MakeButton
                        title=""
                        accessibilityLabel="Resume Game"
                        onPress={() => {
                          setAutoResumeNeeded(false);
                          resumeRun();
                        }}
                        radius={999}
                        elevation="flat"
                        leftIcon={<Play width={isMd ? 40 : 32} height={isMd ? 40 : 32} color={makeTheme.button.textOnPrimary} />}
                        contentStyle={{
                          width: isMd ? 80 : 64,
                          height: isMd ? 80 : 64,
                          paddingHorizontal: 0,
                          paddingVertical: 0,
                        }}
                      />
                    </View>
                  </View>

                  {/* Title */}
                  <View style={{ alignItems: 'center', gap: 6 }}>
                    <MakeText weight="bold" style={{ fontSize: isMd ? 28 : 22, textAlign: 'center' }}>
                      Welcome Back!
                    </MakeText>
                    <MakeText tone="secondary" style={{ fontSize: 14, textAlign: 'center' }}>
                      Your game was paused while you were away
                    </MakeText>
                  </View>

                  {/* Stats Summary */}
                  <MakeCard style={{ borderRadius: 12 }}>
                    <View style={{ padding: 12, gap: 10 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <MakeText tone="secondary" style={{ fontSize: 13 }}>
                          Game Type
                        </MakeText>
                        <MakeText style={{ fontSize: 13 }}>
                          {gameType === 'daily' ? 'Daily Challenge' : variantLabel}
                        </MakeText>
                      </View>
                      {zenModeEnabled ? null : (
                        <>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <MakeText tone="secondary" style={{ fontSize: 13 }}>
                              Difficulty
                            </MakeText>
                            <MakeText weight="semibold" style={{ fontSize: 13 }}>
                              {difficultyLabel}
                            </MakeText>
                          </View>
                          <View style={{ height: 1, backgroundColor: makeTheme.card.border, opacity: 0.8 }} />
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <MakeText tone="secondary" style={{ fontSize: 13 }}>
                              Time Elapsed
                            </MakeText>
                            <MakeText style={{ fontSize: 13, fontVariant: ['tabular-nums'] }}>{timeLabel}</MakeText>
                          </View>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <MakeText tone="secondary" style={{ fontSize: 13 }}>
                              Mistakes
                            </MakeText>
                            <MakeText style={{ fontSize: 13, color: mistakes > 3 ? makeTheme.board.errorDigit : makeTheme.text.primary, fontVariant: ['tabular-nums'] }}>
                              {mistakes}
                            </MakeText>
                          </View>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <MakeText tone="secondary" style={{ fontSize: 13 }}>
                              Hints Used
                            </MakeText>
                            <MakeText style={{ fontSize: 13, fontVariant: ['tabular-nums'] }}>{hintsUsedCount}</MakeText>
                          </View>
                        </>
                      )}
                    </View>
                  </MakeCard>

                  {/* Actions */}
                  <View style={{ gap: 10 }}>
                    <MakeButton
                      title="Resume Game"
                      accessibilityLabel="Resume Game"
                      onPress={() => {
                        setAutoResumeNeeded(false);
                        resumeRun();
                      }}
                      elevation="flat"
                      radius={12}
                      leftIcon={<Play width={18} height={18} color={makeTheme.button.textOnPrimary} />}
                      contentStyle={{ height: 44, paddingVertical: 0, paddingHorizontal: 18 }}
                      titleStyle={{ lineHeight: 18 }}
                    />
                    <MakeButton
                      title="Exit to Menu"
                      accessibilityLabel="Exit to Menu"
                      variant="ghost"
                      elevation="flat"
                      radius={12}
                      onPress={() => {
                        setAutoResumeNeeded(false);
                        onExitToMenu();
                      }}
                      contentStyle={{ height: 44, paddingVertical: 0, paddingHorizontal: 18 }}
                      titleStyle={{ lineHeight: 18 }}
                    />
                  </View>
                </View>
              </MakeCard>
            </View>
          </Pressable>
        ) : null}

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            paddingHorizontal: horizontalPadding,
            paddingTop: contentTopPad,
            paddingBottom: contentBottomPad,
            alignItems: 'center',
          }}
        >
          <View style={{ width: '100%', maxWidth: containerMaxWidth, gap: isMd ? 16 : 12 }}>
            {/* Victory message is now displayed as a modal overlay (see above) */}

            <View
              style={{
                width: stackBaseWidth,
                alignSelf: 'center',
                transform: [{ scale: effectiveScale }],
                ...(Platform.OS === 'web' ? ({ transformOrigin: 'top center' } as unknown as object) : null),
              }}
            >
              {/* Sudoku Board Card (Make parity): rounded-xl, p-2 (mobile) / p-3 (desktop), shadow-xl */}
              <MakeCard
                style={[
                  { borderRadius: 12, padding: isMd ? 12 : 8 },
                  Platform.select({
                    web: { boxShadow: '0 14px 36px rgba(0,0,0,0.20)' } as unknown as object,
                    ios: { shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 14, shadowOffset: { width: 0, height: 8 } },
                    android: { elevation: 8 },
                  }),
                ]}
              >
                <SudokuGrid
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
                  cellSizePx={baseCellFromViewport}
                  autoCandidatesEnabled={toggles?.autoCandidates ?? false}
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
                  onSelectCell={(i) => {
                    setHintCandidates(null);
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
                  }}
                />
              </MakeCard>
              {/* First-play variant rule card, anchored within this container (never fixed+measured). */}
              <VariantRuleCard variant={variant} />
              <View style={{ marginTop: boardPadGap }}>
                <MakeDigitPad
                  widthPx={stackBaseWidth}
                  contentPaddingPx={isMd ? 24 : 12}
                  lockMode={lockMode}
                  lockedDigit={lockedDigit}
                  highlightDigits={hintCandidates?.candidates ?? null}
                  digitCounts={React.useMemo(() => {
                    const counts = Array.from({ length: 10 }, () => 0);
                    for (const v of puzzle) {
                      if (v >= 1 && v <= 9) counts[v] = (counts[v] ?? 0) + 1;
                    }
                    return counts;
                  }, [puzzle])}
                  // Tapping the digit already in the selected cell clears that cell (the only touch
                  // clear affordance in the design), so that key must never be locked out by the
                  // "all nine placed" rule — a wrong ninth entry would otherwise trap itself.
                  selectedCellDigit={selectedIndex != null && !givensMask[selectedIndex] ? puzzle[selectedIndex] ?? null : null}
                  disabled={isComplete || (!lockMode && selectedIndex == null)}
                  onDigit={(d) => {
                    if (lockMode) {
                      setLockedDigit((prev) => (prev === d ? null : d));
                      return;
                    }
                    setHintCandidates(null);
                    inputDigitWithFeedback(d);
                  }}
                />
                {/* First-game coach tip, anchored within this container (never fixed+measured). */}
                <OnboardingCoachTip anchor="digitPad" />
              </View>

              {/* Toolbar: 4 labeled controls (Hint, Undo, Notes, Lock); active toggles are solid accent */}
              <View style={{ marginTop: padToolsGap, paddingHorizontal: isMd ? 24 : 12, gap: isMd ? 12 : 8 }}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <MakeButton
                    title=""
                    accessibilityLabel="Hint"
                    variant="secondary"
                    elevation="flat"
                    radius={6}
                    onPress={onHintPress}
                    disabled={isComplete || (hintNeedsSelectedCell && selectedIndex == null)}
                    leftIcon={
                      <View style={{ alignItems: 'center', gap: 2 }}>
                        <Lightbulb width={isMd ? 24 : 20} height={isMd ? 24 : 20} color={makeTheme.text.primary} />
                        <MakeText weight="semibold" style={{ fontSize: isMd ? 11 : 10, lineHeight: isMd ? 13 : 12, color: makeTheme.text.secondary }}>
                          Hint
                        </MakeText>
                      </View>
                    }
                    style={{ flex: 1 }}
                    contentStyle={{
                      height: toolButtonHeight,
                      paddingVertical: 0,
                      paddingHorizontal: 0,
                      borderColor: makeTheme.card.border,
                    }}
                  />
                  <MakeButton
                    title=""
                    accessibilityLabel="Undo"
                    variant="secondary"
                    elevation="flat"
                    radius={6}
                    onPress={undo}
                    disabled={!canUndo || isComplete}
                    leftIcon={
                      <View style={{ alignItems: 'center', gap: 2 }}>
                        <Undo2 width={isMd ? 24 : 20} height={isMd ? 24 : 20} color={makeTheme.text.primary} />
                        <MakeText weight="semibold" style={{ fontSize: isMd ? 11 : 10, lineHeight: isMd ? 13 : 12, color: makeTheme.text.secondary }}>
                          Undo
                        </MakeText>
                      </View>
                    }
                    style={{ flex: 1 }}
                    contentStyle={{
                      height: toolButtonHeight,
                      paddingVertical: 0,
                      paddingHorizontal: 0,
                      borderColor: makeTheme.card.border,
                    }}
                  />
                  <MakeButton
                    title=""
                    accessibilityLabel={notesMode ? 'Notes on' : 'Notes off'}
                    variant="secondary"
                    elevation="flat"
                    radius={6}
                    onPress={toggleNotesMode}
                    disabled={isComplete}
                    leftIcon={
                      <View style={{ alignItems: 'center', gap: 2 }}>
                        <Edit3
                          width={isMd ? 24 : 20}
                          height={isMd ? 24 : 20}
                          color={notesMode ? makeTheme.button.textOnPrimary : makeTheme.text.primary}
                        />
                        <MakeText
                          weight="semibold"
                          style={{
                            fontSize: isMd ? 11 : 10,
                            lineHeight: isMd ? 13 : 12,
                            color: notesMode ? makeTheme.button.textOnPrimary : makeTheme.text.secondary,
                          }}
                        >
                          Notes
                        </MakeText>
                      </View>
                    }
                    style={{ flex: 1 }}
                    contentStyle={{
                      height: toolButtonHeight,
                      paddingVertical: 0,
                      paddingHorizontal: 0,
                      borderColor: notesMode ? makeTheme.accent : makeTheme.card.border,
                      ...(notesMode ? ({ backgroundColor: makeTheme.accent } as const) : null),
                    }}
                  />
                  <MakeButton
                    title=""
                    accessibilityLabel={lockMode ? 'Lock mode on' : 'Lock mode off'}
                    variant="secondary"
                    elevation="flat"
                    radius={6}
                    disabled={isComplete}
                    onPress={() => {
                      setLockMode((v) => {
                        const next = !v;
                        if (!next) setLockedDigit(null);
                        return next;
                      });
                    }}
                    leftIcon={
                      <View style={{ alignItems: 'center', gap: 2 }}>
                        <Lock
                          width={isMd ? 24 : 20}
                          height={isMd ? 24 : 20}
                          color={lockMode ? makeTheme.button.textOnPrimary : makeTheme.text.primary}
                        />
                        <MakeText
                          weight="semibold"
                          style={{
                            fontSize: isMd ? 11 : 10,
                            lineHeight: isMd ? 13 : 12,
                            color: lockMode ? makeTheme.button.textOnPrimary : makeTheme.text.secondary,
                          }}
                        >
                          Lock
                        </MakeText>
                      </View>
                    }
                    style={{ flex: 1 }}
                    contentStyle={{
                      height: toolButtonHeight,
                      paddingVertical: 0,
                      paddingHorizontal: 0,
                      borderColor: lockMode ? makeTheme.accent : makeTheme.card.border,
                      ...(lockMode ? ({ backgroundColor: makeTheme.accent } as const) : null),
                    }}
                  />
                  {/* First-game coach tips, anchored within the toolbar row next to their targets. */}
                  <OnboardingCoachTip anchor="hint" />
                  <OnboardingCoachTip anchor="notes" />
                </View>

                {isMd ? (
                  <MakeText tone="muted" numberOfLines={1} style={{ fontSize: 12, lineHeight: 17, textAlign: 'center' }}>
                    Notes: N · Undo: U · Redo: R · Clear: Backspace/Delete · Close menu: Esc
                  </MakeText>
                ) : null}
              </View>
            </View>

            {/* Solve status placeholder (real completion UI will be ported later) */}
            {solution.length === 0 ? <MakeText tone="muted">Loading puzzle…</MakeText> : null}
          </View>
        </ScrollView>
      </View>
    </MakeScreen>
  );
}


