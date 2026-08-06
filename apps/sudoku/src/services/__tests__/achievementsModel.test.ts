import {
  ACHIEVEMENT_DEFS,
  emptyAchievementsState,
  evaluateAchievements,
  formatUnlockDate,
  mergeUnlocks,
  parseAchievementsState,
  type AchievementEvaluationInputs,
  type ProvableUnlock,
} from '../achievementsModel';
import type { BucketAggV3, RunAggV3, SudokuStatsV3 } from '../statsModel';
import type { DailyCompletionIndexV1 } from '../dailyCompletion';

const NOW_MS = Date.UTC(2026, 7, 10, 15); // 2026-08-10T15:00Z

function emptyRunAgg(): RunAggV3 {
  return {
    totalTimeMs: 0,
    totalSetCount: 0,
    totalClearCount: 0,
    totalNoteAddCount: 0,
    totalNoteRemoveCount: 0,
    totalMistakesCount: 0,
    totalHintsUsedCount: 0,
    hintBreakdown: {},
  };
}

function bucket(overrides: Partial<Omit<BucketAggV3, 'completed'>> & { completed?: Partial<RunAggV3> }): BucketAggV3 {
  return {
    startedCount: 0,
    completedCount: 0,
    abandonedCount: 0,
    abandoned: emptyRunAgg(),
    ...overrides,
    completed: { ...emptyRunAgg(), ...(overrides.completed ?? {}) },
  };
}

function statsWith(buckets: Record<string, BucketAggV3>): SudokuStatsV3 {
  return {
    schemaVersion: 3,
    kind: 'sudoku_stats',
    updatedAtMs: 1,
    updatedByDeviceId: 'device-a',
    devices: { 'device-a': { updatedAtMs: 1, buckets, daily: { rankedCount: 0, replayCount: 0 } } },
  };
}

/** completedAtMs at UTC noon of the given date key (a same-day completion). */
function sameDayMs(dateKey: string): number {
  return Date.parse(`${dateKey}T12:00:00.000Z`);
}

function dailyIndexOf(byDateKey: DailyCompletionIndexV1['byDateKey']): DailyCompletionIndexV1 {
  return { v: 1, byDateKey };
}

function evaluate(partial: Partial<AchievementEvaluationInputs>): ProvableUnlock[] {
  return evaluateAchievements({ nowMs: NOW_MS, stats: null, dailyIndex: null, runFacts: null, ...partial });
}

function byId(unlocks: ProvableUnlock[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const u of unlocks) out[u.id] = u.unlockedAtMs;
  return out;
}

describe('evaluateAchievements — nothing recorded', () => {
  test('empty inputs prove nothing', () => {
    expect(evaluate({})).toEqual([]);
  });
});

describe('evaluateAchievements — daily completion index (retroactive, historical timestamps)', () => {
  test('one same-day daily completion proves first_win and first_daily at its historical moment', () => {
    const t = sameDayMs('2026-08-01');
    const got = byId(evaluate({ dailyIndex: dailyIndexOf({ '2026-08-01': { completedAtMs: t } }) }));
    expect(got.first_win).toBe(t);
    expect(got.first_daily).toBe(t);
    expect(got.streak_7).toBeUndefined();
    expect(got.no_hint_solve).toBeUndefined();
    expect(got.zero_mistake_solve).toBeUndefined();
  });

  test('7 consecutive same-day completions unlock streak_7 at the 7th day; not streak_30', () => {
    const byDateKey: DailyCompletionIndexV1['byDateKey'] = {};
    for (let d = 1; d <= 7; d++) {
      const key = `2026-08-0${d}`;
      byDateKey[key] = { completedAtMs: sameDayMs(key) };
    }
    const got = byId(evaluate({ dailyIndex: dailyIndexOf(byDateKey) }));
    expect(got.streak_7).toBe(sameDayMs('2026-08-07'));
    expect(got.streak_30).toBeUndefined();
    // first_daily is the EARLIEST completion, not the latest.
    expect(got.first_daily).toBe(sameDayMs('2026-08-01'));
  });

  test('a gap breaks the streak', () => {
    const byDateKey: DailyCompletionIndexV1['byDateKey'] = {};
    for (const key of ['2026-08-01', '2026-08-02', '2026-08-03', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08']) {
      byDateKey[key] = { completedAtMs: sameDayMs(key) };
    }
    const got = byId(evaluate({ dailyIndex: dailyIndexOf(byDateKey) }));
    expect(got.streak_7).toBeUndefined();
  });

  test('archive replays count for first_daily but never for streaks', () => {
    // Six days completed live, plus the missing 7th day played later as an archive replay.
    const byDateKey: DailyCompletionIndexV1['byDateKey'] = {};
    for (let d = 1; d <= 6; d++) {
      const key = `2026-08-0${d}`;
      byDateKey[key] = { completedAtMs: sameDayMs(key) };
    }
    byDateKey['2026-08-07'] = { completedAtMs: sameDayMs('2026-08-09') }; // played 2 days late
    const got = byId(evaluate({ dailyIndex: dailyIndexOf(byDateKey) }));
    expect(got.streak_7).toBeUndefined();
    expect(got.first_daily).toBe(sameDayMs('2026-08-01'));
  });

  test('30 consecutive days unlock both streaks, each at the day the length was reached', () => {
    const byDateKey: DailyCompletionIndexV1['byDateKey'] = {};
    const day1 = Date.parse('2026-07-01T00:00:00.000Z');
    for (let i = 0; i < 30; i++) {
      const key = new Date(day1 + i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      byDateKey[key] = { completedAtMs: sameDayMs(key) };
    }
    const got = byId(evaluate({ dailyIndex: dailyIndexOf(byDateKey) }));
    expect(got.streak_7).toBe(sameDayMs('2026-07-07'));
    expect(got.streak_30).toBe(sameDayMs('2026-07-30'));
  });

  test('per-run counters on daily entries prove no-hint / zero-mistake at their historical moment', () => {
    const t1 = sameDayMs('2026-08-01');
    const t2 = sameDayMs('2026-08-02');
    const got = byId(
      evaluate({
        dailyIndex: dailyIndexOf({
          '2026-08-01': { completedAtMs: t1, hintsUsedCount: 0, mistakesCount: 2 },
          '2026-08-02': { completedAtMs: t2, hintsUsedCount: 3, mistakesCount: 0 },
        }),
      }),
    );
    expect(got.no_hint_solve).toBe(t1);
    expect(got.zero_mistake_solve).toBe(t2);
  });

  test('daily entries WITHOUT per-run counters prove neither (older entries never recorded them)', () => {
    const got = byId(evaluate({ dailyIndex: dailyIndexOf({ '2026-08-01': { completedAtMs: sameDayMs('2026-08-01') } }) }));
    expect(got.no_hint_solve).toBeUndefined();
    expect(got.zero_mistake_solve).toBeUndefined();
  });
});

describe('evaluateAchievements — stats buckets (retroactive counters, first-observed timestamps)', () => {
  test('a completed classic bucket proves first_win and its difficulty at nowMs', () => {
    const stats = statsWith({
      'free::classic::classic%3A9x9::skilled::0': bucket({ completedCount: 1, completed: { totalMistakesCount: 4, totalHintsUsedCount: 2 } }),
    });
    const got = byId(evaluate({ stats }));
    expect(got.first_win).toBe(NOW_MS);
    expect(got.difficulty_skilled).toBe(NOW_MS);
    expect(got.difficulty_novice).toBeUndefined();
    expect(got.sudoku_x_win).toBeUndefined();
  });

  test('a Sudoku X bucket proves sudoku_x_win (zen runs included)', () => {
    const stats = statsWith({
      'free::sudoku-x::sudoku-x%3A9x9::novice::1': bucket({ completedCount: 2, completed: { totalMistakesCount: 1 } }),
    });
    const got = byId(evaluate({ stats }));
    expect(got.sudoku_x_win).toBe(NOW_MS);
    expect(got.difficulty_novice).toBe(NOW_MS);
  });

  test('HONESTY: migrated legacy buckets (zeroed aggregates) cannot fake no-hint / zero-mistake / difficulty / variant', () => {
    // Exactly what migrateV1ToV3 produces: real completions, all-zero aggregates.
    const stats = statsWith({
      'free::legacy::none::unknown::0': bucket({ completedCount: 5 }),
    });
    const got = byId(evaluate({ stats }));
    expect(got.first_win).toBe(NOW_MS); // the completions themselves are real wins
    expect(got.no_hint_solve).toBeUndefined();
    expect(got.zero_mistake_solve).toBeUndefined();
    expect(got.sudoku_x_win).toBeUndefined();
    for (const def of ACHIEVEMENT_DEFS) {
      if (def.id.startsWith('difficulty_')) expect(got[def.id]).toBeUndefined();
    }
  });

  test('a genuinely hint-free bucket still does NOT prove no_hint_solve (aggregate zeros are not trusted)', () => {
    const stats = statsWith({
      'free::classic::classic%3A9x9::novice::0': bucket({ completedCount: 3 }), // zero totals
    });
    const got = byId(evaluate({ stats }));
    expect(got.no_hint_solve).toBeUndefined();
    expect(got.zero_mistake_solve).toBeUndefined();
    expect(got.difficulty_novice).toBe(NOW_MS);
  });
});

describe('evaluateAchievements — runFacts (forward-only unlocks at the real win moment)', () => {
  test('a clean expert win proves first_win, no-hint, zero-mistake and the difficulty at completedAtMs', () => {
    const t = NOW_MS - 5_000;
    const got = byId(
      evaluate({
        runFacts: {
          mode: 'free',
          variantId: 'classic',
          difficulty: 'expert',
          mistakesCount: 0,
          hintsUsedCount: 0,
          completedAtMs: t,
        },
      }),
    );
    expect(got.first_win).toBe(t);
    expect(got.no_hint_solve).toBe(t);
    expect(got.zero_mistake_solve).toBe(t);
    expect(got.difficulty_expert).toBe(t);
    expect(got.first_daily).toBeUndefined();
  });

  test('a Sudoku X win proves sudoku_x_win; hints/mistakes above zero prove nothing extra', () => {
    const t = NOW_MS - 5_000;
    const got = byId(
      evaluate({
        runFacts: {
          mode: 'free',
          variantId: 'sudoku-x',
          difficulty: 'novice',
          mistakesCount: 2,
          hintsUsedCount: 1,
          completedAtMs: t,
        },
      }),
    );
    expect(got.sudoku_x_win).toBe(t);
    expect(got.no_hint_solve).toBeUndefined();
    expect(got.zero_mistake_solve).toBeUndefined();
  });

  test('a just-won daily joins the streak walk even before the async pipeline indexes it', () => {
    const byDateKey: DailyCompletionIndexV1['byDateKey'] = {};
    for (let d = 1; d <= 6; d++) {
      const key = `2026-08-0${d}`;
      byDateKey[key] = { completedAtMs: sameDayMs(key) };
    }
    const t7 = sameDayMs('2026-08-07');
    const got = byId(
      evaluate({
        dailyIndex: dailyIndexOf(byDateKey),
        runFacts: {
          mode: 'daily',
          variantId: 'classic',
          difficulty: 'skilled',
          mistakesCount: 1,
          hintsUsedCount: 0,
          completedAtMs: t7,
          dailyDateKey: '2026-08-07',
        },
      }),
    );
    expect(got.streak_7).toBe(t7);
    expect(got.first_daily).toBe(sameDayMs('2026-08-01'));
  });
});

describe('parseAchievementsState', () => {
  test('rejects corrupt documents', () => {
    expect(parseAchievementsState(null)).toBeNull();
    expect(parseAchievementsState('garbage')).toBeNull();
    expect(parseAchievementsState({ v: 2, unlocked: {} })).toBeNull();
    expect(parseAchievementsState({ v: 1 })).toBeNull();
  });

  test('drops corrupt entries individually, keeps valid ones (including unknown future ids)', () => {
    const parsed = parseAchievementsState({
      v: 1,
      unlocked: {
        first_win: { unlockedAtMs: 123 },
        streak_7: { unlockedAtMs: 'nope' },
        future_badge_from_v2: { unlockedAtMs: 456 },
        broken: null,
      },
    });
    expect(parsed).toEqual({
      v: 1,
      unlocked: { first_win: { unlockedAtMs: 123 }, future_badge_from_v2: { unlockedAtMs: 456 } },
    });
  });
});

describe('mergeUnlocks', () => {
  test('adds only new unlocks and never rewrites an existing timestamp', () => {
    const state = { v: 1 as const, unlocked: { first_win: { unlockedAtMs: 100 } } };
    const { next, newlyUnlocked } = mergeUnlocks(state, [
      { id: 'first_win', unlockedAtMs: 50 }, // earlier "proof" must not move the persisted moment
      { id: 'first_daily', unlockedAtMs: 200 },
    ]);
    expect(newlyUnlocked).toEqual([{ id: 'first_daily', unlockedAtMs: 200 }]);
    expect(next.unlocked.first_win).toEqual({ unlockedAtMs: 100 });
    expect(next.unlocked.first_daily).toEqual({ unlockedAtMs: 200 });
  });

  test('no changes returns the same state object (no pointless persistence)', () => {
    const state = emptyAchievementsState();
    const { next, newlyUnlocked } = mergeUnlocks(state, []);
    expect(next).toBe(state);
    expect(newlyUnlocked).toEqual([]);
  });
});

describe('formatUnlockDate', () => {
  test('formats a local-time date plainly', () => {
    // Built from local components so the expectation holds in any timezone.
    expect(formatUnlockDate(new Date(2026, 7, 12, 12).getTime())).toBe('Aug 12, 2026');
  });

  test('degrades to empty for unusable input', () => {
    expect(formatUnlockDate(Number.NaN)).toBe('');
  });
});
