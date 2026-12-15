import React from 'react';
import { Animated, Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { ArrowRight, CalendarDays, CloudOff, Download, ShieldCheck } from 'lucide-react-native';

import { MakeButton } from '../../../components/make/MakeButton';
import { MakeStepBars } from '../../../components/make/MakeIndicators';
import { MakeScreen, screenGutter } from '../../../components/make/MakeScreen';
import { MakeScreenHeader } from '../../../components/make/MakeScreenHeader';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { breakpoint, size, space, type as typeScale } from '../../../theme/tokens';
import { LessonExampleBox } from '../../components/lesson/Lesson';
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
  /**
   * Spoken name of the back arrow on step 1, which closes the guide and returns to whatever
   * opened it: "Back to Settings" when opened from Settings, "Back to Home" otherwise.
   */
  backLabel?: string;
};

/** One benefit under the worked example. Every claim here must be TRUE of the shipped app. */
function Benefit({ icon: Icon, text }: { icon: React.ComponentType<{ size?: number; color?: string }>; text: string }) {
  const { theme } = useMakeTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
      <Icon size={size.iconSm} color={theme.text.secondary} />
      <MakeText style={[typeScale.callout, { color: theme.text.primary, flex: 1 }]}>{text}</MakeText>
    </View>
  );
}

/** The 1-9 rule shown as one finished box (decision D7): the final 1 is outlined. */
const EXAMPLE_DIGITS = [4, 7, 2, 9, 1, 6, 3, 5, 8] as const;
const EXAMPLE_TARGET = 4;

/**
 * The three-panel first-run intro. Rendered by UltimateRoot INSTEAD of the
 * menu (never on top of a game), only when the shouldShowIntro gate says so.
 * Skippable at every step; shown once per device.
 */
export function OnboardingIntroScreen({ onSkip, onStartFreePlay, onStartDaily, backLabel = 'Back to Home' }: OnboardingIntroScreenProps) {
  const { theme, reducedMotion } = useMakeTheme();
  const { width, height } = useWindowDimensions();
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

  const wide = width >= breakpoint.wideHome;
  const heading = (text: string) => (
    <MakeText accessibilityRole="header" style={[typeScale.title1, { color: theme.text.primary }]}>
      {text}
    </MakeText>
  );
  const skip = (
    <MakeButton title="Skip intro" accessibilityLabel="Skip intro" variant="text" compact onPress={onSkip} />
  );

  let panelContent: React.ReactNode;
  if (panel === 1) {
    // Step 1 teaches one rule with a finished box, then lists the benefits (D7, X5).
    const boxSize = wide ? 300 : Math.min(240, width - 2 * screenGutter(width));
    const intro = (
      <View style={{ gap: space[2] }}>
        {heading('Welcome to Ultimate Sudoku')}
        <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>
          Use 1–9 once in every row, column and 3 × 3 box.
        </MakeText>
      </View>
    );
    const demo = (
      <View style={{ alignItems: 'center', gap: space[3] }}>
        <LessonExampleBox
          testID="guide-example-box"
          digits={EXAMPLE_DIGITS}
          target={EXAMPLE_TARGET}
          size={boxSize}
          accessibilityLabel={`Box by row, ${EXAMPLE_DIGITS.join(', ')}. The 1 in the centre is outlined.`}
        />
        <MakeText style={[typeScale.callout, { color: theme.text.secondary, textAlign: 'center' }]}>
          The 1 in the centre completes this box.
        </MakeText>
      </View>
    );
    const benefits = (
      <View style={{ gap: space[3] }}>
        <Benefit icon={CalendarDays} text="A free Daily Challenge every day" />
        <Benefit icon={ShieldCheck} text="No ads" />
        <Benefit icon={CloudOff} text="Free Play works offline" />
        <Benefit icon={Download} text="Install the game to play it like an app" />
      </View>
    );
    const actions = (
      <View style={{ gap: space[1], alignItems: 'stretch' }}>
        <MakeButton
          title="Learn the controls"
          accessibilityLabel="Learn the controls"
          size="lg"
          leftIcon={<ArrowRight size={size.icon} color={theme.button.textOnPrimary} />}
          onPress={() => setPanel(nextIntroPanel(panel))}
        />
        {skip}
      </View>
    );
    panelContent = wide ? (
      // As in the desktop mockup: two equal columns, the box centred in the first, with a little
      // air (8% of the window) above and below so the step doesn't hug the progress bars.
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[12], marginVertical: Math.round(height * 0.08) }}>
        <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>{demo}</View>
        <View style={{ flex: 1, minWidth: 0, gap: space[8] }}>
          {intro}
          {benefits}
          {actions}
        </View>
      </View>
    ) : (
      <View style={{ gap: space[6] }}>
        {intro}
        {demo}
        {benefits}
        {actions}
      </View>
    );
  } else if (panel === 2) {
    panelContent = (
      <View style={{ gap: space[6], maxWidth: size.column }}>
        <View style={{ gap: space[3] }}>
          {heading('Fill the board')}
          <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>
            Fill every row, column, and 3×3 box with the numbers 1–9, no repeats. Tap a square, then tap a number to
            place it.
          </MakeText>
          <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>
            And when you get stuck: our hints teach you real, named solving techniques — not just the answer.
          </MakeText>
        </View>
        <View style={{ gap: space[1] }}>
          <MakeButton
            title="Next"
            accessibilityLabel="Next"
            size="lg"
            leftIcon={<ArrowRight size={size.icon} color={theme.button.textOnPrimary} />}
            onPress={() => setPanel(nextIntroPanel(panel))}
          />
          {skip}
        </View>
      </View>
    );
  } else {
    panelContent = (
      <View style={{ gap: space[6], maxWidth: size.column }}>
        {heading('Pick your start')}
        <View style={{ gap: space[4] }}>
          <View style={{ gap: space[1] }}>
            <MakeButton
              title="I'm new"
              accessibilityLabel="I'm new: start a Novice Free Play game"
              size="lg"
              onPress={() => choose('new')}
            />
            <MakeText style={[typeScale.footnote, { color: theme.text.muted, textAlign: 'center' }]}>
              A gentle Novice puzzle
            </MakeText>
          </View>
          <View style={{ gap: space[1] }}>
            <MakeButton
              title="I play sometimes"
              accessibilityLabel="I play sometimes: start a Skilled Free Play game"
              variant="secondary"
              onPress={() => choose('sometimes')}
            />
            <MakeText style={[typeScale.footnote, { color: theme.text.muted, textAlign: 'center' }]}>
              A Skilled puzzle
            </MakeText>
          </View>
          <View style={{ gap: space[1] }}>
            <MakeButton
              title="Bring it on"
              accessibilityLabel="Bring it on: play today's Daily Challenge"
              variant="secondary"
              disabled={dailyPending}
              onPress={() => choose('daily')}
            />
            <MakeText style={[typeScale.footnote, { color: theme.text.muted, textAlign: 'center' }]}>
              {dailyPending ? 'Loading today’s Daily Challenge…' : 'Today’s Daily Challenge (needs a connection)'}
            </MakeText>
          </View>
        </View>
        {skip}
      </View>
    );
  }

  const back =
    panel === 1
      ? { onBack: onSkip, label: backLabel }
      : { onBack: () => setPanel(prevIntroPanel(panel)), label: `Back to step ${panel - 1}` };

  return (
    <MakeScreen scroll={false}>
      {/* Own ScrollView (like GameScreen): scrolls at 320×568. */}
      <View ref={rootRef} style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingBottom: space[8] }}>
          <View style={{ width: '100%', maxWidth: 840, alignSelf: 'center', gap: space[2] }}>
            <MakeScreenHeader
              title="How to play"
              onBack={back.onBack}
              backLabel={back.label}
              trailing={
                <MakeText
                  accessibilityLabel={`Step ${panel} of 3`}
                  style={[typeScale.callout, { color: theme.text.secondary }]}
                >
                  {`Step ${panel} of 3`}
                </MakeText>
              }
            />
            <MakeStepBars step={panel} total={3} />
            <Animated.View style={{ opacity, marginTop: space[6] }}>{panelContent}</Animated.View>
          </View>
        </ScrollView>
      </View>
    </MakeScreen>
  );
}
