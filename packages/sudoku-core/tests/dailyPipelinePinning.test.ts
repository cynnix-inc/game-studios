import { generateContractGated, generateUnique } from '../src/engine/generator';
import { getDailyDifficultyForDateKey, seedForDateKey } from '../src/engine/dailyDifficultySchedule';
import type { Difficulty } from '../src/engine/difficulty';

/**
 * DAILY INTEGRITY PIN — DO NOT WEAKEN OR DELETE.
 *
 * Production leaderboards depend on the daily puzzle for a given date staying
 * byte-identical across rebuilds. The daily pipeline (scripts/generate-daily-static.ts)
 * is:
 *
 *   difficulty = getDailyDifficultyForDateKey({ dateKey, policyVersion })
 *   seed       = seedForDateKey({ dateKey, policyVersion })
 *   puzzle     = try generateContractGated(difficulty, { seed, maxAttempts: 50 })
 *                catch generateUnique(difficulty, { seed, maxAttempts: 200 })
 *
 * The fixtures below were read from the puzzles shipped on disk at
 * apps/sudoku/public/puzzles/daily/daily/<dateKey>.json. If this test ever goes
 * red, a change has rewritten already-published dailies. Revert the change; do
 * not update the fixtures.
 */

const POLICY_VERSION = 'v1';

type DailyFixture = {
  dateKey: string;
  difficulty: Difficulty;
  puzzle: string;
  solution: string;
};

const FIXTURES: readonly DailyFixture[] = [
  {
    dateKey: '2026-08-01',
    difficulty: 'novice',
    puzzle:
      '500312900000000051980040000172006008348150060009080070206008437835001690094020800',
    solution:
      '567312984423869751981745326172936548348157269659284173216598437835471692794623815',
  },
  {
    dateKey: '2026-08-02',
    difficulty: 'skilled',
    puzzle:
      '000432908040600000802010600050807060084900001600120004038090406006080305005001000',
    solution:
      '561432978349678152872519643153847269284956731697123584738295416916784325425361897',
  },
  {
    dateKey: '2026-08-03',
    difficulty: 'advanced',
    puzzle:
      '000000030500063020460700001020005010601007080000001076096024000107000962850000000',
    solution:
      '278419635519863427463752891724685319631297584985341276396124758147538962852976143',
  },
  {
    dateKey: '2026-08-04',
    difficulty: 'advanced',
    puzzle:
      '000007008030000005850306790001790040500081960700004010065400000070003000300000170',
    solution:
      '216957438937148625854326791621795843543281967798634512165472389479813256382569174',
  },
  {
    dateKey: '2026-08-05',
    difficulty: 'advanced',
    puzzle:
      '568040700070089000049000000600007025857020300000003074090570000000000000702408003',
    solution:
      '568342719273189546149765238634817925857924361921653874396571482485236197712498653',
  },
];

/** Byte-for-byte replica of generatePuzzleForDateKey in scripts/generate-daily-static.ts. */
function generatePuzzleForDateKey(dateKey: string, difficulty: Difficulty) {
  const seed = seedForDateKey({ dateKey, policyVersion: POLICY_VERSION });
  try {
    return { generated: generateContractGated(difficulty, { seed, maxAttempts: 50 }), usedFallback: false };
  } catch {
    return { generated: generateUnique(difficulty, { seed, maxAttempts: 200 }), usedFallback: true };
  }
}

describe('daily pipeline pinning (policyVersion v1)', () => {
  test.each(FIXTURES.map((f) => [f.dateKey, f] as const))(
    '%s reproduces the shipped daily byte-for-byte',
    (_dateKey, fixture) => {
      const difficulty = getDailyDifficultyForDateKey({
        dateKey: fixture.dateKey,
        policyVersion: POLICY_VERSION,
      });
      expect(difficulty).toBe(fixture.difficulty);

      const { generated, usedFallback } = generatePuzzleForDateKey(fixture.dateKey, difficulty);

      // The daily path never reaches generateUnique: generateContractGated cannot
      // throw (its attempt-0 removal loop always yields a singles-solvable puzzle,
      // and singles-solvable implies a unique solution, so its uniqueness gate
      // always passes). This assertion is what makes it safe to change
      // generateUnique's per-seed output.
      expect(usedFallback).toBe(false);

      expect(generated.puzzle.join('')).toBe(fixture.puzzle);
      expect(generated.solution.join('')).toBe(fixture.solution);
    },
    30_000,
  );

  test('seedForDateKey is stable for the pinned dates', () => {
    // Literal pins so a change to fnv1a32 or the seed string format is caught here.
    expect(FIXTURES.map((f) => seedForDateKey({ dateKey: f.dateKey, policyVersion: POLICY_VERSION }))).toEqual([
      283876381, 233543524, 250321143, 199988286, 216765905,
    ]);
    // policyVersion defaults to 'v1'.
    expect(seedForDateKey({ dateKey: '2026-08-01' })).toBe(283876381);
  });
});
