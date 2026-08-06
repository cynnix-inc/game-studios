import { generateRatedX } from '../../src/engine/variants/xGenerator';
import { countXSolutionsUpTo2 } from '../../src/engine/variants/xSolve';
import { isXSolved } from '../../src/engine/variants/xConstraints';
import { rateX } from '../../src/engine/techniqueSolver/rate';
import { TIER_SIGNATURE_TECHNIQUES } from '../../src/engine/techniqueSolver/contract';
import type { Difficulty } from '../../src/engine/difficulty';

/**
 * Rated Sudoku X generation.
 *
 * Expert is deliberately absent here: its median generation time is ~1.2s with
 * a multi-second tail (fish are rare on X boards — the budget table on
 * `DEFAULT_X_ATTEMPTS` carries the measurements), which is calibration
 * territory, not unit-test territory. The tiers below all generate in well
 * under a second per seed.
 */
const CHEAP_TIERS: readonly Difficulty[] = ['novice', 'skilled', 'advanced', 'fiendish', 'ultimate'];

describe('generateRatedX', () => {
  test('certifies its tier by solve log, with X-unique boards whose givens match the solution', () => {
    for (const tier of CHEAP_TIERS) {
      const p = generateRatedX(tier, { seedString: `xgr-test-${tier}` });

      // The hard guarantees, gate or no gate.
      expect(p.variant).toBe('sudoku-x');
      expect(countXSolutionsUpTo2(p.puzzle)).toBe(1);
      expect(isXSolved(p.solution)).toBe(true);
      for (let i = 0; i < 81; i++) {
        if (p.puzzle[i] !== 0) expect(p.puzzle[i]).toBe(p.solution[i]);
        expect(p.givensMask[i]).toBe(p.puzzle[i] !== 0);
      }
      expect(p.clueCount).toBe(p.puzzle.filter((v) => v !== 0).length);

      // The bench (24 seeds per tier) certified 24/24 on these tiers, so a
      // gate miss on a pinned seed is a regression, not bad luck.
      expect(p.tierGateSatisfied).toBe(true);
      expect(p.rating.ok).toBe(true);
      expect(p.rating.tier).toBe(tier);
      const signatures = TIER_SIGNATURE_TECHNIQUES[tier];
      expect(p.rating.techniquesUsed.some((id) => signatures.has(id))).toBe(true);

      // The attached rating is reproducible from the puzzle itself.
      const again = rateX(p.puzzle, { checkUniqueness: false });
      expect(again.tier).toBe(p.rating.tier);
      expect(again.log).toEqual(p.rating.log);
    }
  }, 300_000);

  test('same seed, same puzzle — deterministic end to end', () => {
    const a = generateRatedX('skilled', { seedString: 'xgr-det' });
    const b = generateRatedX('skilled', { seedString: 'xgr-det' });
    expect(a.puzzle).toEqual(b.puzzle);
    expect(a.solution).toEqual(b.solution);
    expect(a.rating.log).toEqual(b.rating.log);
    expect(a.attempts).toBe(b.attempts);
    expect(a.seedString).toBe('xgr-det');
  }, 120_000);
});
