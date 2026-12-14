import React from 'react';
import { Platform, View, useWindowDimensions } from 'react-native';
import { MakeButton } from '../../components/make/MakeButton';
import { MakeText } from '../../components/make/MakeText';
import { useMakeTheme } from '../../components/make/MakeThemeProvider';
import { FreePlayStep } from './VariantSelectScreen';
import type { PlayVariant } from './game/variantRules';
import { practiceFeedback, practiceOrder, type Exercise } from './game/practice';

function PracticeBox({ step, solved }: { step: Exercise; solved: boolean }) {
  const { theme } = useMakeTheme();
  const { width, height } = useWindowDimensions();
  const cell = Math.min(88, Math.floor((width - 54) / 3), Math.max(53, Math.floor(height / 10)));
  const killer = step.variant === 'killer';
  const parity = step.variant === 'even-odd';
  const digits = step.box.map((d, i) => (i === 4 && solved ? step.answer : d));
  const label = digits.map((d, i) => {
    const circled = parity && (d ? d % 2 === 0 : i === 4);
    return [i === 4 ? 'target' : '', d || 'blank', circled ? 'circled' : ''].filter(Boolean).join(' ');
  }).join(', ');
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`Box, by row. ${label}.${killer ? ' Middle left and centre form a cage of 10.' : ''}`}
      style={{ width: 3 * cell + 4, alignSelf: 'center', borderWidth: 2, borderColor: theme.text.secondary, borderRadius: 12,
        overflow: 'hidden', backgroundColor: theme.card.background, flexDirection: 'row', flexWrap: 'wrap' }}>
      {digits.map((digit, index) => {
        const target = index === 4;
        const circled = parity && (target || (!!digit && digit % 2 === 0));
        return (
          <View key={index} style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center',
            borderRightWidth: index % 3 === 2 ? 0 : 1, borderBottomWidth: index >= 6 ? 0 : 1, borderColor: theme.card.border }}>
            {target ? <View style={{ position: 'absolute', inset: 0, backgroundColor: theme.accent, opacity: 0.16 }} /> : null}
            {circled ? <View style={{ position: 'absolute', width: cell * 0.78, height: cell * 0.78, borderWidth: 2,
              borderRadius: cell, borderColor: target ? theme.accent : theme.text.secondary }} /> : null}
            <MakeText weight={target ? 'bold' : 'medium'} style={{ fontSize: cell * 0.46, color: target ? theme.accent : theme.text.primary }}>
              {digit || (target ? '?' : '')}
            </MakeText>
          </View>
        );
      })}
      {killer ? (
        <View style={{ position: 'absolute', top: cell + 3, left: 3, height: cell - 6, width: cell * 2 - 6, borderRadius: 8,
          borderColor: theme.accent, borderWidth: 2, borderStyle: 'dashed' }}>
          <MakeText weight="semibold" style={{ fontSize: 11, paddingLeft: 3, color: theme.accent }}>10</MakeText>
        </View>
      ) : null}
    </View>
  );
}

export function PracticeScreen({ variant, onClose }: { variant: PlayVariant; onClose: () => void }) {
  const { theme } = useMakeTheme();
  const { height } = useWindowDimensions();
  const lessons = React.useMemo(() => practiceOrder(variant), [variant]);
  const [index, setIndex] = React.useState(0);
  const [choice, setChoice] = React.useState<number | null>(null);
  const step = lessons[index]!;
  const solved = choice === step.answer;
  const last = index === lessons.length - 1;
  const next = () => {
    if (last) return onClose();
    setIndex(index + 1);
    setChoice(null);
  };

  React.useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handle = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || solved) return;
      if (step.choices.includes(Number(event.key))) {
        event.preventDefault();
        setChoice(Number(event.key));
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [step, solved]);

  return (
    <FreePlayStep title={`Practice · ${index + 1} of ${lessons.length}`} heading={step.title} onBack={onClose}
      footer={solved ? (
        <MakeButton title={last ? 'Done' : 'Next lesson'} onPress={next} contentStyle={{ minHeight: 50 }} />
      ) : (
        <MakeText tone="secondary" style={{ textAlign: 'center', fontSize: 14 }}>Untimed · No effect on your stats</MakeText>
      )}>
      <View style={{ gap: height < 740 ? 14 : 24 }}>
        <MakeText style={{ fontSize: 17, lineHeight: 24 }}>{step.question}</MakeText>
        <PracticeBox step={step} solved={solved} />
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {step.choices.map((digit) => (
            <MakeButton key={digit} title={String(digit)} accessibilityLabel={String(digit)}
              variant={digit === choice && solved ? 'primary' : 'secondary'} disabled={solved}
              style={{ flex: 1 }} titleStyle={{ fontSize: 23 }} contentStyle={{ minHeight: 54 }}
              onPress={() => setChoice(digit)} />
          ))}
        </View>
        <MakeText accessibilityLiveRegion="polite" style={{ fontSize: 16, lineHeight: 23, color: solved ? theme.accent : theme.text.secondary }}>
          {choice === null ? '' : practiceFeedback(step, choice)}
        </MakeText>
      </View>
    </FreePlayStep>
  );
}
