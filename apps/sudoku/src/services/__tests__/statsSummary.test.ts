import type { BucketAggV3, RunAggV3, SudokuStatsV3 } from '../statsModel';
import { summarizeStats, winRatePct } from '../statsSummary';

function run(partial: Partial<RunAggV3> = {}): RunAggV3 {
  return {
    totalTimeMs: 0,
    totalSetCount: 0,
    totalClearCount: 0,
    totalNoteAddCount: 0,
    totalNoteRemoveCount: 0,
    totalMistakesCount: 0,
    totalHintsUsedCount: 0,
    hintBreakdown: {},
    ...partial,
  };
}

function bucket(partial: Partial<BucketAggV3> = {}): BucketAggV3 {
  return {
    startedCount: 0,
    completedCount: 0,
    abandonedCount: 0,
    completed: run(),
    abandoned: run(),
    ...partial,
  };
}

function stats(buckets: Record<string, BucketAggV3>): SudokuStatsV3 {
  return {
    schemaVersion: 3,
    kind: 'sudoku_stats',
    updatedAtMs: 1,
    updatedByDeviceId: 'dev1',
    devices: { dev1: { updatedAtMs: 1, buckets, daily: { rankedCount: 0, replayCount: 0 } } },
  };
}

describe('summarizeStats', () => {
  test('empty stats summarize to zeros with no difficulty rows', () => {
    const s = summarizeStats(stats({}), { includeZen: true });
    expect(s.startedCount).toBe(0);
    expect(s.completedCount).toBe(0);
    expect(s.playTimeMs).toBe(0);
    expect(s.byDifficulty).toEqual([]);
    expect(winRatePct(s)).toBe(0);
  });

  test('aggregates totals and per-difficulty rows across buckets', () => {
    const s = summarizeStats(
      stats({
        'free::classic-9x9::none::novice::0': bucket({
          startedCount: 4,
          completedCount: 3,
          abandonedCount: 1,
          completed: run({ totalTimeMs: 300_000, totalMistakesCount: 2, totalHintsUsedCount: 1 }),
          abandoned: run({ totalTimeMs: 60_000, totalMistakesCount: 1 }),
        }),
        'daily::classic-9x9::none::expert::0': bucket({
          startedCount: 2,
          completedCount: 1,
          completed: run({ totalTimeMs: 900_000 }),
        }),
      }),
      { includeZen: true },
    );

    expect(s.startedCount).toBe(6);
    expect(s.completedCount).toBe(4);
    expect(s.abandonedCount).toBe(1);
    expect(s.playTimeMs).toBe(1_260_000);
    expect(s.completedTimeMs).toBe(1_200_000);
    expect(s.mistakesCount).toBe(3);
    expect(s.hintsUsedCount).toBe(1);

    // Ordered easiest → hardest.
    expect(s.byDifficulty.map((r) => r.difficulty)).toEqual(['novice', 'expert']);
    expect(s.byDifficulty[0]).toEqual({
      difficulty: 'novice', startedCount: 4, completedCount: 3, completedTimeMs: 300_000, timedCompletedCount: 3,
    });
    expect(winRatePct(s)).toBe(67);
  });

  test('excludes zen buckets when includeZen is false', () => {
    const buckets = {
      'free::classic-9x9::none::novice::0': bucket({ startedCount: 2, completedCount: 2 }),
      'free::classic-9x9::none::novice::1': bucket({ startedCount: 5, completedCount: 5 }),
    };
    const withZen = summarizeStats(stats(buckets), { includeZen: true });
    const withoutZen = summarizeStats(stats(buckets), { includeZen: false });

    expect(withZen.completedCount).toBe(7);
    expect(withoutZen.completedCount).toBe(2);
    expect(withoutZen.byDifficulty[0]?.startedCount).toBe(2);
  });

  test('mode filters apply to the totals, elapsed time and difficulty rows together', () => {
    const records = stats({
      'free::classic::none::novice::0': bucket({ startedCount: 3, completedCount: 1, abandonedCount: 1 }),
      'free::killer::none::novice::1': bucket({ startedCount: 4, completedCount: 4 }),
      'daily::classic::none::skilled::0': bucket({
        startedCount: 2, completedCount: 2, completed: run({ totalTimeMs: 50_000 }),
      }),
    });
    const free = summarizeStats(records, { mode: 'free', includeZen: false });
    expect(free).toMatchObject({ startedCount: 3, completedCount: 1, abandonedCount: 1, playTimeMs: 0 });
    expect(free.byDifficulty.map((d) => d.difficulty)).toEqual(['novice']);
    const daily = summarizeStats(records, { mode: 'daily', includeZen: true });
    expect(daily).toMatchObject({ startedCount: 2, completedCount: 2, playTimeMs: 50_000 });
    expect(daily.byDifficulty.map((d) => d.difficulty)).toEqual(['skilled']);
    expect(summarizeStats(records, { mode: 'free', includeZen: true }).completedCount).toBe(5);
  });

  test('older completions without times still count as solves but do not lower the average', () => {
    const summary = summarizeStats(stats({
      'free::legacy::none::unknown::0': bucket({ completedCount: 20 }),
      'free::classic::none::skilled::0': bucket({
        startedCount: 3, completedCount: 2, completed: run({ totalTimeMs: 480_000 }),
      }),
    }), { includeZen: true });
    expect(summary.completedCount).toBe(22);
    expect(summary.timedCompletedCount).toBe(2);
    expect(summary.completedTimeMs / summary.timedCompletedCount).toBe(240_000);
    expect(summary.byDifficulty[1]?.timedCompletedCount).toBe(0);
  });

  test('unknown difficulties sort after known ones', () => {
    const s = summarizeStats(
      stats({
        'free::legacy::none::unknown::0': bucket({ startedCount: 1 }),
        'free::classic-9x9::none::ultimate::0': bucket({ startedCount: 1 }),
      }),
      { includeZen: true },
    );
    expect(s.byDifficulty.map((r) => r.difficulty)).toEqual(['ultimate', 'unknown']);
  });
});
