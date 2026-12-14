import {
  DIFFICULTY_ACHIEVEMENTS, PUZZLE_TYPES, emptyAchievementsState, evaluateAchievements, mergeUnlocks,
  parseAchievementsState, type AchievementId, type AchievementsStateV1, type CompletedRunFacts, type ProvableUnlock,
} from './achievementsModel';
import type { DailyCompletionIndexV1 } from './dailyCompletion';
import { CHAPTERS, SKILLS, chapterPassed, type Passes, type Skill } from './journey';
import { isSudokuStatsV1, isSudokuStatsV3 } from './statsModel';
import { weeklyProgress } from './weekly';

export const SCENES = {
  'first-light': 'First Light',
  'cedar-mist': 'Cedar Mist',
  'wildflower-pass': 'Wildflower Pass',
  'seaglass-cove': 'Seaglass Cove',
  'winter-pines': 'Winter Pines',
  'cherry-walk': 'Cherry Walk',
  'rain-on-the-lake': 'Rain on the Lake',
  'harvest-moon': 'Harvest Moon',
  'autumn-valley': 'Autumn Valley',
  'starlit-peaks': 'Starlit Peaks',
  'garden-steps': 'Garden Steps',
  'moonlit-bridge': 'Moonlit Bridge',
  'northern-lights': 'Northern Lights',
  'sunset-cliffs': 'Sunset Cliffs',
  starfall: 'Starfall',
} as const;
export type SceneId = keyof typeof SCENES;
export const CHOICE_SCENES: readonly SceneId[] = [
  'cedar-mist', 'wildflower-pass', 'seaglass-cove', 'winter-pines', 'cherry-walk',
  'rain-on-the-lake', 'harvest-moon', 'autumn-valley', 'starlit-peaks', 'garden-steps',
];
const exclusive: [AchievementId, SceneId][] = [
  ['journey_complete', 'moonlit-bridge'], ['weeks_12', 'northern-lights'],
  ['weeks_26', 'sunset-cliffs'], ['weeks_52', 'starfall'],
];
const choices: AchievementId[] = [
  'solves_5', 'solves_25', 'solves_100', 'all_rounder', 'daily_7', 'daily_30', 'daily_90', 'weeks_4',
];

/** No boards or move lists. A stable ID deduplicates offline solves and repeated uploads. */
export type Solve = {
  at: number;
  variant: string;
  level?: string;
  zen?: true;
  flawless?: true;
  unaided?: true;
  time?: number;
  legacy?: true;
  unknownTime?: true;
};
export type ProgressData = {
  v: 2;
  badges: AchievementsStateV1;
  solves: Record<string, Solve>;
  // Pre-upgrade counters, by device and puzzle type. Never add two copies of the same counter.
  prior: Record<string, number>;
  guestBaseline?: true;
  passes: Passes;
  practised: Passes;
  claims: Partial<Record<SceneId, number>>;
  display: { at: number; pinned: SceneId; rotation: SceneId[] };
};

export function emptyProgress(): ProgressData {
  return {
    v: 2, badges: emptyAchievementsState(), solves: {}, prior: {}, passes: {}, practised: {}, claims: {},
    display: { at: 0, pinned: 'first-light', rotation: [] },
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}
function validTime(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n < 8_640_000_000_000_000;
}
function isScene(id: unknown): id is SceneId {
  return typeof id === 'string' && Object.hasOwn(SCENES, id);
}
function isDateKey(key: string) {
  const ms = Date.parse(key + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === key;
}
function entries(raw: unknown) {
  return isRecord(raw) ? Object.entries(raw) : [];
}
function canonical<T>(input: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.keys(input).sort().map(key => [key, input[key]!]));
}

/** Deterministic union. A local completion carries stronger timing evidence than a ranked upload. */
function includeSolve(data: ProgressData, key: string, win: Solve) {
  const previous = data.solves[key];
  if (previous) {
    if (!!previous.unknownTime !== !!win.unknownTime) {
      if (win.unknownTime) return;
    } else if (previous.at !== win.at) {
      if (previous.at < win.at) return;
    } else if (!!previous.legacy !== !!win.legacy) {
      if (win.legacy) return;
    } else if (JSON.stringify(previous) <= JSON.stringify(win)) return;
  }
  data.solves[key] = win;
}

export function mergeProgress(...sources: unknown[]): ProgressData {
  const merged = emptyProgress();
  for (const source of sources) {
    if (!isRecord(source) || source.v !== 2) continue;
    if (source.guestBaseline === true) merged.guestBaseline = true;
    for (const [id, record] of Object.entries(parseAchievementsState(source.badges)?.unlocked ?? {})) {
      if (!validTime(record.unlockedAtMs) || !/^[a-z0-9][a-z0-9_-]*$/.test(id)) continue;
      const previous = merged.badges.unlocked[id];
      if (!previous || previous.unlockedAtMs > record.unlockedAtMs) merged.badges.unlocked[id] = record;
    }
    for (const [key, raw] of entries(source.solves)) {
      if (!isRecord(raw) || !validTime(raw.at) || typeof raw.variant !== 'string') continue;
      if (!PUZZLE_TYPES.some(t => t.id === raw.variant) && raw.variant !== 'unknown') continue;
      if (key.startsWith('daily:') ? !isDateKey(key.slice(6)) : !/^free:[\w-]{1,96}$/.test(key)) continue;
      includeSolve(merged, key, {
        at: raw.at, variant: raw.variant,
        ...(typeof raw.level === 'string' && DIFFICULTY_ACHIEVEMENTS.some(d => d.difficulty === raw.level) ? { level: raw.level } : {}),
        ...(raw.zen === true && key.startsWith('free:') ? { zen: true } : {}),
        ...(raw.flawless === true ? { flawless: true } : {}),
        ...(raw.unaided === true ? { unaided: true } : {}),
        ...(validTime(raw.time) && !raw.zen ? { time: raw.time } : {}),
        ...(raw.legacy === true ? { legacy: true } : {}),
        ...(raw.unknownTime === true ? { unknownTime: true } : {}),
      });
    }
    for (const [key, value] of entries(source.prior)) {
      if (validTime(value) && key.includes(':')) merged.prior[key] = Math.max(merged.prior[key] ?? 0, value);
    }
    for (const field of ['passes', 'practised'] as const) {
      for (const [key, at] of entries(source[field])) {
        if (!Object.hasOwn(SKILLS, key) || !validTime(at)) continue;
        const id = key as Skill;
        merged[field][id] = Math.min(merged[field][id] ?? at, at);
      }
    }
    for (const [key, at] of entries(source.claims)) {
      if (!isScene(key) || !CHOICE_SCENES.includes(key) || !validTime(at)) continue;
      merged.claims[key] = Math.min(merged.claims[key] ?? at, at);
    }
    const display = source.display;
    if (isRecord(display) && validTime(display.at) && isScene(display.pinned) && Array.isArray(display.rotation)) {
      const next = { at: display.at, pinned: display.pinned, rotation: [...new Set(display.rotation.filter(isScene))] };
      if (next.at > merged.display.at || (next.at === merged.display.at && JSON.stringify(next) > JSON.stringify(merged.display))) merged.display = next;
    }
  }
  merged.badges.unlocked = canonical(merged.badges.unlocked);
  merged.solves = canonical(merged.solves);
  merged.prior = canonical(merged.prior);
  merged.passes = canonical(merged.passes);
  merged.practised = canonical(merged.practised);
  merged.claims = canonical(merged.claims);
  return merged;
}

export function sceneCollection(data: ProgressData, nowMs: number) {
  const earned = (id: AchievementId) => !!data.badges.unlocked[id];
  const chapters = CHAPTERS.filter(chapter => earned(chapter.badge)).length;
  const specialists = PUZZLE_TYPES.every(type => earned(`specialist_${type.id}`));
  const credits = choices.filter(earned).length + Number(chapters >= 3) + Number(specialists);
  // If two offline devices spent the same choice, keep the earliest claim and release the other.
  const chosen = CHOICE_SCENES.filter(id => data.claims[id] != null)
    .sort((a, b) => data.claims[a]! - data.claims[b]!).slice(0, credits);
  const owned: SceneId[] = ['first-light', ...chosen, ...exclusive.filter(([id]) => earned(id)).map(([, scene]) => scene)];
  const available = credits - chosen.length;
  const pinned: SceneId = owned.includes(data.display.pinned) ? data.display.pinned : 'first-light';
  const rotation = data.display.rotation.filter(id => owned.includes(id));
  const active = rotation.length ? rotation[Math.floor(nowMs / 86_400_000) % rotation.length]! : pinned;
  return { available, owned, pinned, rotation, active };
}

export function settleClaims(data: ProgressData) {
  const { owned } = sceneCollection(data, 0);
  for (const key of CHOICE_SCENES) {
    if (!owned.includes(key)) delete data.claims[key];
  }
}

export function sceneChange(data: ProgressData, action: { claim: SceneId } | { pin: SceneId } | { rotation: SceneId[] }, now: number) {
  const { owned, available, pinned } = sceneCollection(data, now);
  if ('claim' in action) {
    if (available < 1 || !CHOICE_SCENES.includes(action.claim) || owned.includes(action.claim)) return false;
    data.claims[action.claim] = now;
  } else {
    const ids = 'pin' in action ? [action.pin] : action.rotation;
    if (!ids.every(id => owned.includes(id))) return false;
    data.display = {
      at: Math.max(data.display.at + 1, now),
      pinned: 'pin' in action ? action.pin : pinned,
      rotation: 'rotation' in action ? [...new Set(action.rotation)] : [],
    };
  }
  return true;
}

/** Import only a pre-upgrade snapshot. Post-upgrade totals come from distinct puzzle IDs. */
export function includePriorStats(data: ProgressData, stats: unknown, nowMs: number) {
  if (isSudokuStatsV1(stats)) {
    if (stats.free.completedCount > 0) data.prior['v1:unknown'] = Math.max(data.prior['v1:unknown'] ?? 0, stats.free.completedCount);
    return;
  }
  if (!isSudokuStatsV3(stats)) return;
  const proofs = evaluateAchievements({ nowMs, stats, dailyIndex: null });
  for (const [device, dev] of Object.entries(stats.devices)) {
    const counts: Record<string, number> = {};
    for (const [bucket, record] of Object.entries(dev.buckets)) {
      const [mode, rawType, , , zen] = bucket.split('::');
      if (mode !== 'free' || !record.completedCount) continue;
      const type = PUZZLE_TYPES.find(t => t.id === rawType)?.id ?? 'unknown';
      counts[type] = (counts[type] ?? 0) + record.completedCount;
      if (zen === '1') proofs.push({ id: 'clear_mind', unlockedAtMs: nowMs });
    }
    for (const [type, n] of Object.entries(counts)) {
      const key = encodeURIComponent(device) + ':' + type;
      data.prior[key] = Math.max(data.prior[key] ?? 0, n);
    }
  }
  data.badges = mergeUnlocks(data.badges, proofs).next;
}

/** Calendar wins count toward totals, but older data cannot prove when a weekly goal was met. */
export function includeCalendar(data: ProgressData, calendar: DailyCompletionIndexV1 | null) {
  for (const [date, entry] of Object.entries(calendar?.byDateKey ?? {})) {
    if (!isDateKey(date) || (!validTime(entry?.completedAtMs) && !entry?.unknownCompletionTime)) continue;
    includeSolve(data, 'daily:' + date, {
      at: entry.unknownCompletionTime ? 1 : entry.completedAtMs, variant: 'classic', legacy: true,
      ...(entry.unknownCompletionTime ? { unknownTime: true } : {}),
      ...(entry.hintsUsedCount === 0 ? { unaided: true } : {}),
      ...(entry.mistakesCount === 0 ? { flawless: true } : {}),
    });
  }
}

export function includeRun(data: ProgressData, run?: CompletedRunFacts) {
  if (!run || run.isReplay || run.mode === 'journey' || !validTime(run.completedAtMs)) return;
  if (run.mode === 'daily' && (!run.dailyDateKey || !isDateKey(run.dailyDateKey))) return;
  const key = run.mode === 'daily' ? 'daily:' + run.dailyDateKey : 'free:' + (run.puzzleKey ?? run.completedAtMs);
  const previous = data.solves[key];
  if (previous && (!previous.legacy || previous.at !== run.completedAtMs)) return;
  includeSolve(data, key, {
    at: run.completedAtMs, variant: run.variantId,
    ...(run.difficulty ? { level: run.difficulty } : {}),
    ...(run.mode === 'free' && run.zen ? { zen: true } : {}),
    ...(run.mistakesCount === 0 ? { flawless: true } : {}),
    ...(run.hintsUsedCount === 0 ? { unaided: true } : {}),
    ...(!run.zen && validTime(run.rawTimeMs) ? { time: run.rawTimeMs } : {}),
  });
}

export function progressCounts(data: ProgressData, now: number) {
  const byType: Record<string, number> = {};
  let daily = 0;
  let total = 0;
  for (const [key, n] of Object.entries(data.prior)) {
    const type = key.split(':').at(-1)!;
    byType[type] = (byType[type] ?? 0) + n;
    total += n;
  }
  for (const [key, win] of Object.entries(data.solves)) {
    byType[win.variant] = (byType[win.variant] ?? 0) + 1;
    total++;
    if (key.startsWith('daily:')) daily++;
  }
  const weekly = weeklyProgress(data.solves, now);
  const chapters = CHAPTERS.filter(c => chapterPassed(c.skills, data.passes)).length;
  return { weekly, byType, total, daily, chapters };
}

/** All rewards can be reconstructed from the same evidence after offline merges. */
export function awardProgress(data: ProgressData, nowMs: number) {
  const { weekly, byType, total, daily, chapters } = progressCounts(data, nowMs);
  const proofs: ProvableUnlock[] = [];
  function earn(id: AchievementId, at = nowMs) { proofs.push({ id, unlockedAtMs: at }); }
  const dailyIndex: DailyCompletionIndexV1 = { v: 1, byDateKey: {} };
  const earliest = new Map<AchievementId, number>();
  function prove(id: AchievementId, at: number) { earliest.set(id, Math.min(earliest.get(id) ?? at, at)); }
  for (const [key, win] of Object.entries(data.solves)) {
    const at = win.unknownTime ? nowMs : win.at;
    prove('first_win', at);
    if (key.startsWith('daily:')) {
      prove('first_daily', at);
      if (!win.unknownTime) dailyIndex.byDateKey[key.slice(6)] = { completedAtMs: win.at };
    }
    if (win.zen) prove('clear_mind', at);
    if (win.unaided) prove('no_hint_solve', at);
    if (win.flawless) prove('zero_mistake_solve', at);
    if (win.unaided && win.flawless && ['expert', 'fiendish', 'ultimate'].includes(win.level ?? '')) prove('clean_sweep', at);
    const difficulty = DIFFICULTY_ACHIEVEMENTS.find(d => d.difficulty === win.level);
    if (difficulty) prove(difficulty.id, at);
    const type = PUZZLE_TYPES.find(t => t.id === win.variant);
    if (type) prove(type.badge, at);
  }
  if (total) prove('first_win', nowMs);
  for (const [id, at] of earliest) earn(id, at);
  proofs.push(...evaluateAchievements({ nowMs, dailyIndex, stats: null }).filter(p => p.id.startsWith('streak_')));
  for (const type of PUZZLE_TYPES) {
    if (byType[type.id]) earn(type.badge);
    if ((byType[type.id] ?? 0) >= 25) earn(`specialist_${type.id}`);
  }
  if (PUZZLE_TYPES.every(t => !!byType[t.id])) earn('all_rounder');
  if (DIFFICULTY_ACHIEVEMENTS.every(d => data.badges.unlocked[d.id] || earliest.has(d.id))) earn('full_spectrum');
  for (const n of [5, 25, 100, 250, 1000, 5000] as const) if (total >= n) earn(`solves_${n}`);
  for (const n of [7, 30, 90] as const) if (daily >= n) earn(`daily_${n}`);
  for (const n of [4, 12, 26, 52] as const) if (weekly.wins >= n) earn(`weeks_${n}`);
  if (weekly.golds >= 5) earn('gold_5');
  for (const chapter of CHAPTERS) {
    if (chapterPassed(chapter.skills, data.passes)) earn(chapter.badge, Math.max(...chapter.skills.map(skill => data.passes[skill]!)));
  }
  if (chapters === CHAPTERS.length) earn('journey_complete');
  const result = mergeUnlocks(data.badges, proofs);
  data.badges = result.next;
  settleClaims(data);
  return result.newlyUnlocked;
}

export function rewardMessage(before: ProgressData, after: ProgressData, at: number) {
  const from = sceneCollection(before, at);
  const to = sceneCollection(after, at);
  const rewards: string[] = [];
  const week = weeklyProgress(after.solves, at).current;
  if (week.completed > weeklyProgress(before.solves, at).current.completed) rewards.push(`${week.medal} this week`);
  const added = to.available - from.available;
  if (added > 0) rewards.push(added === 1 ? 'Choose a Home scene in Settings' : `Choose ${added} Home scenes in Settings`);
  for (const scene of to.owned) if (!from.owned.includes(scene)) rewards.push(`${SCENES[scene]} unlocked`);
  return rewards.join(' · ') || null;
}
