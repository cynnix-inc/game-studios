import React from 'react';
import { MakeText } from '../../../components/make/MakeText';
import { useMakeTheme } from '../../../components/make/MakeThemeProvider';
import { space, type as typeScale } from '../../../theme/tokens';
import { ACHIEVEMENT_DEFS, PUZZLE_TYPES, type AchievementId } from '../../../services/achievementsModel';
import { CHAPTERS } from '../../../services/journey';
import { progressCounts, sceneCollection, type ProgressData } from '../../../services/progressionModel';
import { AchievementsSection } from '../../components/achievements/AchievementsSection';
import { ProgressFrame, ProgressIntro } from './ProgressFrame';

export function AwardsScreen({ data, onBack }: { data: ProgressData; onBack: () => void }) {
  const { theme } = useMakeTheme();
  const now = Date.now();
  const { total, daily, weekly, byType, chapters } = progressCounts(data, now);
  const { available } = sceneCollection(data, now);
  const count = ACHIEVEMENT_DEFS.filter(def => data.badges.unlocked[def.id]).length;
  const counters: Partial<Record<AchievementId, string>> = {};
  const amount = (n: number, outOf: number) => `${n.toLocaleString()} of ${outOf.toLocaleString()}`;
  for (const n of [5, 25, 100, 250, 1000, 5000] as const) counters[`solves_${n}`] = amount(total, n);
  for (const n of [7, 30, 90] as const) counters[`daily_${n}`] = amount(daily, n);
  for (const n of [4, 12, 26, 52] as const) counters[`weeks_${n}`] = amount(weekly.wins, n);
  for (const type of PUZZLE_TYPES) counters[`specialist_${type.id}`] = amount(byType[type.id] ?? 0, 25);
  for (const chapter of CHAPTERS) counters[chapter.badge] = amount(chapter.skills.filter(s => data.passes[s]).length, chapter.skills.length);
  counters.all_rounder = amount(PUZZLE_TYPES.filter(t => byType[t.id]).length, 5);
  counters.gold_5 = amount(weekly.golds, 5);
  counters.journey_complete = amount(chapters, 6);
  return (
    <ProgressFrame title="Achievements" onBack={onBack}>
      <ProgressIntro heading={count + ' of 45 badges'}
        subtitle={total.toLocaleString() + ' qualifying solves across all modes. Each Free Play puzzle and Daily date counts once.'} />
      {available ? <MakeText style={[typeScale.body, { marginBottom: space[4], color: theme.text.primary }]}>
        {available === 1 ? 'Choose a Home scene in Settings.' : 'Choose ' + available + ' Home scenes in Settings.'}
      </MakeText> : null}
      <AchievementsSection state={data.badges} showHeading={false} counters={counters} />
    </ProgressFrame>
  );
}
