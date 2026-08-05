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

const CERTIFIABLE: readonly Difficulty[] = ['novice', 'skilled', 'advanced', 'expert'];
const FLOOR_ONLY: readonly Difficulty[] = ['fiendish', 'ultimate'];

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
      // Honest fallback: the puzzle is returned with its true rating and the
      // gate flag off. It must never be presented as having met the tier.
      expect(g.rating.tier === difficulty && g.signatureSatisfied).toBe(false);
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

  test.each(FLOOR_ONLY)('%s: no signature is claimed; the gate is an honest "harder than expert" floor', (difficulty) => {
    const g = generateRatedFreePlay(difficulty, { seedString: `floor-${difficulty}` });

    expect(g.signatureCertifiable).toBe(false);
    expect(g.signatureSatisfied).toBe(false);

    if (g.tierGateSatisfied) {
      expect(g.rating.ok).toBe(false);
      expect(g.rating.reason).toBe('beyond_implemented_techniques');
      // No exact tier is asserted, because this engine cannot measure one.
      expect(g.rating.tier).toBeNull();
      expect(g.rating.tierFloor).toBe('fiendish');
    }
  }, 300_000);

  /**
   * Expert is a genuinely narrow band under this contract. Section 7 runs simple
   * colouring (Advanced) before fish (Expert), so any position a colour chain
   * can crack never reaches X-Wing — a puzzle that truly requires a fish is
   * roughly 1 in 100 random digs in the 22-26 clue window.
   *
   * The generator therefore does not certify Expert every time. What this test
   * fixes in place is: it certifies most of the time, and when it does not, the
   * fallback tells the truth instead of labelling an Advanced puzzle Expert.
   */
  test('expert certifies a real fish signature on most seeds, and never lies when it cannot', () => {
    const seeds = Array.from({ length: 8 }, (_, i) => `expert-signature-${i}`);
    let certified = 0;

    for (const seedString of seeds) {
      const g = generateRatedFreePlay('expert', { seedString });
      expect(g.signatureCertifiable).toBe(true);

      if (!g.tierGateSatisfied) {
        // Honest fallback. Note a near miss is possible and legitimate: a puzzle
        // whose hardest step is a quad measures as Expert by tier, but carries
        // no Expert signature, so contract check B2 fails and the gate refuses
        // it. What must never happen is the two adding up to a certified Expert.
        expect(g.rating.ok && g.rating.tier === 'expert' && g.signatureSatisfied).toBe(false);
        continue;
      }

      certified++;
      expect(g.rating.ok).toBe(true);
      expect(g.rating.tier).toBe('expert');
      expect(g.signatureSatisfied).toBe(true);

      // MULTI_COLORING is not implemented, so the certifying technique can only
      // ever be an X-Wing or a Swordfish. Say so out loud in the test.
      const signature = g.rating.techniquesUsed.filter((id) => TIER_SIGNATURE_TECHNIQUES.expert.has(id));
      expect(signature.length).toBeGreaterThan(0);
      for (const id of signature) expect(['X_WING', 'SWORDFISH']).toContain(id);

      // B1: nothing outside the Expert technique set.
      for (const id of g.rating.techniquesUsed) {
        expect(TIER_ALLOWED_TECHNIQUES.expert.has(id)).toBe(true);
      }
    }

    // Measured at ~85% over 28 seeds. The floor here is deliberately well below
    // that: it is a "still works" alarm, not a re-statement of the measurement.
    expect(certified).toBeGreaterThanOrEqual(5);
  }, 900_000);

  /**
   * The exact meaning of `tierGateSatisfied` for a tier this engine can certify:
   * solved end to end, measured at that tier, with the tier's signature present.
   * Anything less has to report false. This is the flag every caller keys off,
   * so it is pinned rather than left to be inferred from behaviour.
   */
  test.each(CERTIFIABLE)('%s: tierGateSatisfied means exactly "solved, at this tier, with its signature"', (difficulty) => {
    for (let k = 0; k < 3; k++) {
      const g = generateRatedFreePlay(difficulty, { seedString: `flag-${difficulty}-${k}` });
      const trulyCertified =
        g.rating.ok && g.rating.tier === difficulty && g.signatureSatisfied;
      expect(g.tierGateSatisfied).toBe(trulyCertified);
    }
  }, 900_000);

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

  /**
   * Free-play stability pin, in the spirit of dailyPipelinePinning.
   *
   * Free play is not published the way dailies are, so these pins are not
   * sacred — but a seed quietly producing a different puzzle is almost always an
   * accident rather than an intention, and this is what catches it. If one goes
   * red, check that the change to the rating solver was meant to move puzzles
   * before updating the fixture.
   */
  test('free-play puzzles are byte-stable for a fixed seed', () => {
    const PINS: ReadonlyArray<{ difficulty: Difficulty; seedString: string; puzzle: string }> = [
      // The two seeds the app's own tests build boards from.
      {
        difficulty: 'novice',
        seedString: 'us3:store-logic-hint:1',
        puzzle: '086792100079340685304860020025009300041670002800500007000017000107038090000006071',
      },
      {
        difficulty: 'skilled',
        seedString: 'us3:logic-hint-test:1',
        puzzle: '000291000001007000060054091576040002014605008803000600089476023040000100007000009',
      },
      {
        difficulty: 'advanced',
        seedString: 'reproduce-rating',
        puzzle: '003000000021560800000000060900081300000900205012040000050003600380090002006058009',
      },
    ];

    for (const pin of PINS) {
      const g = generateRatedFreePlay(pin.difficulty, { seedString: pin.seedString });
      expect({ seed: pin.seedString, puzzle: g.puzzle.join('') }).toEqual({
        seed: pin.seedString,
        puzzle: pin.puzzle,
      });
      expect(g.rating.tier).toBe(pin.difficulty);
      expect(g.tierGateSatisfied).toBe(true);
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
