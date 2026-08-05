import React from 'react';
import { Animated, Platform, View } from 'react-native';

import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';

type LogoPhase = 'initial' | 'notes' | 'solving' | 'complete';

function dimForSize(size: 'sm' | 'md' | 'lg', isMd: boolean): number {
  if (size === 'sm') return isMd ? 80 : 64;
  if (size === 'lg') return isMd ? 160 : 128;
  return isMd ? 128 : 96;
}

function fontForSize(size: 'sm' | 'md' | 'lg', isMd: boolean): { cell: number; notes: number } {
  if (size === 'sm') return { cell: isMd ? 14 : 12, notes: isMd ? 7 : 6 };
  if (size === 'lg') return { cell: isMd ? 20 : 16, notes: isMd ? 10 : 8 };
  return { cell: isMd ? 18 : 14, notes: isMd ? 9 : 7 };
}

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

/**
 * Make-style animated Sudoku logo, ported to RN styles.
 * - Home screen uses `size="md"`, `animated`
 * - Fully theme-driven (Midnight Focus: teal-on-midnight); used by home + loading screens.
 */
export function SudokuLogoMark({
  size = 'md',
  animated = false,
  isMd = false,
}: {
  size?: 'sm' | 'md' | 'lg';
  animated?: boolean;
  /**
   * Pass from screen breakpoint (since RN doesn't have CSS media queries).
   */
  isMd?: boolean;
}) {
  const { theme, reducedMotion } = useMakeTheme();
  const [phase, setPhase] = React.useState<LogoPhase>(() => (animated ? 'initial' : 'complete'));
  const [visibleNotes, setVisibleNotes] = React.useState<Set<string>>(() => new Set<string>());
  const [visibleSolutions, setVisibleSolutions] = React.useState<Set<number>>(() => new Set<number>());

  React.useEffect(() => {
    const shouldAnimate = animated && !reducedMotion;
    if (!shouldAnimate) {
      setPhase('complete');
      // Show all notes and solutions immediately (Make reduced-motion behavior).
      const allNotes = new Set<string>();
      const pencilMarks: Record<number, number[]> = { 1: [3, 6, 9], 3: [2, 9], 4: [6, 9], 7: [3, 9] };
      for (const [cellIdx, marks] of Object.entries(pencilMarks)) {
        for (const m of marks) allNotes.add(`${cellIdx}-${m}`);
      }
      setVisibleNotes(allNotes);
      setVisibleSolutions(new Set<number>([1, 3, 4, 7]));
      return;
    }

    const timers: Array<ReturnType<typeof setTimeout>> = [];
    timers.push(setTimeout(() => setPhase('notes'), 500));

    const pencil = [
      { cell: 1, n: 3 },
      { cell: 3, n: 2 },
      { cell: 1, n: 6 },
      { cell: 4, n: 6 },
      { cell: 7, n: 9 },
      { cell: 3, n: 9 },
      { cell: 1, n: 9 },
      { cell: 4, n: 9 },
      { cell: 7, n: 3 },
    ];

    pencil.forEach((p, i) => {
      timers.push(
        setTimeout(() => {
          setVisibleNotes((prev) => {
            const next = new Set(prev);
            next.add(`${p.cell}-${p.n}`);
            return next;
          });
        }, 800 + i * 300),
      );
    });

    const notesEnd = 800 + pencil.length * 300 + 400;
    timers.push(setTimeout(() => setPhase('solving'), notesEnd));

    const solving = [1, 3, 4, 7] as const;
    solving.forEach((cell, i) => {
      timers.push(
        setTimeout(() => {
          setVisibleSolutions((prev) => {
            const next = new Set(prev);
            next.add(cell);
            return next;
          });
        }, notesEnd + 400 + i * 500),
      );
    });

    timers.push(setTimeout(() => setPhase('complete'), notesEnd + 400 + solving.length * 500 + 300));
    return () => timers.forEach(clearTimeout);
  }, [animated, reducedMotion]);

  const dim = dimForSize(size, isMd);
  const fonts = fontForSize(size, isMd);

  const gridData: Array<number | null> = [5, null, 7, null, null, 4, 1, null, 8];
  const solutions: Record<number, number> = { 1: 3, 3: 2, 4: 6, 7: 9 };
  const pencilMarks: Record<number, number[]> = { 1: [3, 6, 9], 3: [2, 9], 4: [6, 9], 7: [3, 9] };

  const outerBg = theme.card.background;
  const outerBorder = theme.card.border;
  const cellBg = theme.card.background;
  const cellBorder = theme.card.border;
  const text = theme.text.primary;
  const notes = theme.text.muted;
  const accent = theme.accent;

  // Web: approximate Make's pop-in animation with a quick scale/opacity on solve.
  const pop = React.useRef(new Animated.Value(1)).current;
  React.useEffect(() => {
    if (reducedMotion) return;
    if (phase !== 'solving') return;
    pop.setValue(0.98);
    Animated.spring(pop, { toValue: 1, useNativeDriver: Platform.OS !== 'web', speed: 14, bounciness: 10 }).start();
  }, [phase, pop, reducedMotion]);

  // RN-native reliability: avoid percent widths + gap + flexWrap (can render inconsistently on mobile).
  const outerPad = 4;
  const cellGap = 2;
  const inner = dim - outerPad * 2;
  const cellDim = Math.floor((inner - cellGap * 2) / 3);
  const gridDim = cellDim * 3 + cellGap * 2;
  const gridOffset = Math.max(0, Math.floor((inner - gridDim) / 2));

  return (
    <Animated.View style={{ transform: [{ scale: pop }] }}>
      <View
        style={{
          width: dim,
          height: dim,
          borderRadius: 12,
          borderWidth: 2,
          borderColor: outerBorder,
          backgroundColor: outerBg,
          padding: outerPad,
        }}
      >
        <View style={{ width: gridDim, height: gridDim, marginLeft: gridOffset, marginTop: gridOffset }}>
          {[0, 1, 2].map((r) => (
            <View key={r} style={{ flexDirection: 'row', marginBottom: r === 2 ? 0 : cellGap }}>
              {[0, 1, 2].map((c) => {
                const idx = r * 3 + c;
                const cell = gridData[idx];
                const isSolving = cell == null;
                const showSolution = isSolving && (phase === 'solving' || phase === 'complete') && visibleSolutions.has(idx);
                const isComplete = phase === 'complete';

                return (
                  <View
                    key={c}
                    style={{
                      width: cellDim,
                      height: cellDim,
                      marginRight: c === 2 ? 0 : cellGap,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: cellBorder,
                      backgroundColor: cellBg,
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                      ...(Platform.OS === 'web' && isComplete && isSolving
                        ? ({ boxShadow: `0 0 12px ${rgbaFromHex(accent, 0.35)}` } as unknown as object)
                        : null),
                    }}
                  >
                    {typeof cell === 'number' ? (
                      <MakeText weight="semibold" style={{ color: text, fontSize: fonts.cell }}>
                        {String(cell)}
                      </MakeText>
                    ) : null}

                    {isSolving && !showSolution ? (
                      <View style={{ position: 'absolute', inset: 0, padding: 4, flexDirection: 'row', flexWrap: 'wrap' }}>
                        {([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map((n) => {
                          const isMark = (pencilMarks[idx] ?? []).includes(n);
                          const isVisible = isMark && visibleNotes.has(`${idx}-${n}`);
                          return (
                            <View
                              key={n}
                              style={{ width: '33.33%', height: '33.33%', alignItems: 'center', justifyContent: 'center' }}
                            >
                              <MakeText style={{ fontSize: fonts.notes, color: notes, lineHeight: fonts.notes + 1 }}>
                                {isVisible ? String(n) : ''}
                              </MakeText>
                            </View>
                          );
                        })}
                      </View>
                    ) : null}

                    {showSolution ? (
                      <MakeText weight="semibold" style={{ color: isComplete ? accent : text, fontSize: fonts.cell }}>
                        {String(solutions[idx] ?? '')}
                      </MakeText>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </View>
    </Animated.View>
  );
}


