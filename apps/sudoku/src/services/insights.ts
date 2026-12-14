import { PUZZLE_TYPES } from './achievementsModel';
import type { ProgressData, Solve } from './progressionModel';

type Mode = 'all' | 'free' | 'daily';

/** Keep only the last two comparable samples per group for timed insight calculations. */
function groupKey(key: string, win: Solve) {
  return [key.startsWith('daily:') ? 'daily' : 'free', win.variant, win.level, !!win.zen].join(':');
}
export function trimOldTimes(data: ProgressData) {
  const count = new Map<string, number>();
  for (const [key, win] of newest(data)) {
    const group = groupKey(key, win);
    const total = (count.get(group) ?? 0) + 1;
    count.set(group, total);
    if (total > 20) delete win.time;
  }
}
function newest(data: ProgressData) {
  return Object.entries(data.solves)
    .filter(([, win]) => !win.legacy && win.level && win.variant !== 'unknown')
    .sort(([a, first], [b, second]) => second.at - first.at || a.localeCompare(b));
}
function hintFree(wins: Solve[]) {
  return wins.filter(win => win.unaided).length;
}
function mistakeFree(wins: Solve[]) {
  return wins.filter(win => win.flawless).length;
}
function seconds(wins: Solve[]) {
  return Math.round(wins.reduce((sum, win) => sum + (win.time ?? 0), 0) / 10_000);
}

export function recentInsight(data: ProgressData, mode: Mode, includeZen: boolean) {
  const groups = new Map<string, Solve[]>();
  for (const [key, win] of newest(data)) {
    const daily = key.startsWith('daily:');
    if ((win.zen && !includeZen) || (mode === 'free' && daily) || (mode === 'daily' && !daily)) continue;
    const group = groupKey(key, win);
    const wins = groups.get(group) ?? [];
    if (wins.length < 20) wins.push(win);
    groups.set(group, wins);
  }
  for (const [name, solves] of groups) {
    if (solves.length !== 20) continue;
    const latest = solves.slice(0, 10);
    const earlier = solves.slice(10);
    const { level, variant, zen } = latest[0]!;
    const label = level![0]!.toUpperCase() + level!.slice(1) + ' ' + PUZZLE_TYPES.find(t => t.id === variant)!.name;
    const group = (name.startsWith('daily:') ? 'Daily · ' : zen ? 'Zen · ' : 'Free Play · ') + label;
    const comparisons = [
      { count: hintFree, what: 'without hints' },
      { count: mistakeFree, what: 'without mistakes' },
    ];
    for (const { count, what } of comparisons) {
      const now = count(latest), before = count(earlier);
      if (now === before) continue;
      return { group, text: `You solved ${now} of your last 10 puzzles ${what}, ${now > before ? 'up' : 'down'} from ${before} in the previous 10.` };
    }
    if (!zen && solves.every(win => !!win.time)) {
      const change = seconds(latest) - seconds(earlier);
      if (change) return { group, text: `Your last 10 solves averaged ${Math.abs(change)} second${Math.abs(change) === 1 ? '' : 's'} ${change > 0 ? 'longer' : 'less'} than the previous 10.` };
    }
  }
  return null;
}
