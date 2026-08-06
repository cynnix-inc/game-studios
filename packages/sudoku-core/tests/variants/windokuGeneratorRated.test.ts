import { generateRatedWindoku } from '../../src/engine/variants/windokuGenerator';
import { countWindokuSolutionsUpTo2 } from '../../src/engine/variants/windokuSolve';
import { isWindokuSolved } from '../../src/engine/variants/windokuConstraints';
import { rateW } from '../../src/engine/techniqueSolver/rate';
import { TIER_SIGNATURE_TECHNIQUES } from '../../src/engine/techniqueSolver/contract';
import type { Difficulty } from '../../src/engine/difficulty';

/**
 * Rated Windoku generation.
 *
 * Expert is deliberately absent here: its median generation time is ~2.3s with
 * a multi-second tail (fish are rare on Windoku boards — the budget table on
 * `DEFAULT_WINDOKU_ATTEMPTS` carries the measurements), which is calibration
 * territory, not unit-test territory. The tiers below all generate in well
 * under a second on their pinned seeds (measured: 3-28ms each).
 */
const CHEAP_TIERS: readonly Difficulty[] = ['novice', 'skilled', 'advanced', 'fiendish', 'ultimate'];

describe('generateRatedWindoku', () => {
  test('certifies its tier by solve log, with Windoku-unique boards whose givens match the solution', () => {
    for (const tier of CHEAP_TIERS) {
      const p = generateRatedWindoku(tier, { seedString: `wgr-test-${tier}` });

      // The hard guarantees, gate or no gate.
      expect(p.variant).toBe('windoku');
      expect(countWindokuSolutionsUpTo2(p.puzzle)).toBe(1);
      expect(isWindokuSolved(p.solution)).toBe(true);
      for (let i = 0; i < 81; i++) {
        if (p.puzzle[i] !== 0) expect(p.puzzle[i]).toBe(p.solution[i]);
        expect(p.givensMask[i]).toBe(p.puzzle[i] !== 0);
      }
      expect(p.clueCount).toBe(p.puzzle.filter((v) => v !== 0).length);

      // The bench certified every seed on these tiers, so a gate miss on a
      // pinned seed is a regression, not bad luck.
      expect(p.tierGateSatisfied).toBe(true);
      expect(p.rating.ok).toBe(true);
      expect(p.rating.tier).toBe(tier);
      const signatures = TIER_SIGNATURE_TECHNIQUES[tier];
      expect(p.rating.techniquesUsed.some((id) => signatures.has(id))).toBe(true);

      // The attached rating is reproducible from the puzzle itself.
      const again = rateW(p.puzzle, { checkUniqueness: false });
      expect(again.tier).toBe(p.rating.tier);
      expect(again.log).toEqual(p.rating.log);
    }
  }, 300_000);

  test('same seed, same puzzle — deterministic end to end', () => {
    const a = generateRatedWindoku('skilled', { seedString: 'wgr-det' });
    const b = generateRatedWindoku('skilled', { seedString: 'wgr-det' });
    expect(a.puzzle).toEqual(b.puzzle);
    expect(a.solution).toEqual(b.solution);
    expect(a.rating.log).toEqual(b.rating.log);
    expect(a.attempts).toBe(b.attempts);
    expect(a.seedString).toBe('wgr-det');
  }, 120_000);
});
