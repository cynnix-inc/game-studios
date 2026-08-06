import React from 'react';
import { Animated, Platform, ScrollView, View } from 'react-native';
import { Check } from 'lucide-react-native';

import { MakeButton } from '../../../components/make/MakeButton';
import { MakeCard } from '../../../components/make/MakeCard';
import { MakeScreen } from '../../../components/make/MakeScreen';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { shouldAnimateParticles } from '../../motion/reducedMotion';
import { announceForScreenReaders, trapFocusWithin } from '../game/overlayAccessibility';
import {
  introPanelAnnouncement,
  introStartAction,
  nextIntroPanel,
  prevIntroPanel,
  type IntroPanel,
  type IntroStartChoice,
} from './introModel';

export type OnboardingIntroScreenProps = {
  /** Visible on every panel; the caller persists the dismissal. */
  onSkip: () => void;
  /** Panel 3, "I'm new" / "I play sometimes" — caller starts a classic Free Play game. */
  onStartFreePlay: (difficulty: 'novice' | 'skilled') => void;
  /**
   * Panel 3, "Bring it on" — caller loads today's daily. May keep the intro up
   * (by not dismissing) when the daily payload is unavailable, so the player
   * can pick another start; the root's existing error toast explains why.
   */
  onStartDaily: () => void | Promise<void>;
};

/** Panel-1 checklist row. Every claim here must be TRUE of the shipped app. */
function PromiseRow({ text }: { text: string }) {
  const { theme } = useMakeTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Check width={18} height={18} color={theme.accent} />
      <MakeText tone="secondary" style={{ fontSize: 15, lineHeight: 21, flex: 1 }}>
        {text}
      </MakeText>
    </View>
  );
}

function StepDots({ panel }: { panel: IntroPanel }) {
  const { theme } = useMakeTheme();
  return (
    <View
      accessible
      accessibilityLabel={`Step ${panel} of 3`}
      style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }}
    >
      {([1, 2, 3] as const).map((p) => (
        <View
          key={p}
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: p === panel ? theme.accent : theme.card.border,
          }}
        />
      ))}
    </View>
  );
}

/**
 * The three-panel first-run intro. Rendered by UltimateRoot INSTEAD of the
 * menu (never on top of a game), only when the shouldShowIntro gate says so.
 * Skippable at every step; shown once per device.
 */
export function OnboardingIntroScreen({ onSkip, onStartFreePlay, onStartDaily }: OnboardingIntroScreenProps) {
  const { reducedMotion } = useMakeTheme();
  const [panel, setPanel] = React.useState<IntroPanel>(1);
  const [dailyPending, setDailyPending] = React.useState(false);

  // Same focus pattern as GameScreen's overlays: move focus in on mount, keep
  // Tab inside, restore it on dismiss (web only; no-op elsewhere).
  const rootRef = React.useRef<View | null>(null);
  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    return trapFocusWithin(rootRef.current);
  }, []);

  React.useEffect(() => {
    announceForScreenReaders(introPanelAnnouncement(panel));
  }, [panel]);

  // Panel-change fade. Decorative only; skipped entirely under reduced motion.
  const opacity = React.useRef(new Animated.Value(1)).current;
  React.useEffect(() => {
    if (!shouldAnimateParticles({ reducedMotion })) {
      opacity.setValue(1);
      return;
    }
    opacity.setValue(0);
    const animation = Animated.timing(opacity, {
      toValue: 1,
      duration: 180,
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [panel, opacity, reducedMotion]);

  const choose = React.useCallback(
    (choice: IntroStartChoice) => {
      const action = introStartAction(choice);
      if (action.kind === 'freePlay') {
        onStartFreePlay(action.difficulty);
        return;
      }
      if (dailyPending) return;
      setDailyPending(true);
      void Promise.resolve(onStartDaily()).finally(() => setDailyPending(false));
    },
    [dailyPending, onStartDaily, onStartFreePlay],
  );

  let panelContent: React.ReactNode;
  if (panel === 1) {
    panelContent = (
      <>
        <MakeText accessibilityRole="header" weight="bold" style={{ fontSize: 24, lineHeight: 30 }}>
          Welcome to Ultimate Sudoku
        </MakeText>
        <View style={{ gap: 10 }}>
          <PromiseRow text="A free Daily Challenge, every day" />
          <PromiseRow text="No ads" />
          <PromiseRow text="Free Play works offline" />
          <PromiseRow text="Installable — play it like an app" />
        </View>
      </>
    );
  } else if (panel === 2) {
    panelContent = (
      <>
        <MakeText accessibilityRole="header" weight="bold" style={{ fontSize: 24, lineHeight: 30 }}>
          How to play
        </MakeText>
        <MakeText tone="secondary" style={{ fontSize: 15, lineHeight: 22 }}>
          Fill every row, column, and 3×3 box with the numbers 1–9, no repeats. Tap a square, then tap a number to
          place it.
        </MakeText>
        <MakeText tone="secondary" style={{ fontSize: 15, lineHeight: 22 }}>
          And when you get stuck: our hints teach you real, named solving techniques — not just the answer.
        </MakeText>
      </>
    );
  } else {
    panelContent = (
      <>
        <MakeText accessibilityRole="header" weight="bold" style={{ fontSize: 24, lineHeight: 30 }}>
          Pick your start
        </MakeText>
        <View style={{ gap: 12 }}>
          <View style={{ gap: 4 }}>
            <MakeButton
              title="I'm new"
              accessibilityLabel="I'm new: start a Novice Free Play game"
              onPress={() => choose('new')}
            />
            <MakeText tone="muted" style={{ fontSize: 12, textAlign: 'center' }}>
              A gentle Novice puzzle
            </MakeText>
          </View>
          <View style={{ gap: 4 }}>
            <MakeButton
              title="I play sometimes"
              accessibilityLabel="I play sometimes: start a Skilled Free Play game"
              variant="secondary"
              onPress={() => choose('sometimes')}
            />
            <MakeText tone="muted" style={{ fontSize: 12, textAlign: 'center' }}>
              A Skilled puzzle
            </MakeText>
          </View>
          <View style={{ gap: 4 }}>
            <MakeButton
              title="Bring it on"
              accessibilityLabel="Bring it on: play today's Daily Challenge"
              variant="secondary"
              disabled={dailyPending}
              onPress={() => choose('daily')}
            />
            <MakeText tone="muted" style={{ fontSize: 12, textAlign: 'center' }}>
              {dailyPending ? 'Loading today’s Daily Challenge…' : 'Today’s Daily Challenge (needs a connection)'}
            </MakeText>
          </View>
        </View>
      </>
    );
  }

  return (
    <MakeScreen scroll={false} style={{ padding: 0 }}>
      {/* Own ScrollView (like GameScreen): centers on tall viewports, scrolls at 320×568. */}
      <View ref={rootRef} style={{ flex: 1 }}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            flexGrow: 1,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 12,
            paddingVertical: 24,
          }}
        >
          <MakeCard style={{ width: '100%', maxWidth: 480, padding: 20 }}>
          <Animated.View style={{ opacity, gap: 16 }}>{panelContent}</Animated.View>

          <View style={{ height: 20 }} />
          <StepDots panel={panel} />
          <View style={{ height: 16 }} />

          {panel !== 3 ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {panel === 2 ? (
                <MakeButton
                  title="Back"
                  accessibilityLabel="Back"
                  variant="secondary"
                  onPress={() => setPanel(prevIntroPanel(panel))}
                  style={{ flex: 1 }}
                />
              ) : null}
              <MakeButton
                title="Next"
                accessibilityLabel="Next"
                onPress={() => setPanel(nextIntroPanel(panel))}
                style={{ flex: panel === 1 ? 1 : 2 }}
              />
            </View>
          ) : (
            <MakeButton
              title="Back"
              accessibilityLabel="Back"
              variant="secondary"
              onPress={() => setPanel(prevIntroPanel(panel))}
            />
          )}

            <View style={{ height: 8 }} />
            <MakeButton title="Skip intro" accessibilityLabel="Skip intro" variant="ghost" onPress={onSkip} />
          </MakeCard>
        </ScrollView>
      </View>
    </MakeScreen>
  );
}
