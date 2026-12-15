import React from 'react';
import { Platform, View } from 'react-native';
import { MakeButton } from '../../../components/make/MakeButton';
import { MakeCard } from '../../../components/make/MakeCard';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { activeAccountId } from '../../../services/accountScope';
import { CHAPTERS, SKILLS, chapterPassed, freshExample, type Example, type Skill } from '../../../services/journey';
import { saveSkill } from '../../../services/progression';
import type { ProgressData } from '../../../services/progressionModel';
import { space, type as typeScale } from '../../../theme/tokens';
import { ChapterRow } from '../../components/progress/ChapterRow';
import { ChapterTrack } from '../../components/progress/ChapterTrack';
import { UntimedNote } from '../../components/progress/UntimedNote';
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
            {i === 0 && example.total ? <MakeText style={[typeScale.caption, { position: 'absolute', left: 3, top: 1, fontWeight: '700', color: theme.text.primary }]}>
              {example.total}
            </MakeText> : null}
            <View style={{ width: circle ? '84%' : '100%', height: circle ? '84%' : '100%', alignItems: 'center', justifyContent: 'center',
              borderWidth: circle ? 1.5 : 0, borderColor: theme.text.secondary, borderRadius: circle ? 40 : 0 }}>
              <MakeText style={[wide ? typeScale.body : notes ? typeScale.callout : typeScale.title2, {
                fontWeight: marked || highlight ? '700' : '500',
                color: marked || highlight ? theme.accent : theme.text.primary,
                letterSpacing: notes ? 1 : 0,
              }]}>
                {notes ? v.join(' ') : v ?? (marked ? '?' : '')}
              </MakeText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Exercise({ task, owner, onBack, backLabel, onNext, onBegin, next }: {
  task: Task; owner: string | null; onBack: () => void; backLabel: string;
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
    <ProgressFrame title={heading} onBack={onBack} backLabel={backLabel}>
      <ProgressIntro heading={lesson.name} subtitle={practice ? lesson.lesson : 'Solve this example on your own. You can try again at any time.'} />
      <View style={{ gap: space[4] }}>
        <MakeText style={[typeScale.body, { color: theme.text.primary }]}>{example.question}</MakeText>
        <Diagram example={example} />
        {!outcome ? (
          <View style={{ flexDirection: 'row', gap: space[3], justifyContent: 'center' }}>
            {example.options.map(digit => (
              <MakeButton key={digit} variant="secondary" title={String(digit)}
                contentStyle={{ minWidth: 58, minHeight: 52 }} titleStyle={typeScale.numeralLg}
                disabled={busy} onPress={() => { void submit(digit); }} />
            ))}
          </View>
        ) : null}
        {!outcome && practice && !hint ? (
          <MakeButton variant="text" title="Show a hint" onPress={() => setHint(true)} />
        ) : null}
        {!outcome && !practice ? (
          <MakeButton variant="text" title="Review the lesson" onPress={() => onBegin('practice', skill)} />
        ) : null}
        {hint && !outcome ? <MakeText accessibilityLiveRegion="polite" style={[typeScale.body, { color: theme.text.secondary }]}>{example.hint}</MakeText> : null}
        {outcome ? (
          <View accessibilityLiveRegion="polite" style={{ gap: space[2] }}>
            <MakeText style={[typeScale.title3, { color: saved ? theme.accent : theme.text.primary }]}>
              {missed ? 'Take another look' : saved ? practice ? 'Ready for a fresh check' : next ? 'Skill passed' : 'Chapter complete' : 'Progress wasn’t saved'}
            </MakeText>
            <MakeText style={[typeScale.body, { color: theme.text.secondary }]}>
              {outcome.kind === 'error' ? 'Your answer is correct. Retry to save it.' : example.why}
            </MakeText>
            {outcome.reward ? <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>{outcome.reward}</MakeText> : null}
          </View>
        ) : null}
        {missed ? <>
          <MakeButton title={back} onPress={() => onBegin(step, skill)} />
          {!practice ? <MakeButton title="Review the lesson" variant="text" onPress={() => onBegin('practice', skill)} /> : null}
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
  const [owner] = React.useState(activeAccountId);
  const [index, setIndex] = React.useState<number>();
  const [task, setTask] = React.useState<Task>();
  const previous = React.useRef<Partial<Record<Skill, number>>>({});
  const chapter = index != null ? CHAPTERS[index] : undefined;
  const passed = CHAPTERS.filter(c => chapterPassed(c.skills, data.passes)).length;
  // A beginner has passed and practised nothing yet: suggest the first chapter (X5).
  const beginner = CHAPTERS.every(c => c.skills.every(s => !data.passes[s] && !data.practised[s]));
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
        next={next} onBegin={begin} onBack={() => setTask(undefined)} backLabel={'Back to ' + chapter.title}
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
      <ProgressFrame key={chapter.badge} title="Journey" onBack={() => setIndex(undefined)} backLabel="Back to Journey">
        <ProgressIntro heading={chapter.title} subtitle={first
          ? 'Learn one skill at a time, or take the test now. Each independent answer you get right stays passed.'
          : 'Chapter complete. Revisit a lesson whenever you want.'} />
        <MakeCard>
          {chapter.skills.map((skill, i) => {
            const done = !!data.passes[skill];
            const locked = !done && first !== skill;
            return (
              <ChapterRow key={skill} number={String(i + 1)} title={SKILLS[skill].name}
                subtitle={!done && data.practised[skill] ? 'Lesson practised' : undefined}
                status={done ? 'Passed' : locked ? 'Locked' : undefined}
                disabled={locked} last={i === chapter.skills.length - 1}
                accessibilityLabel={SKILLS[skill].name + (done ? ', passed' : locked ? ', locked' : '')}
                onPress={() => begin('practice', skill)} />
            );
          })}
        </MakeCard>
        {first ? <View style={{ gap: space[3], marginTop: space[5] }}>
          <MakeButton title={data.practised[first] ? 'Start independent check' : 'Start lesson'}
            onPress={() => begin(data.practised[first] ? 'check' : 'practice', first)} />
          <MakeButton variant="secondary" title="Take chapter test" onPress={() => begin('test', first)} />
        </View> : null}
      </ProgressFrame>
    );
  }
  return (
    <ProgressFrame title="Journey" onBack={onBack}>
      <ChapterTrack passed={passed} total={CHAPTERS.length} />
      <View style={{ height: space[5] }} />
      <ProgressIntro heading="Choose any chapter"
        subtitle={beginner ? 'New to Sudoku? Start with ' + CHAPTERS[0].title + '.' : undefined} />
      <MakeCard>
        {CHAPTERS.map((item, i) => {
          const count = item.skills.filter(skill => data.passes[skill]).length;
          const done = count === item.skills.length;
          const practised = item.skills.find(skill => data.practised[skill] && !data.passes[skill]);
          return (
            <ChapterRow key={item.badge} number={'0' + (i + 1)} title={item.title}
              subtitle={done ? item.skills.map(s => SKILLS[s].name).join(' · ') : practised ? SKILLS[practised].name + ' · Ready for a check'
                : count ? count + ' of ' + item.skills.length + ' passed' : item.skills.map(s => SKILLS[s].name).join(' · ')}
              status={done ? 'Complete' : undefined}
              recommended={beginner && i === 0} last={i === CHAPTERS.length - 1}
              accessibilityLabel={item.title}
              accessibilityHint={(beginner && i === 0 ? 'Suggested first chapter. ' : '') + count + ' of ' + item.skills.length + ' skills passed'}
              onPress={() => setIndex(i)} />
          );
        })}
      </MakeCard>
      <View style={{ marginTop: space[4] }}>
        <UntimedNote>Lessons and tests are untimed. They don’t affect your stats or weekly totals.</UntimedNote>
      </View>
    </ProgressFrame>
  );
}
