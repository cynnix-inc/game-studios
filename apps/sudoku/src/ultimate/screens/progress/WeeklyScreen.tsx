import React from 'react';
import { View } from 'react-native';
import { CheckCircle2, Medal } from 'lucide-react-native';
import { MakeButton } from '../../../components/make/MakeButton';
import { MakeProgressBar } from '../../../components/make/MakeIndicators';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { space, type as typeScale } from '../../../theme/tokens';
import { WEEK, weeklyProgress } from '../../../services/weekly';
import type { ProgressData } from '../../../services/progressionModel';
import { ProgressFrame, ProgressIntro } from './ProgressFrame';

export function useWeeklyProgress(data?: ProgressData) {
  const [now, setNow] = React.useState(Date.now);
  const summary = React.useMemo(() => weeklyProgress(data?.solves ?? {}, now), [data, now]);
  const start = summary.current.start;
  React.useEffect(() => {
    const delay = Math.max(0, start + WEEK - Date.now());
    const timer = setTimeout(() => setNow(Date.now()), delay + 25);
    return () => clearTimeout(timer);
  }, [start]);
  return summary;
}

export function WeeklyScreen({ data, onBack }: { data: ProgressData; onBack: () => void }) {
  const { theme } = useMakeTheme();
  const { current, medals, wins, golds } = useWeeklyProgress(data);
  const [all, setAll] = React.useState(false);
  const reset = new Date(current.start + WEEK).toLocaleString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
  const goal = [4, 12, 26, 52].find(n => n > wins);
  const reward = goal === 4 ? 'a Home scene choice' : goal === 12 ? 'Northern Lights' : goal === 26 ? 'Sunset Cliffs' : 'Starfall';
  return (
    <ProgressFrame title="Weekly Challenges" onBack={onBack}>
      <ProgressIntro heading={current.medal ? current.medal + ' this week' : 'This week'}
        subtitle="One goal earns Bronze. Two win the week with Silver. Complete all three for Gold." />
      <View style={{ gap: space[6] }}>
        {current.goals.map(({ label, target, count }) => (
          <View key={label} accessible accessibilityLabel={label + ', ' + count + ' of ' + target + (count === target ? ', done' : '')} style={{ gap: space[2] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
              <MakeText style={[typeScale.headline, { flex: 1, color: theme.text.primary }]}>{label}</MakeText>
              {count === target ? <CheckCircle2 color={theme.accent} size={18} /> : null}
              <MakeText style={[typeScale.callout, { fontWeight: '600', color: theme.text.primary, fontVariant: ['tabular-nums'] }]}>{count}/{target}</MakeText>
            </View>
            <MakeProgressBar value={count} max={target} />
          </View>
        ))}
        <View style={{ gap: space[2] }}>
          <MakeText style={[typeScale.headline, { color: theme.text.primary }]}>Resets {reset} · local time</MakeText>
          <MakeText style={[typeScale.callout, { color: theme.text.secondary }]}>
            A new week starts Monday at midnight UTC. Free Play, Zen and your first Daily solve for today or yesterday count automatically. Replays, older archive dates and lessons don’t count.
          </MakeText>
        </View>
        <ProgressIntro heading={wins + (wins === 1 ? ' week won' : ' weeks won')}
          subtitle={`${golds} Gold · ${goal ? 'Win ' + goal + ' weeks to unlock ' + reward + '.' : 'All weekly scenes unlocked.'}`} />
      </View>
      {(all ? medals : medals.slice(0, 5)).map(medal => (
        <View key={medal.start} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 50,
          borderTopWidth: 1, borderColor: theme.card.border }}>
          <Medal size={18} color={medal.medal === 'Gold' ? theme.accentWarm : theme.accent} />
          <MakeText style={[typeScale.body, { flex: 1, color: theme.text.primary }]}>
            {new Date(medal.start).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}
          </MakeText>
          <MakeText style={[typeScale.callout, { fontWeight: '600', color: theme.text.primary }]}>{medal.medal}</MakeText>
        </View>
      ))}
      {medals.length > 5 ? <MakeButton variant="text" title={all ? 'Show fewer' : 'Show all medals'} onPress={() => setAll(!all)} /> : null}
    </ProgressFrame>
  );
}
