import { runTotals, type CurrentStats } from './statsModel';

/**
 * Combine old per-device totals with the account's unique attempts.
 *
 * Buckets are keyed `mode::variantId::subVariantId::difficulty::zen` (URI-encoded parts,
 * see `makeRunBucketKey`). Everything returned here is derived ONLY from values the
 * stats service actually records — no invented metrics.
 */

export type StatsDifficultyRow = {
  /** Decoded difficulty key (e.g. 'novice'); 'unknown' for legacy/migrated buckets. */
  difficulty: string;
  startedCount: number;
  completedCount: number;
  /** Total time across completed runs in this difficulty (ms). */
  completedTimeMs: number;
  timedCompletedCount: number;
};

export type StatsSummary = {
  startedCount: number;
  completedCount: number;
  abandonedCount: number;
  /** Total recorded play time (completed + abandoned runs), ms. */
  playTimeMs: number;
  /** Total time across completed runs only, ms (for average solve time). */
  completedTimeMs: number;
  /** Some migrated buckets recorded solves but no elapsed times. */
  timedCompletedCount: number;
  mistakesCount: number;
  hintsUsedCount: number;
  /** Difficulties with recorded activity, ordered easiest → hardest, unknowns last. */
  byDifficulty: StatsDifficultyRow[];
};

const DIFFICULTY_ORDER = ['novice', 'skilled', 'advanced', 'expert', 'fiendish', 'ultimate'] as const;

function difficultySortKey(difficulty: string): [number, string] {
  const idx = (DIFFICULTY_ORDER as readonly string[]).indexOf(difficulty);
  return [idx === -1 ? DIFFICULTY_ORDER.length : idx, difficulty];
}

function decodeKeyPart(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

export function summarizeStats(stats: CurrentStats, opts: { includeZen: boolean; mode?: 'free' | 'daily' }): StatsSummary {
  let startedCount = 0;
  let completedCount = 0;
  let abandonedCount = 0;
  let playTimeMs = 0;
  let completedTimeMs = 0;
  let timedCompletedCount = 0;
  let mistakesCount = 0;
  let hintsUsedCount = 0;
  const byDifficultyMap = new Map<string, StatsDifficultyRow>();

  for (const dev of [...Object.values(stats.devices), runTotals(stats)]) {
    for (const [bucketKey, bucket] of Object.entries(dev.buckets)) {
      const parts = bucketKey.split('::');
      if (opts.mode && parts[0] !== opts.mode) continue;
      const isZen = (parts[4] ?? '0') === '1';
      if (!opts.includeZen && isZen) continue;

      startedCount += bucket.startedCount;
      completedCount += bucket.completedCount;
      abandonedCount += bucket.abandonedCount;
      playTimeMs += bucket.completed.totalTimeMs + bucket.abandoned.totalTimeMs;
      completedTimeMs += bucket.completed.totalTimeMs;
      const timed = bucket.completed.totalTimeMs > 0 ? bucket.completedCount : 0;
      timedCompletedCount += timed;
      mistakesCount += bucket.completed.totalMistakesCount + bucket.abandoned.totalMistakesCount;
      hintsUsedCount += bucket.completed.totalHintsUsedCount + bucket.abandoned.totalHintsUsedCount;

      const difficulty = decodeKeyPart(parts[3] ?? 'unknown');
      const row = byDifficultyMap.get(difficulty) ?? {
        difficulty,
        startedCount: 0,
        completedCount: 0,
        completedTimeMs: 0,
        timedCompletedCount: 0,
      };
      row.startedCount += bucket.startedCount;
      row.completedCount += bucket.completedCount;
      row.completedTimeMs += bucket.completed.totalTimeMs;
      row.timedCompletedCount += timed;
      byDifficultyMap.set(difficulty, row);
    }
  }

  const byDifficulty = [...byDifficultyMap.values()]
    .filter((r) => r.startedCount > 0 || r.completedCount > 0)
    .sort((a, b) => {
      const [ai, an] = difficultySortKey(a.difficulty);
      const [bi, bn] = difficultySortKey(b.difficulty);
      if (ai !== bi) return ai - bi;
      return an.localeCompare(bn);
    });

  return {
    startedCount,
    completedCount,
    abandonedCount,
    playTimeMs,
    completedTimeMs,
    timedCompletedCount,
    mistakesCount,
    hintsUsedCount,
    byDifficulty,
  };
}

/** Completed / started, as a whole percent (0 when nothing started). */
export function winRatePct(summary: Pick<StatsSummary, 'startedCount' | 'completedCount'>): number {
  if (summary.startedCount <= 0) return 0;
  return Math.round((summary.completedCount / summary.startedCount) * 100);
}
