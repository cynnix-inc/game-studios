import { generateRatedFreePlay } from '../src/engine/generatorRated';
import { countSolutionsUpTo2Fast } from '../src/engine/fastSolve';
import { rate } from '../src/engine/techniqueSolver/rate';
import {
  TIER_ALLOWED_TECHNIQUES,
  TIER_CLUE_RANGE,
  TIER_SIGNATURE_TECHNIQUES,
  TIERS_WITH_CERTIFIABLE_SIGNATURE,
} from '../src/engine/techniqueSolver/contract';
import { DIFFICULTIES, type Difficulty } from '../src/engine/difficulty';

const CERTIFIABLE: readonly Difficulty[] = ['novice', 'skilled', 'advanced'];
const FLOOR_ONLY: readonly Difficulty[] = ['expert', 'fiendish', 'ultimate'];

describe('generateRatedFreePlay', () => {
  test('the engine only claims signatures for the tiers it implements', () => {
    expect(Array.from(TIERS_WITH_CERTIFIABLE_SIGNATURE)).toEqual([...CERTIFIABLE]);
  });

  test.each(DIFFICULTIES)('%s: unique solution, givens match solution, rating attached', (difficulty) => {
    const g = generateRatedFreePlay(difficulty, { seedString: `basic-${difficulty}` });

    expect(g.puzzle).toHaveLength(81);
    expect(countSolutionsUpTo2Fast(g.puzzle)).toBe(1);
    expect(g.requestedDifficulty).toBe(difficulty);
    expect(g.clueCount).toBe(g.puzzle.filter((v) => v !== 0).length);

    for (let i = 0; i < 81; i++) {
      const v = g.puzzle[i]!;
      expect(g.givensMask[i]).toBe(v !== 0);
      if (v !== 0) expect(v).toBe(g.solution[i]);
    }

    expect(g.rating.metrics.backtracking_used).toBe(false);
    // Clue count stays inside the tier range plus the contract's +/-1 tolerance.
    const range = TIER_CLUE_RANGE[difficulty];
    expect(g.clueCount).toBeGreaterThanOrEqual(range.min - 1);
    expect(g.clueCount).toBeLessThanOrEqual(range.max + 1);
  }, 300_000);

  test.each(CERTIFIABLE)('%s: the gate means "rates exactly this tier, signature present"', (difficulty) => {
    const g = generateRatedFreePlay(difficulty, { seedString: `gate-${difficulty}` });

    expect(g.signatureCertifiable).toBe(true);
    if (!g.tierGateSatisfied) {
      // Honest fallback: never claims the tier it could not reach.
      expect(g.signatureSatisfied).toBe(false);
      return;
    }

    expect(g.rating.ok).toBe(true);
    expect(g.rating.tier).toBe(difficulty);
    expect(g.signatureSatisfied).toBe(true);

    // B1: no technique outside the tier's allowed set.
    for (const id of g.rating.techniquesUsed) {
      expect(TIER_ALLOWED_TECHNIQUES[difficulty].has(id)).toBe(true);
    }
    // B2: at least one signature technique.
    expect(g.rating.techniquesUsed.some((id) => TIER_SIGNATURE_TECHNIQUES[difficulty].has(id))).toBe(true);
  }, 300_000);

  test.each(FLOOR_ONLY)('%s: no signature is claimed; the gate is an honest "harder than advanced" floor', (difficulty) => {
    const g = generateRatedFreePlay(difficulty, { seedString: `floor-${difficulty}` });

    expect(g.signatureCertifiable).toBe(false);
    expect(g.signatureSatisfied).toBe(false);

    if (g.tierGateSatisfied) {
      expect(g.rating.ok).toBe(false);
      expect(g.rating.reason).toBe('beyond_implemented_techniques');
      // No exact tier is asserted, because this engine cannot measure one.
      expect(g.rating.tier).toBeNull();
      expect(g.rating.tierFloor).toBe('expert');
    }
  }, 300_000);

  test('is deterministic: the same string seed reproduces the same puzzle', () => {
    for (const difficulty of ['novice', 'skilled', 'expert'] as const) {
      const a = generateRatedFreePlay(difficulty, { seedString: `det-${difficulty}` });
      const b = generateRatedFreePlay(difficulty, { seedString: `det-${difficulty}` });
      expect(a.puzzle).toEqual(b.puzzle);
      expect(a.solution).toEqual(b.solution);
      expect(a.clueCount).toBe(b.clueCount);
      expect(a.rating.tier).toBe(b.rating.tier);
      expect(a.rating.highestTechnique).toBe(b.rating.highestTechnique);
      expect(a.seedString).toBe(b.seedString);
    }
  }, 300_000);

  test('different seeds produce different puzzles', () => {
    const a = generateRatedFreePlay('skilled', { seedString: 'diff-a' });
    const b = generateRatedFreePlay('skilled', { seedString: 'diff-b' });
    expect(a.puzzle).not.toEqual(b.puzzle);
  }, 300_000);

  test('a numeric seed is bridged onto the string RNG and stays deterministic', () => {
    const a = generateRatedFreePlay('novice', { seed: 1337 });
    const b = generateRatedFreePlay('novice', { seed: 1337 });
    const c = generateRatedFreePlay('novice', { seed: 1338 });
    expect(a.puzzle).toEqual(b.puzzle);
    expect(a.puzzle).not.toEqual(c.puzzle);
  }, 300_000);

  test('the attached rating is reproducible from the puzzle alone', () => {
    const g = generateRatedFreePlay('advanced', { seedString: 'reproduce-rating' });
    const fresh = rate(g.puzzle);
    expect(fresh.tier).toBe(g.rating.tier);
    expect(fresh.highestTechnique).toBe(g.rating.highestTechnique);
    expect(fresh.reason).toBe(g.rating.reason);
  }, 300_000);
});
