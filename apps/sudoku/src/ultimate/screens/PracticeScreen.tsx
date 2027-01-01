import React from 'react';
import { Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { Check, Keyboard } from 'lucide-react-native';

import { MakeButton } from '../../components/make/MakeButton';
import { MakeStepBars } from '../../components/make/MakeIndicators';
import { MakeScreen, screenGutter } from '../../components/make/MakeScreen';
import { MakeScreenHeader } from '../../components/make/MakeScreenHeader';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { breakpoint, space, type as typeScale } from '../../theme/tokens';
import { LessonAnswerKeys } from '../components/lesson/Lesson';
import { PracticeExample } from '../components/progress/PracticeExample';
import { UntimedNote } from '../components/progress/UntimedNote';
import type { PlayVariant } from './game/variantRules';
import { practiceFeedback, practiceOrder } from './game/practice';

/** "3, 5 or 9" */
function digitList(digits: readonly number[]): string {
  return digits.length < 2 ? digits.join('') : digits.slice(0, -1).join(', ') + ' or ' + digits[digits.length - 1];
}

export function PracticeScreen({ variant, onClose, backLabel = 'Back' }: {
  variant: PlayVariant;
  onClose: () => void;
  /** Spoken label for the back arrow, naming where it returns ("Back to game", "Back to Progress"). */
  backLabel?: string;
}) {
  const { theme } = useMakeTheme();
  const { width, height } = useWindowDimensions();
  const lessons = React.useMemo(() => practiceOrder(variant), [variant]);
  const [index, setIndex] = React.useState(0);
  const [choice, setChoice] = React.useState<number | null>(null);
  const [tried, setTried] = React.useState<ReadonlySet<number>>(() => new Set());
  const step = lessons[index]!;
  const solved = choice === step.answer;
  const last = index === lessons.length - 1;
  // Side by side from tablet width (the question beside the example); stacked on a phone, with the
  // question directly above the example.
  const wide = width >= 768 && height >= 480;
  const compact = height < breakpoint.compactHeight;

  const answer = React.useCallback((digit: number) => {
    setChoice(digit);
    if (digit !== step.answer) setTried((prev) => new Set(prev).add(digit));
  }, [step]);

  const next = () => {
    if (last) return onClose();
    setIndex(index + 1);
    setChoice(null);
    setTried(new Set());
  };

  React.useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handle = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || solved) return;
      if (step.choices.includes(Number(event.key))) {
        event.preventDefault();
        answer(Number(event.key));
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [step, solved, answer]);

  // The example leads: as large as the screen allows, never past 360 (desktop) or 300 (phone).
  const gutter = screenGutter(width);
  const boxSize = wide
    ? 360
    : Math.max(210, Math.min(300, width - gutter * 2, Math.floor(height * (compact ? 0.34 : 0.4))));

  const heading = (
    <MakeText accessibilityRole="header" style={[wide ? typeScale.title2 : typeScale.title1, { color: theme.text.primary }]}>
      {step.title}
    </MakeText>
  );
  const question = (
    <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>{step.question}</MakeText>
  );
  const controls = (
    <View style={{ gap: space[3] }}>
      <MakeText accessibilityRole="header" style={[typeScale.headline, { color: theme.text.primary }]}>Choose a digit</MakeText>
      <LessonAnswerKeys digits={step.choices} disabled={solved} wrongDigits={tried} onAnswer={answer} testIDPrefix="practice-answer" />
      {wide && Platform.OS === 'web' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <Keyboard size={16} color={theme.text.secondary} />
          <MakeText style={[typeScale.footnote, { color: theme.text.secondary }]}>
            You can also press {digitList(step.choices)}.
          </MakeText>
        </View>
      ) : null}
      <View style={{ marginTop: space[1] }}>
        <UntimedNote center={!wide}>Untimed · Your stats stay the same</UntimedNote>
      </View>
      <View accessibilityLiveRegion="polite" style={{ gap: space[3] }}>
        {choice !== null ? (
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[2] }}>
            {solved ? <View style={{ marginTop: 2 }}><Check size={18} color={theme.accent} strokeWidth={2.5} /></View> : null}
            <MakeText style={[typeScale.body, { flex: 1, color: solved ? theme.accent : theme.text.secondary }]}>
              {practiceFeedback(step, choice)}
            </MakeText>
          </View>
        ) : null}
      </View>
      {solved ? (
        <MakeButton title={last ? 'Done' : 'Next lesson'} onPress={next} />
      ) : null}
    </View>
  );

  return (
    <MakeScreen scroll={false} style={{ padding: 0 }}>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: gutter, paddingVertical: compact ? space[1] : space[3], alignItems: 'center' }}
      >
        <View style={{ width: '100%', maxWidth: wide ? 840 : 500, gap: space[3] }}>
          <MakeScreenHeader
            title="Practice"
            onBack={onClose}
            backLabel={backLabel}
            trailing={
              <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
                Step {index + 1} of {lessons.length}
              </MakeText>
            }
          />
          <MakeStepBars step={index + 1} total={lessons.length} />
          {wide ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[12], paddingTop: space[10] }}>
              <PracticeExample step={step} solved={solved} size={boxSize} />
              <View style={{ flex: 1, maxWidth: 400, gap: space[5] }}>
                <View style={{ gap: space[2] }}>
                  {heading}
                  {question}
                </View>
                {controls}
              </View>
            </View>
          ) : (
            <View style={{ gap: compact ? space[4] : space[5], paddingTop: compact ? space[2] : space[4] }}>
              <View style={{ gap: space[2] }}>
                {heading}
                {question}
              </View>
              <View style={{ alignSelf: 'center' }}>
                <PracticeExample step={step} solved={solved} size={boxSize} />
              </View>
              {controls}
            </View>
          )}
        </View>
      </ScrollView>
    </MakeScreen>
  );
}
