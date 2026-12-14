import React from 'react';
import { Platform, View } from 'react-native';
import { CheckCircle2, ChevronRight, Lock, Mountain } from 'lucide-react-native';
import { MakeButton } from '../../../components/make/MakeButton';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { activeAccountId } from '../../../services/accountScope';
import { CHAPTERS, SKILLS, chapterPassed, freshExample, type Example, type Skill } from '../../../services/journey';
import { saveSkill } from '../../../services/progression';
import type { ProgressData } from '../../../services/progressionModel';
import { FreePlayRow } from '../VariantSelectScreen';
import { ProgressFrame, ProgressIntro } from './ProgressFrame';

type Step = 'practice' | 'check' | 'test';
type Task = { step: Step; example: Example };
type Outcome = { kind: 'miss' | 'saved' | 'error'; progress?: ProgressData; reward?: string | null };

function Diagram({ example }: { example: Example }) {
  const { theme } = useMakeTheme();
  const { skill, cells, columns, target } = example;
  const wide = columns === 9;
  const parity = skill === 'parity';
  const isCircle = (i: number, digit: Example['cells'][number]) =>
    parity && (digit == null ? (example.answer % 2 === 0) === (target === i) : typeof digit === 'number' && digit % 2 === 0);
  const describe = cells.map((v, i) => {
    const value = Array.isArray(v) ? 'notes ' + v.join(' and ') : v ?? 'empty';
    return [i === target ? 'target' : '', isCircle(i, v) ? 'circled' : '', value].filter(Boolean).join(' ');
  });
  const label = wide
    ? 'Highlighted ' + (skill === 'window' ? 'window' : 'diagonal') + ' in order. ' + describe.filter(s => s !== 'empty').join(', ')
    : 'Cells in rows of ' + columns + '. ' + describe.join(', ');
  return (
    <View accessibilityRole="image" accessible accessibilityLabel={label}
      style={{ alignSelf: 'center', width: '100%', maxWidth: wide ? 276 : columns * 62,
        flexDirection: 'row', flexWrap: 'wrap', borderWidth: 1, borderColor: theme.text.secondary }}>
      {cells.map((v, i) => {
        const marked = i === target;
        const highlight = wide && (marked || v != null);
        const notes = Array.isArray(v);
        const split = (i + 1) % columns === 3 && (columns === 4 || wide);
        const circle = isCircle(i, v);
        return (
          <View key={i} style={{
            width: `${100 / columns}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center',
            borderColor: marked ? theme.accent : highlight ? theme.text.secondary : theme.card.border,
            borderWidth: marked ? 2 : 0.5,
            borderRightWidth: split || (wide && i % 9 === 5) ? 2 : marked ? 2 : 0.5,
            borderBottomWidth: wide && [2, 5].includes(Math.floor(i / 9)) ? 2 : marked ? 2 : 0.5,
            backgroundColor: marked || highlight ? theme.card.hoverBackground : theme.input.background,
          }}>
            {i === 0 && example.total ? <MakeText weight="bold" style={{ position: 'absolute', left: 3, top: 1, fontSize: 12 }}>
              {example.total}
            </MakeText> : null}
            <View style={{ width: circle ? '84%' : '100%', height: circle ? '84%' : '100%', alignItems: 'center', justifyContent: 'center',
              borderWidth: circle ? 1.5 : 0, borderColor: theme.text.secondary, borderRadius: circle ? 40 : 0 }}>
              <MakeText weight={marked || highlight ? 'bold' : 'medium'} style={{
                color: marked || highlight ? theme.accent : theme.text.primary, fontSize: wide ? 16 : notes ? 14 : 24,
                letterSpacing: notes ? 1 : 0,
              }}>
                {notes ? v.join(' ') : v ?? (marked ? '?' : '')}
              </MakeText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Exercise({ task, owner, onBack, onNext, onBegin, next }: {
  task: Task; owner: string | null; onBack: () => void;
  onNext: (data: ProgressData) => void; onBegin: (step: Step, skill: Skill) => void;
  next?: Skill;
}) {
  const { theme } = useMakeTheme();
  const { step, example } = task;
  const { skill } = example;
  const lesson = SKILLS[skill];
  const [outcome, setOutcome] = React.useState<Outcome>();
  const [hint, setHint] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const practice = step === 'practice';
  const submit = async (digit: number) => {
    if (busy || outcome?.kind === 'saved' || outcome?.kind === 'miss') return;
    if (digit !== example.answer) {
      setOutcome({ kind: 'miss' });
      return;
    }
    setBusy(true);
    try {
      const saved = await saveSkill(owner, skill, !practice);
      setOutcome({ kind: 'saved', progress: saved.data, reward: saved.reward });
    } catch {
      setOutcome({ kind: 'error' });
    } finally {
      setBusy(false);
    }
  };
  React.useEffect(() => {
    if (typeof window === 'undefined' || Platform.OS !== 'web') return;
    const key = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || outcome || busy) return;
      if (example.options.includes(Number(event.key))) void submit(Number(event.key));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const missed = outcome?.kind === 'miss';
  const saved = outcome?.kind === 'saved';
  const heading = practice ? 'Lesson' : step === 'test' ? 'Chapter test' : 'Independent check';
  const back = practice ? 'Try a fresh example' : 'Try again';
  return (
    <ProgressFrame title={heading} onBack={onBack}>
      <ProgressIntro heading={lesson.name} subtitle={practice ? lesson.lesson : 'Solve this example on your own. You can try again at any time.'} />
      <View style={{ gap: 16 }}>
        <MakeText style={{ fontSize: 17, lineHeight: 24 }}>{example.question}</MakeText>
        <Diagram example={example} />
        {!outcome ? (
          <View style={{ flexDirection: 'row', gap: 12, justifyContent: 'center' }}>
            {example.options.map(digit => (
              <MakeButton key={digit} variant="secondary" title={String(digit)} elevation="flat"
                contentStyle={{ minWidth: 58, minHeight: 52 }} titleStyle={{ fontSize: 22 }}
                disabled={busy} onPress={() => { void submit(digit); }} />
            ))}
          </View>
        ) : null}
        {!outcome && practice && !hint ? (
          <MakeButton variant="ghost" title="Show a hint" onPress={() => setHint(true)} />
        ) : null}
        {!outcome && !practice ? (
          <MakeButton variant="ghost" title="Review the lesson" onPress={() => onBegin('practice', skill)} />
        ) : null}
        {hint && !outcome ? <MakeText accessibilityLiveRegion="polite" tone="secondary" style={{ lineHeight: 22 }}>{example.hint}</MakeText> : null}
        {outcome ? (
          <View accessibilityLiveRegion="polite" style={{ gap: 8 }}>
            <MakeText weight="bold" style={{ fontSize: 18, color: saved ? theme.accent : theme.text.primary }}>
              {missed ? 'Take another look' : saved ? practice ? 'Ready for a fresh check' : next ? 'Skill passed' : 'Chapter complete' : 'Progress wasn’t saved'}
            </MakeText>
            <MakeText tone="secondary" style={{ fontSize: 16, lineHeight: 22 }}>
              {outcome.kind === 'error' ? 'Your answer is correct. Retry to save it.' : example.why}
            </MakeText>
            {outcome.reward ? <MakeText weight="semibold" style={{ lineHeight: 22 }}>{outcome.reward}</MakeText> : null}
          </View>
        ) : null}
        {missed ? <>
          <MakeButton title={back} onPress={() => onBegin(step, skill)} />
          {!practice ? <MakeButton title="Review the lesson" variant="ghost" onPress={() => onBegin('practice', skill)} /> : null}
        </> : null}
        {saved && outcome.progress ? (
          <MakeButton title={practice ? 'Start independent check' : next ? step === 'test' ? 'Next question' : 'Next lesson' : 'Back to Journey'}
            onPress={() => onNext(outcome.progress!)} />
        ) : null}
        {outcome?.kind === 'error' ? <MakeButton title="Retry save" disabled={busy} onPress={() => { void submit(example.answer); }} /> : null}
      </View>
    </ProgressFrame>
  );
}

export function JourneyScreen({ data, onBack }: { data: ProgressData; onBack: () => void }) {
  const { theme } = useMakeTheme();
  const [owner] = React.useState(activeAccountId);
  const [index, setIndex] = React.useState<number>();
  const [task, setTask] = React.useState<Task>();
  const previous = React.useRef<Partial<Record<Skill, number>>>({});
  const chapter = index != null ? CHAPTERS[index] : undefined;
  const passed = CHAPTERS.filter(c => chapterPassed(c.skills, data.passes)).length;
  const begin = (step: Step, skill: Skill) => {
    const example = freshExample(skill, previous.current[skill]);
    previous.current[skill] = example.answer;
    setTask({ step, example });
  };
  if (task && chapter) {
    const skill = task.example.skill;
    const next = chapter.skills.find(s => s !== skill && !data.passes[s]);
    return (
      <Exercise key={[task.step, skill, task.example.answer].join(':')} owner={owner} task={task}
        next={next} onBegin={begin} onBack={() => setTask(undefined)}
        onNext={updated => {
          if (task.step === 'practice') return begin('check', skill);
          const upcoming = chapter.skills.find(s => !updated.passes[s]);
          if (upcoming) return begin(task.step === 'test' ? 'test' : 'practice', upcoming);
          setTask(undefined);
          setIndex(undefined);
        }}
      />
    );
  }
  if (chapter) {
    const first = chapter.skills.find(s => !data.passes[s]);
    return (
      <ProgressFrame key={chapter.badge} title="Journey" onBack={() => setIndex(undefined)}>
        <ProgressIntro heading={chapter.title} subtitle={first
          ? 'Learn one skill at a time, or take the test now. Each independent answer you get right stays passed.'
          : 'Chapter complete. Revisit a lesson whenever you want.'} />
        {chapter.skills.map((skill, i) => {
          const done = !!data.passes[skill];
          const locked = !done && first !== skill;
          const Icon = done ? CheckCircle2 : locked ? Lock : ChevronRight;
          return (
            <FreePlayRow key={skill} minHeight={64} disabled={locked} accessibilityState={{ disabled: locked }}
              accessibilityLabel={SKILLS[skill].name + (done ? ', passed' : locked ? ', locked' : '')}
              onPress={() => begin('practice', skill)}>
              <MakeText tone="secondary">{i + 1}</MakeText>
              <View style={{ flex: 1, gap: 3 }}>
                <MakeText weight="semibold" tone={locked ? 'secondary' : 'primary'} style={{ fontSize: 16 }}>{SKILLS[skill].name}</MakeText>
                {!done && data.practised[skill] ? <MakeText tone="secondary">Lesson practised</MakeText> : null}
              </View>
              <Icon size={18} color={done ? theme.accent : theme.text.secondary} />
            </FreePlayRow>
          );
        })}
        {first ? <View style={{ gap: 10, marginTop: 20 }}>
          <MakeButton title={data.practised[first] ? 'Start independent check' : 'Start lesson'}
            onPress={() => begin(data.practised[first] ? 'check' : 'practice', first)} />
          <MakeButton variant="secondary" title="Take chapter test" onPress={() => begin('test', first)} />
        </View> : null}
      </ProgressFrame>
    );
  }
  return (
    <ProgressFrame title="Journey" onBack={onBack}>
      <Mountain size={32} color={theme.accent} style={{ marginBottom: 16 }} />
      <ProgressIntro heading={passed + ' of 6 chapters complete'}
        subtitle={passed < 3 ? 'Choose any chapter. Complete three to choose a Home scene.' :
          passed < 6 ? 'A scene choice earned. Complete all six chapters to unlock Moonlit Bridge.' : 'You unlocked Moonlit Bridge. Find your scenes in Settings.'} />
      {CHAPTERS.map((item, i) => {
        const count = item.skills.filter(skill => data.passes[skill]).length;
        const done = count === item.skills.length;
        const practised = item.skills.find(skill => data.practised[skill] && !data.passes[skill]);
        const Icon = done ? CheckCircle2 : ChevronRight;
        return (
          <FreePlayRow key={item.badge} minHeight={68} accessibilityLabel={item.title}
            accessibilityHint={count + ' of ' + item.skills.length + ' skills passed'} onPress={() => setIndex(i)}>
            <MakeText weight="semibold" style={{ fontSize: 14, color: theme.accent }}>0{i + 1}</MakeText>
            <View style={{ flex: 1, gap: 3 }}>
              <MakeText weight="semibold" style={{ fontSize: 17 }}>{item.title}</MakeText>
              <MakeText tone="secondary" style={{ fontSize: 14, lineHeight: 20 }}>
                {done ? 'Complete' : practised ? SKILLS[practised].name + ' · Ready for a check'
                  : count ? count + ' of ' + item.skills.length + ' passed' : item.skills.map(s => SKILLS[s].name).join(' · ')}
              </MakeText>
            </View>
            <Icon size={18} color={done ? theme.accent : theme.text.secondary} />
          </FreePlayRow>
        );
      })}
      <MakeText tone="secondary" style={{ marginTop: 18, fontSize: 14, lineHeight: 20 }}>
        Untimed lessons and tests don’t affect your game statistics or weekly totals.
      </MakeText>
    </ProgressFrame>
  );
}
