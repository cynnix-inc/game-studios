import React from 'react';
import { Animated, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowLeft, CheckCircle, ChevronLeft, ChevronRight, Clock, Flame, Lock, Play } from 'lucide-react-native';
import { nowUtcDateKey, type Difficulty } from '@cynnix-studios/sudoku-core';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeCard } from '../../components/make/MakeCard';
import { MakeScreen } from '../../components/make/MakeScreen';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { readCachedDaily } from '../../services/daily';
import {
  addMonths,
  buildDailyCalendarMonth,
  countMonthCompletions,
  getArchiveDateKeys,
  monthFromUtcDateKey,
  type CalendarMonth,
} from '../../services/dailyCalendarModel';
import { loadDailyByDateKey } from '../../services/daily';
import { readDailyCompletionIndex } from '../../services/dailyCompletion';
import { getSettingsToggles } from '../../services/settingsModel';
import { useSettingsStore } from '../../state/useSettingsStore';
import { derivePlayButton, resolveSelectedDateKey } from './daily/daySelectionModel';
import { computeDailyStreak } from './daily/streakModel';

/** Derive an rgba() string from a #RRGGBB theme token (keeps accents theme-driven). */
function withAlpha(hex: string, alpha: number): string {
  const digits = /^#([0-9a-fA-F]{6})$/.exec(hex)?.[1];
  if (!digits) return hex;
  const n = parseInt(digits, 16);
  return `rgba(${(n >> 16) & 0xff},${(n >> 8) & 0xff},${n & 0xff},${alpha})`;
}

export function UltimateDailyChallengesScreen({
  onBack,
  onPlayDaily,
}: {
  username: string;
  onBack: () => void;
  onPlayDaily: (dateKey: string) => void | Promise<void>;
}) {
  const { width } = useWindowDimensions();
  const isMd = width >= 768;
  const { theme: makeTheme, reducedMotion } = useMakeTheme();

  const settings = useSettingsStore((s) => s.settings);
  const toggles = settings ? getSettingsToggles(settings) : null;
  const zenModeEnabled = !!toggles?.zenMode;

  const todayKey = nowUtcDateKey(Date.now());

  // The whole archive is playable, back to the first daily ever published (owner ruling
  // 2026-08-05). Archive days play unranked and never affect the streak — enforced elsewhere.
  const availableDateKeys = React.useMemo(() => getArchiveDateKeys(todayKey), [todayKey]);
  const availableKeySet = React.useMemo(() => new Set(availableDateKeys), [availableDateKeys]);
  const [selectedMonth, setSelectedMonth] = React.useState<CalendarMonth>(() => monthFromUtcDateKey(todayKey));

  // Calendar-is-the-hero: tapping a playable day SELECTS it; the single Play button below
  // the calendar launches whatever is selected. Today is pre-selected on load (null request),
  // and any unplayable/stale request falls back to today via the model.
  const [requestedDateKey, setRequestedDateKey] = React.useState<string | null>(null);
  const selectedDateKey = resolveSelectedDateKey({ requested: requestedDateKey, todayKey, availableKeySet });

  const [completionIndex, setCompletionIndex] = React.useState<Awaited<ReturnType<typeof import('../../services/dailyCompletion').readDailyCompletionIndex>> | null>(
    null,
  );
  const [completedKeys, setCompletedKeys] = React.useState<Set<string>>(new Set());

  const [difficultyByDateKey, setDifficultyByDateKey] = React.useState<Record<string, Difficulty | undefined>>({});

  React.useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (g?.__VISUAL_TEST__ === true) return;
    let cancelled = false;
    void (async () => {
      const idx = await readDailyCompletionIndex();
      if (cancelled) return;
      setCompletionIndex(idx);
      setCompletedKeys(new Set(Object.keys(idx.byDateKey)));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Best-effort: pull difficulty from cached daily payloads (no network). This enables Make parity
  // for difficulty dots/tooltips and the selected-day difficulty pill when we have data.
  React.useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (g?.__VISUAL_TEST__ === true) return;
    let cancelled = false;
    void (async () => {
      const map: Record<string, Difficulty | undefined> = {};
      // Cache-only reads, capped: the archive reaches back to the first daily ever published,
      // so "read everything" would grow without bound as days pass. Older months get their
      // difficulty dots from the visible-cells prefetch effect when the player navigates there.
      for (const k of availableDateKeys.slice(0, 62)) {
        const cached = await readCachedDaily(k);
        if (!cached) continue;
        map[k] = cached.difficulty;
      }
      if (cancelled) return;
      setDifficultyByDateKey(map);
    })();
    return () => {
      cancelled = true;
    };
  }, [availableDateKeys]);

  // If today's difficulty isn't cached yet, fetch it (best-effort) so the UI doesn't look "missing".
  React.useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (g?.__VISUAL_TEST__ === true) return;
    if (difficultyByDateKey[todayKey]) return;
    let cancelled = false;
    void (async () => {
      const res = await loadDailyByDateKey(todayKey);
      if (cancelled) return;
      if (!res.ok) return;
      setDifficultyByDateKey((prev) => ({ ...prev, [todayKey]: res.payload.difficulty }));
    })();
    return () => {
      cancelled = true;
    };
  }, [difficultyByDateKey, todayKey]);

  // Streak = consecutive days completed on the day itself, ending today (or yesterday
  // when today hasn't been played yet). Archive replays are deliberately excluded so the
  // number matches the archive promise under the Play button ("won't affect streak").
  const currentStreak = React.useMemo(
    () => computeDailyStreak({ todayKey, byDateKey: completionIndex?.byDateKey ?? {} }),
    [completionIndex, todayKey],
  );

  // "N/31 completed" for the VIEWED month, shown under the month name.
  const monthCompletion = React.useMemo(
    () => countMonthCompletions({ month: selectedMonth, completedDateKeys: completedKeys }),
    [completedKeys, selectedMonth],
  );

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
  const monthNames = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ] as const;

  function formatTime(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }

  // Matches the difficulty badge palette on the game screen (Midnight Focus: no purple).
  function difficultyColors(difficulty: Difficulty) {
    if (difficulty === 'novice') return { bg: 'rgba(34,197,94,0.20)', border: 'rgba(34,197,94,0.30)', text: '#4ade80', dot: '#4ade80' };
    if (difficulty === 'skilled') return { bg: 'rgba(59,130,246,0.20)', border: 'rgba(59,130,246,0.30)', text: '#60a5fa', dot: '#60a5fa' };
    if (difficulty === 'advanced') return { bg: 'rgba(249,115,22,0.20)', border: 'rgba(249,115,22,0.30)', text: '#fb923c', dot: '#fb923c' };
    if (difficulty === 'expert') return { bg: 'rgba(239,68,68,0.20)', border: 'rgba(239,68,68,0.30)', text: '#f87171', dot: '#f87171' };
    if (difficulty === 'fiendish') return { bg: 'rgba(244,63,94,0.20)', border: 'rgba(244,63,94,0.30)', text: '#fb7185', dot: '#fb7185' };
    return { bg: 'rgba(190,18,60,0.20)', border: 'rgba(190,18,60,0.30)', text: '#fca5a5', dot: '#fca5a5' };
  }

  function difficultyLabel(difficulty: Difficulty): string {
    return difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
  }

  const calendar = React.useMemo(() => {
    return buildDailyCalendarMonth({
      month: selectedMonth,
      todayKey,
      availableDateKeys,
      completedDateKeys: completedKeys,
      difficultyByDateKey,
    });
  }, [availableDateKeys, completedKeys, difficultyByDateKey, selectedMonth, todayKey]);

  // Make parity: difficulty dots should show for visible days (current calendar month) even on
  // first load. Prefetch missing daily payloads in the background and update
  // `difficultyByDateKey` as results come in.
  React.useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (g?.__VISUAL_TEST__ === true) return;

    const inFlight = new Set<string>();
    let cancelled = false;

    const visibleKeys = new Set<string>();
    for (const cell of calendar.cells) {
      if (cell.kind !== 'day') continue;
      // Skip out-of-window archive days; include future locked days.
      if (cell.status === 'out_of_window') continue;
      visibleKeys.add(cell.dateKey);
    }

    const missing = [...visibleKeys].filter((k) => !difficultyByDateKey[k]);
    if (missing.length === 0) return;

    const MAX_CONCURRENCY = 3;
    const queue = missing.slice(0, 14); // bound per render; remaining will get picked up next render

    const worker = async () => {
      while (!cancelled) {
        const next = queue.shift();
        if (!next) return;
        if (inFlight.has(next)) continue;
        inFlight.add(next);
        try {
          const res = await loadDailyByDateKey(next);
          if (cancelled) return;
          if (res.ok) {
            setDifficultyByDateKey((prev) => {
              if (prev[next]) return prev;
              return { ...prev, [next]: res.payload.difficulty };
            });
          }
        } finally {
          inFlight.delete(next);
        }
      }
    };

    void Promise.allSettled(Array.from({ length: Math.min(MAX_CONCURRENCY, queue.length) }, () => worker()));

    return () => {
      cancelled = true;
    };
  }, [calendar, difficultyByDateKey]);

  // Everything the single Play button needs for the selected day.
  const selectedCompleted = completedKeys.has(selectedDateKey);
  const selectedMeta = completionIndex?.byDateKey?.[selectedDateKey] ?? null;
  const selectedDifficulty = difficultyByDateKey[selectedDateKey] ?? null;
  const playButton = derivePlayButton({ selectedDateKey, todayKey, completed: selectedCompleted });

  const selectedTimeSeconds = typeof selectedMeta?.rawTimeMs === 'number' ? Math.floor(selectedMeta.rawTimeMs / 1000) : 0;
  const selectedScore = typeof selectedMeta?.scoreMs === 'number' ? Math.round(selectedMeta.scoreMs / 1000) : 0;
  const selectedMistakes = typeof selectedMeta?.mistakesCount === 'number' ? selectedMeta.mistakesCount : 0;

  // Make: today tiles use `animate-pulse` (~3s). This is closer to an opacity pulse than a scale pulse.
  const pulseOpacity = React.useRef(new Animated.Value(1)).current;
  React.useEffect(() => {
    if (reducedMotion) return;
    // Make `animate-pulse` is an opacity pulse; keep it subtle.
    const anim = Animated.loop(Animated.sequence([
      Animated.timing(pulseOpacity, { toValue: 0.78, duration: 1500, useNativeDriver: false }),
      Animated.timing(pulseOpacity, { toValue: 1, duration: 1500, useNativeDriver: false }),
    ]));
    anim.start();
    return () => anim.stop();
  }, [pulseOpacity, reducedMotion]);

  function CountdownTimer() {
    const [timeLeft, setTimeLeft] = React.useState({ hours: 0, minutes: 0, seconds: 0 });

    React.useEffect(() => {
      const update = () => {
        const now = new Date();
        const next = new Date(now);
        // Next UTC midnight (Make uses local midnight, but our daily keys are UTC).
        next.setUTCDate(next.getUTCDate() + 1);
        next.setUTCHours(0, 0, 0, 0);
        const diff = Math.max(0, next.getTime() - now.getTime());
        const hours = Math.floor(diff / (1000 * 60 * 60));
        const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((diff % (1000 * 60)) / 1000);
        setTimeLeft({ hours, minutes, seconds });
      };
      update();
      const t = setInterval(update, 1000);
      return () => clearInterval(t);
    }, []);

    return (
      <View style={{ alignItems: 'center', gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Clock width={14} height={14} color={makeTheme.text.muted} />
          <MakeText tone="muted" style={{ fontSize: 12 }}>
            Next in
          </MakeText>
        </View>
        <MakeText tone="muted" style={{ fontSize: 12, fontVariant: ['tabular-nums'] }}>
          {timeLeft.hours}h {timeLeft.minutes}m {timeLeft.seconds}s
        </MakeText>
      </View>
    );
  }

  return (
    <MakeScreen scroll={false} style={{ paddingVertical: isMd ? 24 : 16 }}>
      {/* Make: max-w-2xl (672), px-4 (16), py-4/md:py-6 */}
      <View style={{ flex: 1, width: '100%', maxWidth: 672, alignSelf: 'center', paddingHorizontal: 16 }}>
        {/* Header — streak lives here as a compact chip (retention device: visible but small).
            flexWrap keeps the row usable down to 320px wide. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 24, flexWrap: 'wrap' }}>
          <MakeButton
            onPress={onBack}
            title=""
            accessibilityLabel="Back"
            variant="secondary"
            elevation="flat"
            radius={12}
            leftIcon={<ArrowLeft width={20} height={20} color={makeTheme.text.primary} />}
            contentStyle={{ paddingVertical: 10, paddingHorizontal: 12 }}
          />
          <View style={{ flexShrink: 1 }}>
            <MakeText accessibilityRole="header" style={{ fontSize: isMd ? 30 : 24 }} weight="bold">
              Daily Challenge
            </MakeText>
          </View>
          <View
            accessible
            accessibilityLabel={`Daily streak: ${currentStreak}`}
            style={{
              marginLeft: 'auto',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: withAlpha(makeTheme.accentWarm, 0.3),
              backgroundColor: withAlpha(makeTheme.accentWarm, 0.12),
            }}
          >
            <Flame width={14} height={14} color={makeTheme.accentWarm} />
            <MakeText weight="bold" style={{ fontSize: 14, fontVariant: ['tabular-nums'] }}>
              {currentStreak}
            </MakeText>
          </View>
        </View>

        {/* The scroll indicator overlays the centered card column on desktop web and reads as
            a stray scrollbar inside the UI (owner-reported); scrolling still works by wheel,
            touch, drag and keyboard. */}
        <ScrollView contentContainerStyle={{ paddingBottom: 16 }} style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
          {/* Calendar hero (industry convention: the calendar IS the screen; today pre-selected;
              one Play button beneath it plays the selected day). */}
          <MakeCard style={{ borderRadius: 16, overflow: 'visible' }}>
            <View style={{ padding: isMd ? 20 : 16 }}>
              {/* Month header with navigation + the viewed month's completion tally */}
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, paddingHorizontal: 4 }}>
                <MakeButton
                  title=""
                  accessibilityLabel="Previous month"
                  variant="secondary"
                  elevation="flat"
                  disabled={!calendar.canGoPrev}
                  onPress={calendar.canGoPrev ? () => setSelectedMonth((m) => addMonths(m, -1)) : undefined}
                  leftIcon={<ChevronLeft width={16} height={16} color={makeTheme.text.primary} />}
                  contentStyle={{ width: 36, height: 36, paddingVertical: 0, paddingHorizontal: 0 }}
                />

                <View style={{ alignItems: 'center', gap: 2 }}>
                  <MakeText weight="bold">
                    {monthNames[calendar.month.month - 1]} {calendar.month.year}
                  </MakeText>
                  <MakeText tone="muted" style={{ fontSize: 11, fontVariant: ['tabular-nums'] }}>
                    {monthCompletion.completedCount}/{monthCompletion.daysInMonth} completed
                  </MakeText>
                </View>

                <MakeButton
                  title=""
                  accessibilityLabel="Next month"
                  variant="secondary"
                  elevation="flat"
                  disabled={!calendar.canGoNext}
                  onPress={calendar.canGoNext ? () => setSelectedMonth((m) => addMonths(m, +1)) : undefined}
                  leftIcon={<ChevronRight width={16} height={16} color={makeTheme.text.primary} />}
                  contentStyle={{ width: 36, height: 36, paddingVertical: 0, paddingHorizontal: 0 }}
                />
              </View>

              {/* Day headers */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                {dayNames.map((d) => (
                  <View key={d} style={{ width: '14.28%', alignItems: 'center', paddingVertical: 6 }}>
                    <MakeText tone="muted" style={{ fontSize: 11 }}>
                      {d}
                    </MakeText>
                  </View>
                ))}
              </View>

              {/* Calendar grid — tapping a playable day selects it for the Play button below */}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {calendar.cells.map((cell, idx) => {
                  if (cell.kind === 'empty')
                    return <View key={`b-${idx}`} style={{ width: '14.28%', aspectRatio: 1, padding: isMd ? 3 : 2 }} />;

                  const disabled = !cell.selectable;
                  const isToday = cell.dateKey === todayKey;
                  const isSelected = cell.dateKey === selectedDateKey;
                  const completion = cell.completion;
                  const difficulty = cell.difficulty;

                  // Match Make variants: today pulses and has gradient; completed keeps card bg + green ring;
                  // the selected day gets an accent ring/border (today's gradient already reads as selected).
                  const baseBg = isToday ? 'transparent' : makeTheme.card.background;

                  return (
                    <View key={cell.dateKey} style={{ width: '14.28%', aspectRatio: 1, padding: isMd ? 3 : 2 }}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Day ${cell.day}${isToday ? ', today' : ''}${completion === 'completed' ? ', completed' : ''}${
                          cell.status === 'future' ? ', locked' : ''
                        }`}
                        accessibilityState={{ selected: isSelected }}
                        disabled={disabled}
                        onPress={() => setRequestedDateKey(cell.dateKey)}
                        style={(state) => {
                          const hovered =
                            Platform.OS === 'web' && 'hovered' in state ? Boolean((state as unknown as { hovered?: boolean }).hovered) : false;
                          const showHover = Platform.OS === 'web' && hovered && !disabled;
                          const hoverScale = 1.1;
                          const selectionRing = isSelected && !isToday;
                          const completedRing = completion === 'completed' && !isToday && !selectionRing;
                          const todayRing = isToday;
                          const ringShadow = selectionRing
                            ? `0 0 0 2px ${withAlpha(makeTheme.accent, 0.6)}`
                            : completedRing
                              ? `0 0 0 2px ${withAlpha(makeTheme.accentWarm, 0.35)}`
                              : todayRing
                                ? '0 0 0 2px rgba(255,255,255,0.20)'
                                : 'none';
                          const ringShadowHover = selectionRing
                            ? `0 0 0 3px ${withAlpha(makeTheme.accent, 0.7)}`
                            : completedRing
                              ? `0 0 0 3px ${withAlpha(makeTheme.accentWarm, 0.45)}`
                              : todayRing
                                ? '0 0 0 3px rgba(255,255,255,0.26)'
                                : ringShadow;
                          const todayShadow = isToday ? '0 12px 32px rgba(0,0,0,0.25)' : 'none';
                          const todayShadowHover = isToday ? '0 18px 44px rgba(0,0,0,0.28)' : todayShadow;
                          const bg =
                            !isToday && showHover
                              ? makeTheme.card.hoverBackground
                              : baseBg;
                          return {
                            flex: 1,
                            borderRadius: 12,
                            borderWidth: 1,
                            // Native fallback for the selection ring (boxShadow is web-only).
                            borderColor: selectionRing ? makeTheme.accent : makeTheme.card.border,
                            overflow: 'hidden',
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: bg,
                            // Locked future days stay muted but legible.
                            opacity: disabled ? 0.55 : state.pressed ? 0.92 : 1,
                            ...(Platform.OS === 'web'
                              ? ({
                                  transform: showHover ? `scale(${hoverScale})` : 'scale(1)',
                                  boxShadow: showHover ? `${ringShadowHover}${isToday ? `, ${todayShadowHover}` : ''}` : `${ringShadow}${isToday ? `, ${todayShadow}` : ''}`,
                                  transition: reducedMotion ? 'none' : 'transform 200ms ease, opacity 150ms ease, box-shadow 200ms ease, background-color 200ms ease',
                                } as unknown as object)
                              : null),
                          };
                        }}
                      >
                        {(state) => {
                          const hovered =
                            Platform.OS === 'web' && 'hovered' in state ? Boolean((state as unknown as { hovered?: boolean }).hovered) : false;
                          const showHover = Platform.OS === 'web' && hovered && !disabled;

                          return (
                            <>
                              {isToday ? (
                                <Animated.View style={{ position: 'absolute', inset: 0, opacity: pulseOpacity }}>
                                  <LinearGradient
                                    colors={showHover ? makeTheme.button.primaryGradientHover : makeTheme.button.primaryGradient}
                                    start={{ x: 0, y: 0 }}
                                    end={{ x: 1, y: 0 }}
                                    style={{ position: 'absolute', inset: 0 }}
                                  />
                                </Animated.View>
                              ) : null}

                              <MakeText
                                weight="semibold"
                                style={{ color: isToday ? makeTheme.button.textOnPrimary : makeTheme.text.primary, fontSize: 13, fontVariant: ['tabular-nums'] }}
                              >
                                {cell.day}
                              </MakeText>

                              {completion === 'completed' ? (
                                <View style={{ position: 'absolute', top: 4, right: 4 }}>
                                  <CheckCircle width={14} height={14} color={isToday ? makeTheme.button.textOnPrimary : makeTheme.accentWarm} />
                                </View>
                              ) : null}

                              {cell.status === 'future' ? (
                                <View style={{ position: 'absolute', top: 4, right: 4 }}>
                                  <Lock width={14} height={14} color={makeTheme.text.muted} />
                                </View>
                              ) : null}

                              {difficulty ? (
                                <>
                                  <View
                                    style={{
                                      position: 'absolute',
                                      bottom: 6,
                                      width: 6,
                                      height: 6,
                                      borderRadius: 999,
                                      backgroundColor: difficultyColors(difficulty).dot,
                                    }}
                                  />
                                  {showHover ? (
                                    <View
                                      pointerEvents="none"
                                      style={{
                                        position: 'absolute',
                                        bottom: -30,
                                        left: '50%',
                                        ...(Platform.OS === 'web'
                                          ? ({ transform: 'translateX(-50%)' } as unknown as object)
                                          : null),
                                        paddingHorizontal: 8,
                                        paddingVertical: 4,
                                        borderRadius: 6,
                                        borderWidth: 1,
                                        borderColor: 'rgba(255,255,255,0.20)',
                                        backgroundColor: 'rgba(0,0,0,0.90)',
                                        zIndex: 10,
                                      }}
                                    >
                                      <MakeText style={{ fontSize: 11, color: '#ffffff' }}>{difficultyLabel(difficulty)}</MakeText>
                                    </View>
                                  ) : null}
                                </>
                              ) : null}
                            </>
                          );
                        }}
                      </Pressable>
                    </View>
                  );
                })}
              </View>

              {/* Selected day + the ONE Play button */}
              <View style={{ marginTop: 16, gap: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <View style={{ flexShrink: 1 }}>
                    <MakeText tone="muted" style={{ fontSize: 11, letterSpacing: 1 }}>
                      {playButton.kicker}
                    </MakeText>
                    <MakeText weight="bold" style={{ fontSize: isMd ? 22 : 18 }}>
                      {playButton.dateLabel}
                    </MakeText>
                  </View>
                  {selectedDifficulty ? (
                    <View
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 2,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: difficultyColors(selectedDifficulty).border,
                        backgroundColor: difficultyColors(selectedDifficulty).bg,
                      }}
                    >
                      <MakeText style={{ fontSize: isMd ? 14 : 12, color: difficultyColors(selectedDifficulty).text }}>
                        {difficultyLabel(selectedDifficulty)}
                      </MakeText>
                    </View>
                  ) : null}
                </View>

                {selectedCompleted ? (
                  <View style={{ gap: 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <CheckCircle width={20} height={20} color={makeTheme.accentWarm} />
                      <MakeText weight="bold" style={{ fontSize: 16 }}>
                        Challenge Complete!
                      </MakeText>
                    </View>
                    {zenModeEnabled ? null : (
                      <MakeCard style={{ borderRadius: 12 }}>
                        <View style={{ padding: 16, flexDirection: 'row', justifyContent: 'space-between', gap: 16 }}>
                          {[
                            { label: 'Time', value: selectedTimeSeconds > 0 ? formatTime(selectedTimeSeconds) : '--' },
                            { label: 'Score', value: selectedScore > 0 ? String(selectedScore) : '--' },
                            { label: 'Mistakes', value: selectedTimeSeconds > 0 ? String(selectedMistakes) : '--' },
                          ].map((x) => (
                            <View key={x.label} style={{ alignItems: 'center', flex: 1 }}>
                              <MakeText tone="muted" style={{ fontSize: 12 }}>
                                {x.label}
                              </MakeText>
                              <MakeText style={{ fontSize: 20, fontVariant: ['tabular-nums'] }} weight="bold">
                                {x.value}
                              </MakeText>
                            </View>
                          ))}
                        </View>
                      </MakeCard>
                    )}
                  </View>
                ) : null}

                <MakeButton
                  title={playButton.title}
                  accessibilityLabel={playButton.accessibilityLabel}
                  variant={playButton.completed ? 'secondary' : 'primary'}
                  elevation={playButton.completed ? 'flat' : 'elevated'}
                  radius={12}
                  onPress={() => void onPlayDaily(selectedDateKey)}
                  leftIcon={
                    <Play
                      width={18}
                      height={18}
                      color={playButton.completed ? makeTheme.text.primary : makeTheme.button.textOnPrimary}
                    />
                  }
                  contentStyle={{ paddingVertical: 14 }}
                />

                {playButton.showCountdown ? (
                  <CountdownTimer />
                ) : (
                  // Archive honesty at the point of action — same promise the old calendar footer made.
                  <MakeText tone="muted" style={{ fontSize: 12, textAlign: 'center' }}>
                    Plays as archive (won&apos;t affect streak)
                  </MakeText>
                )}
              </View>
            </View>
          </MakeCard>
        </ScrollView>
      </View>
    </MakeScreen>
  );
}
