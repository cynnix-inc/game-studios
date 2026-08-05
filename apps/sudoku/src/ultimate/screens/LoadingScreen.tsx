import React from 'react';
import { Animated, Easing, Platform, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { SudokuLogoMark } from '../components/SudokuLogoMark';

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function useFadeIn({
  reducedMotion,
  delayMs,
  durationMs,
}: {
  reducedMotion: boolean | null;
  delayMs: number;
  durationMs: number;
}) {
  const v = React.useRef(new Animated.Value(0)).current;
  React.useEffect(() => {
    const duration = reducedMotion ? 0 : durationMs;
    const delay = reducedMotion ? 0 : delayMs;
    Animated.timing(v, { toValue: 1, duration, delay, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [delayMs, durationMs, reducedMotion, v]);
  return v;
}

export function UltimateLoadingScreen({
  message = 'Loading your puzzle...',
  progress01,
}: {
  message?: string;
  /**
   * Optional progress in the range [0..1].
   * Intended hook point for pack downloads / updates.
   */
  progress01?: number | null;
}) {
  const { theme: makeTheme, reducedMotion } = useMakeTheme();
  const { width } = useWindowDimensions();
  const isMd = width >= 768;

  const pct = progress01 == null ? null : clamp01(progress01);

  // Make-like staged fade-ins
  const logoOpacity = useFadeIn({ reducedMotion, delayMs: 0, durationMs: 300 });
  const titleOpacity = useFadeIn({ reducedMotion, delayMs: 400, durationMs: 800 });
  const barOpacity = useFadeIn({ reducedMotion, delayMs: 800, durationMs: 600 });
  const textOpacity = useFadeIn({ reducedMotion, delayMs: 1000, durationMs: 600 });

  // Smooth progress animation towards the provided pct
  const target = pct == null ? 0 : pct;
  const progressAnim = React.useRef(new Animated.Value(target)).current;
  React.useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: target,
      duration: reducedMotion ? 0 : 300,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [progressAnim, reducedMotion, target]);

  const barWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const showAnimatedLogo = reducedMotion ? false : true;

  return (
    <View style={{ flex: 1 }}>
      {/* Midnight Focus: solid, calm ground (theme stops are near-identical on purpose). */}
      <LinearGradient colors={makeTheme.backgroundGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1 }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
          <View style={{ alignItems: 'center', gap: 32 }}>
            <Animated.View style={{ opacity: logoOpacity }}>
              <View style={{ padding: 24, borderRadius: 16 }}>
                <SudokuLogoMark size="md" animated={showAnimatedLogo} isMd={isMd} />
              </View>
            </Animated.View>

            <Animated.View style={{ opacity: titleOpacity }}>
              <MakeText weight="bold" style={{ fontSize: isMd ? 56 : 36, color: makeTheme.text.primary, textAlign: 'center' }}>
                Ultimate Sudoku
              </MakeText>
            </Animated.View>

            <Animated.View style={{ opacity: barOpacity, width: isMd ? 320 : 256 }}>
              <View
                style={{
                  height: 8,
                  borderRadius: 999,
                  backgroundColor: makeTheme.input.background,
                  borderWidth: 1,
                  borderColor: makeTheme.card.border,
                  overflow: 'hidden',
                }}
              >
                <Animated.View
                  style={{
                    width: barWidth,
                    height: '100%',
                    borderRadius: 999,
                    backgroundColor: makeTheme.accent,
                  }}
                />
              </View>
            </Animated.View>

            <Animated.View style={{ opacity: textOpacity }}>
              <MakeText tone="secondary" style={{ fontSize: isMd ? 16 : 14, textAlign: 'center' }}>
                {message}
              </MakeText>
            </Animated.View>

            {/* Hook point for download progress (optional) */}
            {pct != null ? (
              <MakeText tone="muted" style={{ fontSize: 12, textAlign: 'center', fontVariant: ['tabular-nums'] }}>
                {Math.round(pct * 100)}%
              </MakeText>
            ) : null}
          </View>
        </View>
      </LinearGradient>
    </View>
  );
}


