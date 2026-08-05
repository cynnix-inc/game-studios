import { getDailyDifficultyForDateKey, seedForDateKey } from '../src/engine/dailyDifficultySchedule';
import { generateRatedFreePlay } from '../src/engine/generatorRated';
import { rate } from '../src/engine/techniqueSolver/rate';
import {
  tierRank,
  TIER_SIGNATURE_TECHNIQUES,
  TIERS_WITH_CERTIFIABLE_SIGNATURE,
} from '../src/engine/techniqueSolver/contract';
import type { Difficulty } from '../src/engine/difficulty';

/**
 * DAILY INTEGRITY PIN — DO NOT WEAKEN OR DELETE.
 *
 * ── Deliberate break from v1, 2026-08-05 ──────────────────────────────────────
 * This test used to pin the policyVersion **v1** pipeline, whose puzzles came
 * from the singles-only `generateContractGated` and whose difficulty label came
 * from the schedule alone — the label was never checked against the puzzle, so
 * an "Expert" day routinely shipped a board solvable with singles.
 *
 * On 2026-08-05 the owner explicitly decided that historical dailies do NOT need
 * preserving, and that every daily (past and future) should be regenerated under
 * **v2**, where the puzzle is certified at the difficulty it is labelled with.
 * The v1 puzzles no longer ship; leaderboard scores recorded against them refer
 * to puzzles that no longer exist, and that was accepted knowingly. The fixtures
 * below were therefore REPLACED, not repaired.
 *
 * That was a one-time, owner-approved break. This test's job is unchanged: it
 * catches ACCIDENTAL rewrites of already-published dailies. If it goes red
 * without an equally explicit decision behind it, a change has silently rewritten
 * live dailies — revert the change, do not update the fixtures.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The daily pipeline (scripts/generate-daily-static.ts) under v2 is:
 *
 *   difficulty = getDailyDifficultyForDateKey({ dateKey, policyVersion: 'v2' })
 *   baseSeed   = seedForDateKey({ dateKey, policyVersion: 'v2' })
 *   for round = 0.. :
 *     seedString = `daily:v2:${dateKey}:${baseSeed.toString(36)}:r${round}`
 *     candidate  = generateRatedFreePlay(difficulty, { seedString, maxAttempts: V2_ATTEMPTS[difficulty] })
 *     accept when candidate.tierGateSatisfied AND an independent uncapped
 *     re-rating of the puzzle alone says it is exactly `difficulty`
 *
 * The fixtures below were read from the puzzles shipped on disk at
 * apps/sudoku/public/puzzles/daily/daily/<dateKey>.json. They cover one date per
 * tier the v2 schedule produces, and 2026-07-07 deliberately pins a date that
 * needs a second seed round — so the retry ladder itself is pinned, not just the
 * happy path.
 */

const POLICY_VERSION = 'v2';

/**
 * Byte-for-byte replica of V2_ATTEMPTS_PER_ROUND in
 * scripts/generate-daily-static.ts. Pinned here as literals for the same reason
 * they are pinned there: the attempt budget is part of the puzzle's identity.
 */
const V2_ATTEMPTS_PER_ROUND: Readonly<Record<Difficulty, number>> = {
  novice: 12,
  skilled: 32,
  advanced: 384,
  expert: 512,
  fiendish: 96,
  ultimate: 512,
};

const V2_MAX_ROUNDS = 50;

type DailyFixture = {
  dateKey: string;
  difficulty: Difficulty;
  puzzle: string;
  solution: string;
  /** Deterministic seed rounds this date consumes; 1 means it certified first try. */
  rounds: number;
};

const FIXTURES: readonly DailyFixture[] = [
  {
    dateKey: '2026-07-06',
    difficulty: 'advanced',
    puzzle:
      '060800070810000003002640000040019000009000500200500009900082006000736050000000008',
    solution:
      '365891274814275693792643185547319862639428517281567439953182746428736951176954328',
    rounds: 1,
  },
  {
    dateKey: '2026-07-07',
    difficulty: 'skilled',
    puzzle:
      '000300009700508000032600010913000508275000100006001020007180406591004000000000000',
    solution:
      '154372689769518342832649715913426578275893164486751923327185496591264837648937251',
    rounds: 2,
  },
  {
    dateKey: '2026-07-13',
    difficulty: 'novice',
    puzzle:
      '005600832403100076000300050200005390506000000834010060948500703057003620360971500',
    solution:
      '715694832483152976629387451271465398596238147834719265948526713157843629362971584',
    rounds: 1,
  },
  {
    dateKey: '2026-07-16',
    difficulty: 'expert',
    puzzle:
      '000408010020760000045390000650084000091000000000000700002900600009005080300000009',
    solution:
      '976458312823761945145392867657284193291673458438519726582947631769135284314826579',
    rounds: 1,
  },
  {
    dateKey: '2026-07-17',
    difficulty: 'fiendish',
    puzzle:
      '900000005460000020000000019000400000370160000009000032000030046000002500010870003',
    solution:
      '921386475467915328853247619185423967372169854649758132298531746734692581516874293',
    rounds: 1,
  },
];

/**
 * Byte-for-byte replica of `certifiesAt` in scripts/generate-daily-static.ts:
 * the honesty check, run on the puzzle alone with no tier cap.
 */
function certifiesAt(puzzle: ReadonlyArray<number>, difficulty: Difficulty): boolean {
  const rating = rate(puzzle, { checkUniqueness: true });
  if (TIERS_WITH_CERTIFIABLE_SIGNATURE.includes(difficulty)) {
    if (!rating.ok || rating.tier !== difficulty) return false;
    const signatures = TIER_SIGNATURE_TECHNIQUES[difficulty];
    return rating.techniquesUsed.some((id) => signatures.has(id));
  }
  return rating.reason === 'beyond_implemented_techniques' && tierRank(rating.tierFloor) <= tierRank(difficulty);
}

/** Byte-for-byte replica of generatePuzzleForDateKeyV2 in scripts/generate-daily-static.ts. */
function generatePuzzleForDateKey(dateKey: string, difficulty: Difficulty) {
  const baseSeed = seedForDateKey({ dateKey, policyVersion: POLICY_VERSION });
  for (let round = 0; round < V2_MAX_ROUNDS; round++) {
    const seedString = `daily:${POLICY_VERSION}:${dateKey}:${(baseSeed >>> 0).toString(36)}:r${round}`;
    const candidate = generateRatedFreePlay(difficulty, {
      seedString,
      maxAttempts: V2_ATTEMPTS_PER_ROUND[difficulty],
    });
    if (candidate.tierGateSatisfied && certifiesAt(candidate.puzzle, difficulty)) {
      return { generated: candidate, rounds: round + 1 };
    }
  }
  throw new Error(`no ${difficulty} puzzle certified for ${dateKey} in ${V2_MAX_ROUNDS} rounds`);
}

describe('daily pipeline pinning (policyVersion v2)', () => {
  test.each(FIXTURES.map((f) => [f.dateKey, f] as const))(
    '%s reproduces the shipped daily byte-for-byte',
    (_dateKey, fixture) => {
      const difficulty = getDailyDifficultyForDateKey({
        dateKey: fixture.dateKey,
        policyVersion: POLICY_VERSION,
      });
      expect(difficulty).toBe(fixture.difficulty);

      const { generated, rounds } = generatePuzzleForDateKey(fixture.dateKey, difficulty);

      expect(generated.puzzle.join('')).toBe(fixture.puzzle);
      expect(generated.solution.join('')).toBe(fixture.solution);
      // The number of deterministic seed rounds is part of the pin: a change that
      // shifted which round certifies would change the shipped puzzle too.
      expect(rounds).toBe(fixture.rounds);
    },
    60_000,
  );

  test.each(FIXTURES.map((f) => [f.dateKey, f] as const))(
    '%s ships a puzzle that re-rates at its label',
    (_dateKey, fixture) => {
      // The honesty guarantee, checked against the FIXTURE rather than against
      // freshly generated output: whatever the generator does, the bytes we
      // publish for this date must earn the difficulty printed on them.
      const puzzle = Array.from(fixture.puzzle, (ch) => Number(ch));
      const rating = rate(puzzle, { checkUniqueness: true });

      expect(rating.ok).toBe(true);
      expect(rating.tier).toBe(fixture.difficulty);
      const signatures = TIER_SIGNATURE_TECHNIQUES[fixture.difficulty];
      expect(rating.techniquesUsed.some((id) => signatures.has(id))).toBe(true);
      expect(certifiesAt(puzzle, fixture.difficulty)).toBe(true);
    },
    30_000,
  );

  test('seedForDateKey is stable for the pinned dates', () => {
    // Literal pins so a change to fnv1a32 or the seed string format is caught here.
    expect(FIXTURES.map((f) => seedForDateKey({ dateKey: f.dateKey, policyVersion: POLICY_VERSION }))).toEqual([
      1640261780, 1657039399, 1724296970, 1673964113, 1657186494,
    ]);
    // The v1 seed space is untouched by the v2 switch; policyVersion defaults to 'v1'.
    expect(seedForDateKey({ dateKey: '2026-08-01' })).toBe(283876381);
    expect(seedForDateKey({ dateKey: '2026-08-01', policyVersion: 'v1' })).toBe(283876381);
  });
});
