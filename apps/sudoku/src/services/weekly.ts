import type { Solve } from './progressionModel';

const DAY = 86_400_000;
export const WEEK = 7 * DAY;
export function mondayUtc(ms: number) {
  const midnight = Math.floor(ms / DAY) * DAY;
  return midnight - ((new Date(midnight).getUTCDay() + 6) % 7) * DAY;
}

type Challenge = { label: string; target: number; count: (wins: Solve[]) => number };
const amount = (target: number): Challenge => ({
  label: `Solve ${target} different puzzles`, target, count: wins => wins.length,
});
const clean: Challenge = { label: 'Solve 3 without mistakes', target: 3, count: wins => wins.filter(w => w.flawless).length };
const hints: Challenge = { label: 'Solve 3 without hints', target: 3, count: wins => wins.filter(w => w.unaided).length };
const types: Challenge = { label: 'Solve 3 puzzle types', target: 3, count: wins => new Set(wins.map(w => w.variant)).size };
const days: Challenge = { label: 'Solve on 3 different UTC days', target: 3, count: wins => new Set(wins.map(w => Math.floor(w.at / DAY))).size };
const levels: Challenge = { label: 'Solve at 3 difficulty levels', target: 3, count: wins => new Set(wins.map(w => w.level).filter(Boolean)).size };

// Each week has a one-sitting path and a path open to players who use hints on every puzzle.
// Keep this rotation stable so late offline submissions always see their original goals.
const rotation = [
  [amount(5), hints, days], [amount(6), clean, types], [amount(5), levels, days],
  [amount(6), hints, types], [amount(5), clean, days], [amount(6), levels, types],
];

export function weeklyChallenge(ms: number, wins: Solve[]) {
  const start = mondayUtc(ms);
  const index = Math.round((start - Date.UTC(2026, 11, 14)) / WEEK);
  const goals = rotation[((index % rotation.length) + rotation.length) % rotation.length]!.map(goal => ({
    label: goal.label, target: goal.target, count: Math.min(goal.target, goal.count(wins)),
  }));
  const completed = goals.filter(g => g.count === g.target).length;
  const medal = ([null, 'Bronze', 'Silver', 'Gold'] as const)[completed] ?? null;
  return { start, goals, completed, medal };
}

export function weeklyProgress(solves: Record<string, Solve>, nowMs: number) {
  const groups = new Map<number, Solve[]>();
  for (const [key, win] of Object.entries(solves)) {
    if (win.legacy) continue;
    if (key.startsWith('daily:')) {
      const elapsed = win.at - Date.parse(key.slice(6) + 'T00:00:00Z');
      if (!(elapsed >= 0 && elapsed < 2 * DAY)) continue;
    }
    const start = mondayUtc(win.at);
    const group = groups.get(start) ?? [];
    group.push(win);
    groups.set(start, group);
  }
  const weeks = [...groups].map(([start, group]) => weeklyChallenge(start, group)).sort((a, b) => b.start - a.start);
  const medals = weeks.filter(w => w.medal != null);
  return {
    current: weeks.find(w => w.start === mondayUtc(nowMs)) ?? weeklyChallenge(nowMs, []),
    medals, wins: medals.filter(w => w.completed >= 2).length, golds: medals.filter(w => w.completed === 3).length,
  };
}
