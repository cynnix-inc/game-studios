/**
 * Real achievements — pure model (no storage, no React).
 *
 * Honesty rules (working agreement + next-steps plan §2): a badge unlocks only when the
 * persisted data actually PROVES the deed. What each source can prove:
 *
 * - Daily completion index (`daily:completion_index_v1`): real per-date `completedAtMs`
 *   timestamps, and — on entries written since the Daily screen redesign — per-run
 *   `mistakesCount` / `hintsUsedCount`. Retroactive proofs from here carry the historical
 *   moment they happened.
 * - Stats V3 buckets (`stats` slot, keyed mode::variantId::subVariantId::difficulty::zen):
 *   completion COUNTERS per difficulty/variant, but no per-run timestamps, so proofs from
 *   here unlock at "first observed" (now). The aggregate hint/mistake totals are NOT usable
 *   as zero-proofs: the V1→V3 migration and the legacy record helpers write completions with
 *   all-zero aggregates (see `migrateV1ToV3` / `recordFreePlayCompleted` in stats.ts), so a
 *   zero total does not prove hint-free or mistake-free play.
 * - `runFacts` (a just-completed run, passed by the win-time caller): full per-run truth
 *   with a real timestamp. This is how no-hint / zero-mistake unlock going forward.
 */

import type { DailyCompletionIndexV1 } from './dailyCompletion';
import type { RunModeKey, SudokuStatsV3 } from './statsModel';
import { isSameDayCompletion, utcDayStartMs } from '../ultimate/screens/daily/streakModel';

export type AchievementId =
  | 'first_win'
  | 'first_daily'
  | 'no_hint_solve'
  | 'zero_mistake_solve'
  | 'streak_7'
  | 'streak_30'
  | 'difficulty_novice'
  | 'difficulty_skilled'
  | 'difficulty_advanced'
  | 'difficulty_expert'
  | 'difficulty_fiendish'
  | 'difficulty_ultimate'
  | 'sudoku_x_win'
  | 'classic_win' | 'killer_win' | 'even_odd_win' | 'windoku_win' | 'all_rounder'
  | 'specialist_classic' | 'specialist_sudoku-x' | 'specialist_killer' | 'specialist_even-odd' | 'specialist_windoku'
  | 'clean_sweep' | 'clear_mind' | 'full_spectrum'
  | 'solves_5' | 'solves_25' | 'solves_100' | 'solves_250' | 'solves_1000' | 'solves_5000'
  | 'daily_7' | 'daily_30' | 'daily_90'
  | 'weeks_4' | 'weeks_12' | 'weeks_26' | 'weeks_52' | 'gold_5'
  | 'journey_singles' | 'journey_locked' | 'journey_pairs' | 'journey_regions'
  | 'journey_parity' | 'journey_cages' | 'journey_complete';

export type AchievementDef = {
  id: AchievementId;
  name: string;
  /** Plain-English past tense, shown once earned. */
  earnedText: string;
  /** Plain-English how-to, shown while locked. */
  lockedText: string;
};

function badge(id: AchievementId, name: string, lockedText: string, earnedText: string): AchievementDef {
  return { id, name, lockedText, earnedText };
}

export const PUZZLE_TYPES = [
  { id: 'classic', name: 'Classic', badge: 'classic_win' },
  { id: 'sudoku-x', name: 'Sudoku X', badge: 'sudoku_x_win' },
  { id: 'killer', name: 'Killer', badge: 'killer_win' },
  { id: 'even-odd', name: 'Even/Odd', badge: 'even_odd_win' },
  { id: 'windoku', name: 'Windoku', badge: 'windoku_win' },
] as const;

export const ACHIEVEMENT_DEFS: readonly AchievementDef[] = [
  {
    id: 'first_win',
    name: 'First Victory',
    earnedText: 'You finished your first puzzle.',
    lockedText: 'Finish any puzzle.',
  },
  {
    id: 'first_daily',
    name: 'Daily Debut',
    earnedText: 'You finished a Daily Challenge.',
    lockedText: 'Finish a Daily Challenge.',
  },
  {
    id: 'no_hint_solve',
    name: 'No Help Needed',
    earnedText: 'You finished a puzzle without using a single hint.',
    lockedText: 'Finish a puzzle without using any hints.',
  },
  {
    id: 'zero_mistake_solve',
    name: 'Flawless',
    earnedText: 'You finished a puzzle without a single mistake.',
    lockedText: 'Finish a puzzle without making any mistakes.',
  },
  {
    id: 'streak_7',
    name: 'One-Week Streak',
    earnedText: 'You finished the daily puzzle 7 days in a row.',
    lockedText: 'Finish the daily puzzle 7 days in a row, each on its own day.',
  },
  {
    id: 'streak_30',
    name: 'One-Month Streak',
    earnedText: 'You finished the daily puzzle 30 days in a row.',
    lockedText: 'Finish the daily puzzle 30 days in a row, each on its own day.',
  },
  {
    id: 'difficulty_novice',
    name: 'Novice Cleared',
    earnedText: 'You beat a Novice puzzle.',
    lockedText: 'Beat a Novice puzzle.',
  },
  {
    id: 'difficulty_skilled',
    name: 'Skilled Cleared',
    earnedText: 'You beat a Skilled puzzle.',
    lockedText: 'Beat a Skilled puzzle.',
  },
  {
    id: 'difficulty_advanced',
    name: 'Advanced Cleared',
    earnedText: 'You beat an Advanced puzzle.',
    lockedText: 'Beat an Advanced puzzle.',
  },
  {
    id: 'difficulty_expert',
    name: 'Expert Cleared',
    earnedText: 'You beat an Expert puzzle.',
    lockedText: 'Beat an Expert puzzle.',
  },
  {
    id: 'difficulty_fiendish',
    name: 'Fiendish Cleared',
    earnedText: 'You beat a Fiendish puzzle.',
    lockedText: 'Beat a Fiendish puzzle.',
  },
  {
    id: 'difficulty_ultimate',
    name: 'Ultimate Cleared',
    earnedText: 'You beat an Ultimate puzzle.',
    lockedText: 'Beat an Ultimate puzzle.',
  },
  {
    id: 'sudoku_x_win',
    name: 'X Marks the Spot',
    earnedText: 'You finished a Sudoku X puzzle.',
    lockedText: 'Finish a Sudoku X puzzle.',
  },
  badge('classic_win', 'The Original', 'Solve a Classic Sudoku.', 'You solved a Classic Sudoku.'),
  badge('killer_win', 'Cage Breaker', 'Solve a Killer Sudoku.', 'You solved a Killer Sudoku.'),
  badge('even_odd_win', 'Perfect Balance', 'Solve an Even/Odd Sudoku.', 'You solved an Even/Odd Sudoku.'),
  badge('windoku_win', 'Four Windows', 'Solve a Windoku.', 'You solved a Windoku.'),
  badge('all_rounder', 'All-Rounder', 'Solve all five puzzle types.', 'You solved all five puzzle types.'),
  ...PUZZLE_TYPES.map(({ id, name }) => badge(`specialist_${id}`, name + ' Specialist',
    `Solve 25 ${name} puzzles.`, `You solved 25 ${name} puzzles.`)),
  badge('clear_mind', 'Clear Mind', 'Finish a Free Play puzzle in Zen.', 'You solved a puzzle in Zen.'),
  badge('clean_sweep', 'Clean Sweep', 'Finish Expert or harder with no hints or mistakes.', 'You solved Expert or harder without hints or mistakes.'),
  badge('full_spectrum', 'Full Spectrum', 'Solve all six difficulty levels.', 'You solved all six difficulty levels.'),
  badge('solves_5', 'High Five', 'Solve 5 puzzles.', 'You solved 5 puzzles.'),
  badge('solves_25', 'Quarter Century', 'Solve 25 puzzles.', 'You solved 25 puzzles.'),
  badge('solves_100', 'Century Club', 'Solve 100 puzzles.', 'You solved 100 puzzles.'),
  badge('solves_250', '250 Strong', 'Solve 250 puzzles.', 'You solved 250 puzzles.'),
  badge('daily_7', 'Seven on the Calendar', 'Solve 7 different Daily dates.', 'You solved 7 Daily dates.'),
  badge('daily_30', 'Daily Regular', 'Solve 30 different Daily dates.', 'You solved 30 Daily dates.'),
  badge('daily_90', 'Calendar Collector', 'Solve 90 different Daily dates.', 'You solved 90 Daily dates.'),
  badge('weeks_4', 'Finding a Rhythm', 'Win 4 weekly challenges.', 'You won 4 weekly challenges.'),
  badge('weeks_12', 'Northern Lights', 'Win 12 weekly challenges.', 'You won 12 weekly challenges.'),
  badge('weeks_26', 'Sunset Cliffs', 'Win 26 weekly challenges.', 'You won 26 weekly challenges.'),
  badge('weeks_52', 'Starfall', 'Win 52 weekly challenges.', 'You won 52 weekly challenges.'),
  badge('gold_5', 'Gold Standard', 'Earn Gold in 5 different weeks.', 'You earned Gold in 5 weeks.'),
  badge('journey_singles', 'Only Choice', 'Master missing digits and singles.', 'You mastered missing digits and singles.'),
  badge('journey_locked', 'Locked In', 'Master pointing and claiming.', 'You used box and line overlaps in both directions.'),
  badge('journey_pairs', 'Pair Finder', 'Eliminate a candidate using a naked pair.', 'You used a pair to rule out a candidate.'),
  badge('journey_regions', 'Beyond the Box', 'Master Sudoku X and Windoku regions.', 'You mastered extra diagonals and windows.'),
  badge('journey_parity', 'Odd or Even', 'Use an Even/Odd marking to place a digit.', 'You placed a digit using parity.'),
  badge('journey_cages', 'Cage Solver', 'Complete a Killer cage.', 'You completed a Killer cage.'),
  badge('journey_complete', 'Journey Complete', 'Complete all six Journey chapters.', 'You completed every Journey chapter.'),
];

export const HONOUR_DEFS = [
  badge('solves_1000', 'Thousand Club', 'Solve 1,000 puzzles.', 'You solved 1,000 puzzles.'),
  badge('solves_5000', 'Five Thousand Club', 'Solve 5,000 puzzles.', 'You solved 5,000 puzzles.'),
];
export const ALL_AWARDS = [...ACHIEVEMENT_DEFS, ...HONOUR_DEFS];

export function achievementCategory(id: AchievementId) {
  if (id.startsWith('journey_')) return 'Journey';
  if (id.startsWith('weeks_') || id === 'gold_5') return 'Weekly Challenges';
  if (id.includes('daily') || id.startsWith('streak_')) return 'Daily Challenge';
  if (id.startsWith('difficulty_') || id === 'full_spectrum') return 'Difficulty';
  if (id === 'solves_1000' || id === 'solves_5000') return 'Lifetime Honours';
  if (id.startsWith('solves_')) return 'Total solves';
  if (id === 'all_rounder' || id.startsWith('specialist_') || PUZZLE_TYPES.some(t => t.badge === id)) return 'Puzzle types';
  return 'Solving skills';
}

/** Mirrors the `sudoku-x` id in ultimate/variants.ts — bucket keys store the raw id string. */
export const SUDOKU_X_VARIANT_ID = 'sudoku-x';

export const DIFFICULTY_ACHIEVEMENTS: ReadonlyArray<{ difficulty: string; id: AchievementId }> = [
  { difficulty: 'novice', id: 'difficulty_novice' },
  { difficulty: 'skilled', id: 'difficulty_skilled' },
  { difficulty: 'advanced', id: 'difficulty_advanced' },
  { difficulty: 'expert', id: 'difficulty_expert' },
  { difficulty: 'fiendish', id: 'difficulty_fiendish' },
  { difficulty: 'ultimate', id: 'difficulty_ultimate' },
];

// ---------------------------------------------------------------------------
// Persisted state (save slot `achievements_v1`)
// ---------------------------------------------------------------------------

export type AchievementUnlock = { unlockedAtMs: number };

export type AchievementsStateV1 = {
  v: 1;
  /**
   * Keyed loosely by string (not AchievementId) so a state written by a newer build with
   * extra badges survives a round-trip through this build unharmed.
   */
  unlocked: Record<string, AchievementUnlock>;
};

export function emptyAchievementsState(): AchievementsStateV1 {
  return { v: 1, unlocked: {} };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** Corrupt documents return null (caller falls back to empty); corrupt ENTRIES are dropped individually. */
export function parseAchievementsState(raw: unknown): AchievementsStateV1 | null {
  if (!isObject(raw)) return null;
  if (raw.v !== 1) return null;
  if (!isObject(raw.unlocked)) return null;
  const unlocked: Record<string, AchievementUnlock> = {};
  for (const [id, val] of Object.entries(raw.unlocked)) {
    if (!isObject(val)) continue;
    const t = val.unlockedAtMs;
    if (typeof t !== 'number' || !Number.isFinite(t)) continue;
    unlocked[id] = { unlockedAtMs: t };
  }
  return { v: 1, unlocked };
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

/**
 * Facts about a run that just completed, passed by the win-time caller. Everything here
 * already exists at the completion call site (see usePlayerStore.completePuzzle /
 * dailyCompletionPipeline) — no new recording is required.
 */
export type CompletedRunFacts = {
  mode: RunModeKey;
  variantId: string;
  difficulty?: string | null;
  mistakesCount: number;
  hintsUsedCount: number;
  completedAtMs: number;
  /** Set for daily runs; lets streak evaluation see a win the async pipeline has not indexed yet. */
  dailyDateKey?: string | null;
  rawTimeMs?: number;
  zen?: boolean;
  isReplay?: boolean;
  puzzleKey?: string;
};

/** A stable, compact identifier across devices, including Killer puzzles with no givens. */
export function puzzleFingerprint(board: {
  variantId: string;
  puzzle: readonly number[];
  givensMask: readonly boolean[];
  killerCages?: readonly { cells: readonly number[]; sum: number }[] | null;
}) {
  const digits = board.puzzle.map((digit, i) => board.givensMask[i] ? digit : 0).join('');
  const cages = board.killerCages?.map(c => c.sum + ':' + c.cells.join(',')).sort() ?? [];
  const key = [board.variantId, digits, ...cages].join('|');
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < key.length; i++) {
    a = Math.imul(a ^ key.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ key.charCodeAt(i), 0x5bd1e995);
  }
  return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
}

export type AchievementEvaluationInputs = {
  /** "First observed" unlock moment for proofs that carry no historical timestamp. */
  nowMs: number;
  stats: SudokuStatsV3 | null;
  dailyIndex: DailyCompletionIndexV1 | null;
  runFacts?: CompletedRunFacts | null;
};

export type ProvableUnlock = { id: AchievementId; unlockedAtMs: number };

const DAY_MS = 24 * 60 * 60 * 1000;

function decodeKeyPart(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

function finiteOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function minDefined(...candidates: Array<number | null>): number | null {
  let best: number | null = null;
  for (const c of candidates) {
    if (c == null) continue;
    best = best == null ? c : Math.min(best, c);
  }
  return best;
}

/**
 * Earliest moment in history a run of `targetLen` consecutive same-day daily completions
 * was achieved, or null. Same-day rule matches the streak model: archive replays
 * (completed on a different UTC day than the puzzle's date) never count.
 */
function streakReachedAtMs(byDateKey: Record<string, { completedAtMs?: number }>, targetLen: number): number | null {
  const days: Array<{ dayStartMs: number; completedAtMs: number }> = [];
  for (const [dateKey, entry] of Object.entries(byDateKey)) {
    if (!isSameDayCompletion(dateKey, entry)) continue;
    const dayStartMs = utcDayStartMs(dateKey);
    const completedAtMs = finiteOrNull(entry?.completedAtMs);
    if (dayStartMs == null || completedAtMs == null) continue;
    days.push({ dayStartMs, completedAtMs });
  }
  days.sort((a, b) => a.dayStartMs - b.dayStartMs);

  let runLen = 0;
  let prevDayStartMs: number | null = null;
  for (const day of days) {
    runLen = prevDayStartMs != null && day.dayStartMs === prevDayStartMs + DAY_MS ? runLen + 1 : 1;
    prevDayStartMs = day.dayStartMs;
    // First time the target length is reached is, by chronological walk, the earliest ever.
    if (runLen === targetLen) return day.completedAtMs;
  }
  return null;
}

/**
 * Every achievement the given data can currently prove, with the honest unlock moment:
 * the historical timestamp when one exists, otherwise `nowMs` (first observed).
 * Pure and idempotent — the service diffs this against persisted state.
 */
export function evaluateAchievements(inputs: AchievementEvaluationInputs): ProvableUnlock[] {
  const { nowMs } = inputs;
  const runFacts = inputs.runFacts?.mode === 'journey' || inputs.runFacts?.isReplay ? null : inputs.runFacts ?? null;
  const out: ProvableUnlock[] = [];
  const push = (id: AchievementId, unlockedAtMs: number | null) => {
    if (unlockedAtMs != null) out.push({ id, unlockedAtMs });
  };

  // --- Stats buckets: counters only (no timestamps → proofs unlock at nowMs). ---
  let anyCompletedFromStats = false;
  const difficultiesFromStats = new Set<string>();
  let sudokuXFromStats = false;
  if (inputs.stats) {
    for (const dev of Object.values(inputs.stats.devices)) {
      for (const [bucketKey, bucket] of Object.entries(dev.buckets)) {
        if (bucket.completedCount <= 0 || bucketKey.startsWith('journey::')) continue;
        anyCompletedFromStats = true;
        const parts = bucketKey.split('::');
        const variantId = decodeKeyPart(parts[1] ?? '');
        const difficulty = decodeKeyPart(parts[3] ?? 'unknown');
        // Legacy/migrated buckets carry difficulty 'unknown' and variantId 'legacy';
        // they count as wins but can never prove a specific difficulty or variant.
        difficultiesFromStats.add(difficulty);
        if (variantId === SUDOKU_X_VARIANT_ID) sudokuXFromStats = true;
      }
    }
  }

  // --- Daily completion index: real historical timestamps. ---
  // Merge the just-finished daily in case the async completion pipeline has not written it yet.
  const byDateKey: Record<string, { completedAtMs?: number; mistakesCount?: unknown; hintsUsedCount?: unknown }> = {
    ...((inputs.dailyIndex?.byDateKey ?? {}) as Record<string, { completedAtMs?: number }>),
  };
  if (runFacts && runFacts.mode === 'daily' && runFacts.dailyDateKey && byDateKey[runFacts.dailyDateKey] == null) {
    byDateKey[runFacts.dailyDateKey] = { completedAtMs: runFacts.completedAtMs };
  }

  let anyDailyEntry = false;
  let earliestDailyMs: number | null = null;
  let earliestDailyNoHintMs: number | null = null;
  let earliestDailyZeroMistakeMs: number | null = null;
  for (const entry of Object.values(byDateKey)) {
    if (!isObject(entry)) continue;
    anyDailyEntry = true;
    const t = finiteOrNull(entry.completedAtMs);
    if (t == null) continue;
    earliestDailyMs = minDefined(earliestDailyMs, t);
    // Only entries that explicitly recorded the per-run counter can prove these;
    // an absent counter proves nothing (older entries never stored it).
    if (entry.hintsUsedCount === 0) earliestDailyNoHintMs = minDefined(earliestDailyNoHintMs, t);
    if (entry.mistakesCount === 0) earliestDailyZeroMistakeMs = minDefined(earliestDailyZeroMistakeMs, t);
  }

  // --- The just-completed run: full per-run truth. ---
  const runMs = runFacts ? finiteOrNull(runFacts.completedAtMs) : null;

  // first_win: any completed puzzle, any mode.
  push(
    'first_win',
    minDefined(
      earliestDailyMs,
      runMs,
      anyCompletedFromStats || anyDailyEntry ? nowMs : null,
    ),
  );

  // first_daily: any daily completion (archive plays included — it is still a Daily Challenge).
  push(
    'first_daily',
    minDefined(
      earliestDailyMs,
      runFacts?.mode === 'daily' ? runMs : null,
      anyDailyEntry ? nowMs : null,
    ),
  );

  // no_hint_solve / zero_mistake_solve: per-run facts only. Deliberately NOT derived from
  // stats aggregate totals — migrated legacy data records completions with zeroed totals,
  // which would fake these unlocks.
  push(
    'no_hint_solve',
    minDefined(earliestDailyNoHintMs, runFacts && runFacts.hintsUsedCount === 0 ? runMs ?? nowMs : null),
  );
  push(
    'zero_mistake_solve',
    minDefined(earliestDailyZeroMistakeMs, runFacts && runFacts.mistakesCount === 0 ? runMs ?? nowMs : null),
  );

  // Streaks: historical walk over same-day completions.
  push('streak_7', streakReachedAtMs(byDateKey, 7));
  push('streak_30', streakReachedAtMs(byDateKey, 30));

  // Each difficulty beaten: bucket counters (first observed) or the run itself (real moment).
  for (const { difficulty, id } of DIFFICULTY_ACHIEVEMENTS) {
    push(
      id,
      minDefined(
        runFacts?.difficulty === difficulty ? runMs ?? nowMs : null,
        difficultiesFromStats.has(difficulty) ? nowMs : null,
      ),
    );
  }

  // Sudoku X win: bucket counters (first observed) or the run itself (real moment).
  push(
    'sudoku_x_win',
    minDefined(
      runFacts?.variantId === SUDOKU_X_VARIANT_ID ? runMs ?? nowMs : null,
      sudokuXFromStats ? nowMs : null,
    ),
  );

  if (runFacts?.mode === 'free' && runFacts.zen) push('clear_mind', runMs);
  if (runFacts && ['expert', 'fiendish', 'ultimate'].includes(runFacts.difficulty ?? '') &&
      runFacts.mistakesCount === 0 && runFacts.hintsUsedCount === 0) push('clean_sweep', runMs);

  return out;
}

/**
 * Fold provable unlocks into persisted state. An already-persisted unlock keeps its
 * original timestamp forever — unlock moments must never drift between visits.
 */
export function mergeUnlocks(
  state: AchievementsStateV1,
  provable: ProvableUnlock[],
): { next: AchievementsStateV1; newlyUnlocked: ProvableUnlock[] } {
  const newlyUnlocked: ProvableUnlock[] = [];
  let unlocked: Record<string, AchievementUnlock> | null = null;
  for (const p of provable) {
    if ((unlocked ?? state.unlocked)[p.id]) continue;
    if (unlocked == null) unlocked = { ...state.unlocked };
    unlocked[p.id] = { unlockedAtMs: p.unlockedAtMs };
    newlyUnlocked.push(p);
  }
  return { next: unlocked ? { v: 1, unlocked } : state, newlyUnlocked };
}

// ---------------------------------------------------------------------------
// Display helpers
// ---------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Local-time "Aug 12, 2026" (empty string for an unusable timestamp). */
export function formatUnlockDate(ms: number): string {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}
