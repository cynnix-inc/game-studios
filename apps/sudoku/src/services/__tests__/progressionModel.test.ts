import {
  ACHIEVEMENT_DEFS, ALL_AWARDS, HONOUR_DEFS, PUZZLE_TYPES, puzzleFingerprint,
  type CompletedRunFacts,
} from '../achievementsModel';
import { CHAPTERS, freshExample, SKILLS, type Skill } from '../journey';
import { recentInsight, trimOldTimes } from '../insights';
import {
  awardProgress, CHOICE_SCENES, emptyProgress, includeCalendar, includeRun, mergeProgress,
  progressCounts, rewardMessage, sceneChange, sceneCollection, SCENES,
} from '../progressionModel';
import { mondayUtc, WEEK, weeklyProgress } from '../weekly';

const monday = Date.UTC(2026, 11, 14);
const day = 86_400_000;
function run(id: number, facts: Partial<CompletedRunFacts> = {}): CompletedRunFacts {
  return {
    mode: 'free', puzzleKey: 'p' + id, variantId: 'classic', difficulty: 'novice', zen: false,
    completedAtMs: monday + 1000 + id, hintsUsedCount: 0, mistakesCount: 0, rawTimeMs: 211_000, ...facts,
  };
}

test('the main collection ends at 45 and the two honours are separate', () => {
  expect(ACHIEVEMENT_DEFS).toHaveLength(45);
  expect(HONOUR_DEFS).toHaveLength(2);
  expect(new Set(ALL_AWARDS.map(a => a.id)).size).toBe(47);
  expect(Object.keys(SCENES)).toHaveLength(15);
  expect(CHOICE_SCENES).toHaveLength(10);
  const data = emptyProgress();
  includeRun(data, run(0));
  expect(awardProgress(data, monday + 1000).map(item => item.id).sort()).toEqual([
    'classic_win', 'difficulty_novice', 'first_win', 'no_hint_solve', 'zero_mistake_solve',
  ]);
  expect(awardProgress(data, monday + day)).toEqual([]);
});

test('stable identity ignores moves and cage order but distinguishes cage sums and givens', () => {
  const first = { variantId: 'classic', puzzle: [1, 2, 3], givensMask: [true, false, false] };
  expect(puzzleFingerprint(first)).toBe(puzzleFingerprint({ ...first, puzzle: [1, 0, 0] }));
  expect(puzzleFingerprint(first)).not.toBe(puzzleFingerprint({ ...first, puzzle: [9, 2, 3] }));
  const killerCages = [{ sum: 3, cells: [0, 1] }, { sum: 13, cells: [2, 3] }];
  const killer = { ...first, variantId: 'killer', killerCages };
  expect(puzzleFingerprint(killer)).toBe(puzzleFingerprint({ ...killer, killerCages: [...killerCages].reverse() }));
  expect(puzzleFingerprint(killer)).not.toBe(puzzleFingerprint({ ...killer, killerCages: [{ sum: 7, cells: [0, 1] }, killerCages[1]!] }));
});

test('Zen counts, replays and practice do not, and Clean Sweep needs both conditions on one hard solve', () => {
  const data = emptyProgress();
  includeRun(data, run(1, { mode: 'journey' }));
  includeRun(data, run(2, { isReplay: true }));
  includeRun(data, run(3, { zen: true, difficulty: 'expert', hintsUsedCount: 1 }));
  includeRun(data, run(4, { difficulty: 'expert', mistakesCount: 1 }));
  includeRun(data, run(4, { difficulty: 'expert' }));
  expect(progressCounts(data, monday).total).toBe(2);
  awardProgress(data, monday);
  expect(data.badges.unlocked.clear_mind).toBeDefined();
  expect(data.badges.unlocked.clean_sweep).toBeUndefined();
  expect(data.solves['free:p3']?.time).toBeUndefined();
  includeRun(data, run(5, { difficulty: 'ultimate' }));
  expect(awardProgress(data, monday).map(p => p.id)).toContain('clean_sweep');
  expect(data.badges.unlocked.difficulty_fiendish).toBeUndefined();
});

test('offline account merge counts a board and a Daily date once and excludes historical uploads from streaks', () => {
  const a = emptyProgress(), b = emptyProgress();
  includeRun(a, run(0));
  includeRun(b, run(0, { completedAtMs: monday + 100_000 }));
  includeRun(a, run(1, { mode: 'daily', dailyDateKey: '2026-12-14' }));
  includeCalendar(b, { v: 1, byDateKey: { '2026-12-14': { completedAtMs: 0, unknownCompletionTime: true } } });
  for (let n = 15; n < 21; n++) includeCalendar(b, { v: 1, byDateKey: {
    ['2026-12-' + n]: { completedAtMs: Date.UTC(2026, 11, n), unknownCompletionTime: true },
  } });
  const merged = mergeProgress(a, b);
  expect(merged).toEqual(mergeProgress(b, a));
  expect(merged).toEqual(mergeProgress(merged, b, a, merged));
  expect(progressCounts(merged, monday)).toMatchObject({ total: 8, daily: 7 });
  expect(merged.solves['daily:2026-12-14']?.at).toBe(run(1).completedAtMs);
  awardProgress(merged, monday);
  expect(merged.badges.unlocked.daily_7).toBeDefined();
  expect(merged.badges.unlocked.streak_7).toBeUndefined();
  expect(sceneCollection(merged, monday).available).toBe(2);
});

test('UTC week uses completion time, not the puzzle date or upload, and preserves past Bronze', () => {
  expect(mondayUtc(monday - 1)).toBe(monday - WEEK);
  expect(mondayUtc(monday)).toBe(monday);
  const data = emptyProgress();
  for (let i = 0; i < 3; i++) includeRun(data, run(i, {
    completedAtMs: monday - 1 - i, difficulty: ['novice', 'skilled', 'advanced'][i],
  }));
  includeRun(data, run(7, { mode: 'daily', dailyDateKey: '2026-12-13', completedAtMs: monday }));
  includeRun(data, run(8, { mode: 'daily', dailyDateKey: '2026-12-12', completedAtMs: monday }));
  includeRun(data, run(9, { mode: 'daily', dailyDateKey: '2026-12-13', completedAtMs: monday + day }));
  const summary = weeklyProgress(data.solves, monday);
  expect(summary.current.goals[0]?.count).toBe(1);
  expect(summary.medals).toEqual([expect.objectContaining({ start: monday - WEEK, medal: 'Bronze' })]);
  expect(progressCounts(data, monday).total).toBe(5);
});

test('medal upgrades stay one win. Every weekly rotation allows hints and a one-session path', () => {
  const data = emptyProgress();
  for (let i = 0; i < 3; i++) includeRun(data, run(i));
  expect(weeklyProgress(data.solves, monday).current.medal).toBe('Bronze');
  for (let i = 3; i < 5; i++) includeRun(data, run(i, { completedAtMs: monday + 2 * day + i }));
  expect(weeklyProgress(data.solves, monday)).toMatchObject({ wins: 1, golds: 0, current: { medal: 'Silver' } });
  includeRun(data, run(6, { completedAtMs: monday + 4 * day }));
  expect(weeklyProgress(data.solves, monday)).toMatchObject({ wins: 1, golds: 1, current: { medal: 'Gold' } });
  for (let week = 0; week < 6; week++) {
    for (const hints of [true, false]) {
      const current = monday + week * WEEK;
      const sample = emptyProgress();
      for (let i = 0; i < 6; i++) {
        includeRun(sample, run(i, {
          variantId: PUZZLE_TYPES[i % 5]!.id, difficulty: ['novice', 'skilled', 'advanced'][i % 3],
          completedAtMs: current + (hints ? i * day : i), hintsUsedCount: hints ? 1 : 0,
        }));
        if (i === 1) expect(weeklyProgress(sample.solves, current).wins).toBe(0);
      }
      expect(weeklyProgress(sample.solves, current).wins).toBe(1);
    }
  }
});

test('52 winning weeks, ten skills and 90 Daily dates reach all main badges before either honour', () => {
  const data = emptyProgress();
  for (let week = 0; week < 52; week++) {
    for (let i = 0; i < 6; i++) {
      includeRun(data, run(week * 6 + i, {
        variantId: PUZZLE_TYPES[i % 5]!.id, zen: i === 0, completedAtMs: monday + week * WEEK + i * day,
        difficulty: ['novice', 'skilled', 'advanced', 'expert', 'fiendish', 'ultimate'][i],
      }));
    }
  }
  for (let i = 0; i < 90; i++) {
    const date = monday + i * day;
    includeRun(data, run(i, { mode: 'daily', completedAtMs: date, dailyDateKey: new Date(date).toISOString().slice(0, 10) }));
  }
  for (const chapter of CHAPTERS) for (const skill of chapter.skills) data.passes[skill] = monday;
  const now = monday + 52 * WEEK;
  expect(awardProgress(data, now)).toHaveLength(45);
  expect(ALL_AWARDS.filter(a => !data.badges.unlocked[a.id])).toEqual(HONOUR_DEFS);
  expect(sceneCollection(data, now)).toMatchObject({
    available: 10, pinned: 'first-light', rotation: [],
    owned: ['first-light', 'moonlit-bridge', 'northern-lights', 'sunset-cliffs', 'starfall'],
  });
  data.prior['old:unknown'] = 598;
  expect(awardProgress(data, now).map(item => item.id)).toEqual(['solves_1000']);
  data.prior['old:unknown'] = 4598;
  expect(awardProgress(data, now).map(item => item.id)).toEqual(['solves_5000']);
  for (const id of CHOICE_SCENES) expect(sceneChange(data, { claim: id }, now)).toBe(true);
  expect(sceneCollection(data, now).owned).toHaveLength(15);
  expect(sceneCollection(data, now).available).toBe(0);
  expect(awardProgress(data, now)).toEqual([]);
});

test('two choices at 5 solves, last specialist at 125, concurrent choices cannot overspend', () => {
  const before = emptyProgress();
  const data = emptyProgress();
  for (const [i, type] of PUZZLE_TYPES.entries()) includeRun(data, run(i, { variantId: type.id }));
  awardProgress(data, monday);
  expect(rewardMessage(before, data, monday)).toContain('Choose 2 Home scenes');
  expect(sceneChange(data, { claim: 'starfall' }, monday)).toBe(false);
  expect(sceneChange(data, { pin: 'winter-pines' }, monday)).toBe(false);
  expect(sceneChange(data, { claim: 'winter-pines' }, monday)).toBe(true);
  expect(sceneChange(data, { claim: 'winter-pines' }, monday)).toBe(false);
  const device = mergeProgress(data);
  sceneChange(device, { claim: 'cherry-walk' }, monday + 2);
  sceneChange(data, { claim: 'cedar-mist' }, monday + 1);
  const merged = mergeProgress(device, data);
  awardProgress(merged, monday);
  expect(sceneCollection(merged, monday).owned).toEqual(['first-light', 'winter-pines', 'cedar-mist']);
  expect(sceneChange(merged, { pin: 'winter-pines' }, monday)).toBe(true);
  for (let i = 5; i < 124; i++) includeRun(merged, run(i, { variantId: PUZZLE_TYPES[i % 5]!.id }));
  awardProgress(merged, monday);
  expect(sceneCollection(merged, monday).available).toBe(2);
  includeRun(merged, run(124, { variantId: 'windoku' }));
  awardProgress(merged, monday);
  expect(sceneCollection(merged, monday)).toMatchObject({ pinned: 'winter-pines', active: 'winter-pines', available: 3 });
  expect(sceneChange(merged, { rotation: ['winter-pines', 'first-light'] }, monday)).toBe(true);
  const scene = sceneCollection(merged, monday).active;
  expect(sceneCollection(merged, monday + day - 1).active).toBe(scene);
  expect(sceneCollection(merged, monday + day).active).not.toBe(scene);
});

test('practising is never a pass, every test or retry has a fresh independent answer', () => {
  const data = emptyProgress();
  const skills = Object.keys(SKILLS) as Skill[];
  expect(skills).toHaveLength(10);
  for (const skill of skills) {
    data.practised[skill] = monday;
    let last: number | undefined;
    for (let i = 0; i < 30; i++) {
      const example = freshExample(skill, last, () => (i % 6) / 7);
      expect(example.answer).not.toBe(last);
      expect(new Set(example.options).size).toBe(3);
      expect(example.options).toContain(example.answer);
      if (skill === 'cage') expect(example.answer + Number(example.cells[1])).toBe(example.total);
      if (['missing', 'diagonal', 'window', 'parity'].includes(skill)) expect(example.cells).not.toContain(example.answer);
      if (['pair', 'pointing', 'claiming', 'naked', 'hidden'].includes(skill)) expect(example.cells[example.target]).toContain(example.answer);
      last = example.answer;
    }
  }
  expect(awardProgress(data, monday)).toHaveLength(0);
  CHAPTERS.slice(0, 3).forEach(c => c.skills.forEach(s => { data.passes[s] = monday; }));
  expect(awardProgress(data, monday)).toHaveLength(3);
  expect(sceneCollection(data, monday).available).toBe(1);
  expect(progressCounts(data, monday).total).toBe(0);
});

test('insights require twenty fresh like-for-like solves and never compare Zen times', () => {
  const data = emptyProgress();
  for (let i = 0; i < 19; i++) includeRun(data, run(i, { hintsUsedCount: i < 5 || i > 17 ? 1 : 0 }));
  includeRun(data, run(24, { variantId: 'killer' }));
  includeRun(data, run(25, { difficulty: 'skilled' }));
  includeRun(data, run(26, { mode: 'daily', dailyDateKey: '2026-12-14' }));
  includeRun(data, run(27, { isReplay: true }));
  for (let i = 0; i < 20; i++) includeRun(data, run(i + 40, { zen: true, rawTimeMs: i * 10_000 }));
  expect(recentInsight(data, 'all', true)).toBeNull();
  includeRun(data, run(19, { hintsUsedCount: 1 }));
  expect(recentInsight(data, 'free', false)?.text).toBe('You solved 8 of your last 10 puzzles without hints, up from 5 in the previous 10.');
  expect(recentInsight(data, 'daily', true)).toBeNull();
  includeRun(data, run(21));
  trimOldTimes(data);
  expect(data.solves['free:p0']?.time).toBeUndefined();
  expect(data.solves['free:p1']?.time).toBe(211_000);
});
