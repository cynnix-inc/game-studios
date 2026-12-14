import {
  PIPELINE_TECHNIQUE_ORDER,
  applySingleTechnique,
  rate,
} from '../src/engine/techniqueSolver/rate';
import { generateRatedFreePlay } from '../src/engine/generatorRated';
import {
  HIGHEST_IMPLEMENTED_TIER,
  IMPLEMENTED_TECHNIQUE_IDS,
  STALL_TIER_FLOOR,
  TIER_ALLOWED_TECHNIQUES,
  TIER_OF_TECHNIQUE,
  TIER_SIGNATURE_TECHNIQUES,
  techniqueRank,
  tierRank,
} from '../src/engine/techniqueSolver/contract';
import { DIFFICULTIES } from '../src/engine/difficulty';

/** A published Novice daily (2026-08-01). */
const NOVICE_DAILY =
  '500312900000000051980040000172006008348150060009080070206008437835001690094020800';
const NOVICE_DAILY_SOLUTION =
  '567312984423869751981745326172936548348157269659284173216598437835471692794623815';

function toGrid(s: string): number[] {
  return Array.from(s, (ch) => Number(ch));
}

describe('technique-based rating solver (contract sections 7 and 8)', () => {
  test('rates a published Novice daily as novice and solves it correctly', () => {
    const result = rate(toGrid(NOVICE_DAILY));
    expect(result.ok).toBe(true);
    expect(result.reason).toBeNull();
    expect(result.tier).toBe('novice');
    expect(result.tierFloor).toBe('novice');
    expect(result.grid.join('')).toBe(NOVICE_DAILY_SOLUTION);
    expect(result.metrics.backtracking_used).toBe(false);
    expect(result.clueCount).toBe(toGrid(NOVICE_DAILY).filter((v) => v !== 0).length);
  });

  test('E1: rating the same puzzle twice yields the identical tier, highest technique and log', () => {
    const a = rate(toGrid(NOVICE_DAILY));
    const b = rate(toGrid(NOVICE_DAILY));
    expect(a.tier).toBe(b.tier);
    expect(a.highestTechnique).toBe(b.highestTechnique);
    expect(a.log).toEqual(b.log);
    expect(a.metrics).toEqual(b.metrics);
  });

  test('every log entry has the shape the contract requires (section 2)', () => {
    const result = rate(toGrid(NOVICE_DAILY));
    expect(result.log.length).toBeGreaterThan(0);
    result.log.forEach((entry, i) => {
      expect(entry.step_index).toBe(i);
      expect(IMPLEMENTED_TECHNIQUE_IDS).toContain(entry.technique);
      expect(entry.placements).toBeGreaterThanOrEqual(0);
      expect(entry.eliminations).toBeGreaterThanOrEqual(0);
      expect(entry.inference_links).toBe(0);
      expect(entry.branch_depth).toBe(0);
      // A step must do something, or the solver would spin.
      expect(entry.placements + entry.eliminations).toBeGreaterThan(0);
    });
  });

  test('rejects invalid givens and non-unique puzzles instead of rating them', () => {
    const dup = toGrid(NOVICE_DAILY);
    // 5 already sits at index 0 of that row.
    dup[1] = 5;
    expect(rate(dup).reason).toBe('invalid_givens');

    const empty = Array.from({ length: 81 }, () => 0);
    expect(rate(empty).reason).toBe('not_unique');
  });

  test('a stalled rating reports an honest floor, never a guessed tier', () => {
    // 22 clues: far beyond singles/pairs/triples.
    const hard = toGrid(
      '800000000003600000070090200050007000000045700000100030001000068008500010090000400',
    );
    const result = rate(hard);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('beyond_implemented_techniques');
    expect(result.tier).toBeNull();
    // The floor moves with the technique set. With wings, AIC, forcing chains
    // and uniqueness logic implemented, a stall means the puzzle needs
    // something this engine does not have at all — which is at least Ultimate,
    // the top tier. `tier` stays null: a floor is not a rating.
    expect(result.tierFloor).toBe('ultimate');
    expect(result.tierFloor).toBe(STALL_TIER_FLOOR);
    expect(result.metrics.backtracking_used).toBe(false);
  });

  test('maxTier lowers the floor honestly: it reports what was actually tried', () => {
    const hard = toGrid(
      '800000000003600000070090200050007000000045700000100030001000068008500010090000400',
    );
    // Asked to try nothing above Skilled, a stall proves only "harder than Skilled".
    const capped = rate(hard, { maxTier: 'skilled' });
    expect(capped.reason).toBe('beyond_implemented_techniques');
    expect(capped.tier).toBeNull();
    expect(capped.tierFloor).toBe('advanced');
    // And it never claims MORE than the uncapped run would.
    expect(techniqueRank(capped.highestTechnique ?? 'FULL_HOUSE')).toBeLessThanOrEqual(
      techniqueRank(rate(hard).highestTechnique ?? 'FULL_HOUSE'),
    );
  });

  test('never returns a wrong solution: solved grids match the generator solution', () => {
    let solved = 0;
    for (const difficulty of ['novice', 'skilled', 'advanced'] as const) {
      for (let k = 0; k < 3; k++) {
        const g = generateRatedFreePlay(difficulty, { seedString: `rate-check-${difficulty}-${k}` });
        const result = rate(g.puzzle);
        if (!result.ok) continue;
        solved++;
        expect(result.grid.join('')).toBe(g.solution.join(''));
      }
    }
    expect(solved).toBeGreaterThan(0);
  }, 300_000);

  /**
   * Every implemented technique must demonstrably fire — a technique that never
   * runs is a technique nobody has ever checked.
   *
   * Two ways of firing count, and the distinction is real rather than a
   * convenience. Most techniques turn up in an ordinary solve. Quads and
   * Swordfish mostly do not, because a cheaper technique reaches the same
   * position first: a naked quad in a unit of six empty cells is the very same
   * deduction as a hidden pair, and the hidden pair is tried earlier in the
   * ladder. Those are exercised on their own instead, which is the harsher test
   * anyway — nothing has tidied the board up first.
   */
  test('every implemented technique fires, through the ladder or on its own', () => {
    const throughTheLadder = new Set<string>();
    // Boards to try the leftovers against: the starting position of each puzzle,
    // plus every position the solve passes through. Mid-solve boards matter —
    // unique rectangles sit last in the ladder, so by the time a solve could use
    // one, something cheaper has already cracked that position. Applying them to
    // a board they never reach in a real solve is the harsher test anyway.
    const boards: number[][] = [];

    for (const difficulty of DIFFICULTIES) {
      for (let k = 0; k < 6; k++) {
        const g = generateRatedFreePlay(difficulty, { seedString: `cov-${difficulty}-${k}` });
        for (const t of g.rating.techniquesUsed) throughTheLadder.add(t);
        boards.push(Array.from(g.puzzle));
        rate(g.puzzle, {
          checkUniqueness: false,
          onStep: ({ values }) => boards.push(values.slice()),
        });
      }
    }

    const neverFired: string[] = [];
    for (const id of IMPLEMENTED_TECHNIQUE_IDS) {
      if (throughTheLadder.has(id)) continue;
      const fired = boards.some((b) => applySingleTechnique(id, b) !== null);
      if (!fired) neverFired.push(id);
    }
    expect(neverFired).toEqual([]);
  }, 900_000);

  test('the implemented set reaches Ultimate, and the floor sits at the top tier', () => {
    expect(HIGHEST_IMPLEMENTED_TIER).toBe('ultimate');
    // Ultimate is the last tier, so there is nothing above it to point at: a
    // stall means "needs something this engine has not got, which is at least
    // the hardest tier". `rate` still refuses to name a tier in that case.
    expect(STALL_TIER_FLOOR).toBe('ultimate');

    for (const id of [
      'SIMPLE_COLORING',
      'NAKED_QUAD',
      'HIDDEN_QUAD',
      'X_WING',
      'SWORDFISH',
      'XY_WING',
      'XYZ_WING',
      'W_WING',
      'FORCING_CHAIN',
      'ALS_XZ',
      'AIC',
      'UNIQUE_RECTANGLE',
    ] as const) {
      expect(IMPLEMENTED_TECHNIQUE_IDS).toContain(id);
    }

    // Still honest about what is missing. NISHIO above all: contract 6.6 allows
    // it at Ultimate, and it is deliberately not built, so the solver makes no
    // assumption anywhere except the forcing chain's single agreed-arms split.
    for (const id of ['MULTI_COLORING', 'JELLYFISH', 'BUG_PLUS_ONE', 'NISHIO'] as const) {
      expect(IMPLEMENTED_TECHNIQUE_IDS).not.toContain(id);
    }
  });

  test('the highest technique used maps to the reported tier, and all steps are inside it', () => {
    const g = generateRatedFreePlay('advanced', { seedString: 'cov-advanced-0' });
    const result = rate(g.puzzle);
    if (!result.ok || result.tier === null || result.highestTechnique === null) return;

    expect(TIER_OF_TECHNIQUE[result.highestTechnique]).toBe(result.tier);
    // B1: no technique outside the tier's allowed set.
    for (const id of result.techniquesUsed) {
      expect(TIER_ALLOWED_TECHNIQUES[result.tier].has(id)).toBe(true);
    }
    // The highest technique really is the maximum rank in the log.
    const maxRank = Math.max(...result.log.map((e) => techniqueRank(e.technique)));
    expect(techniqueRank(result.highestTechnique)).toBe(maxRank);
  }, 300_000);

  /**
   * The invariant contract v1.1 exists to fix, encoded so it cannot regress.
   *
   * A fixed priority order is what stops ratings drifting, so the order must
   * stay fixed — but under v1.0 two entries sat ahead of the tier that owns
   * them: quads (Expert) before SIMPLE_COLORING (Advanced), and AIC (Ultimate)
   * before FORCING_CHAIN (Fiendish). The effect was that a puzzle solvable by a
   * cheaper tier's technique got solved by a dearer one first and rated too
   * high, which drained Advanced into Expert and collapsed Fiendish.
   */
  describe('the ladder is ordered by tier cost (contract section 7 as amended by v1.1)', () => {
    test('no technique is attempted before a technique belonging to a cheaper tier', () => {
      const offenders: string[] = [];
      for (let i = 1; i < PIPELINE_TECHNIQUE_ORDER.length; i++) {
        const prev = PIPELINE_TECHNIQUE_ORDER[i - 1]!;
        const cur = PIPELINE_TECHNIQUE_ORDER[i]!;
        if (tierRank(TIER_OF_TECHNIQUE[cur]) < tierRank(TIER_OF_TECHNIQUE[prev])) {
          offenders.push(
            `${prev} (${TIER_OF_TECHNIQUE[prev]}) is attempted before ${cur} (${TIER_OF_TECHNIQUE[cur]})`,
          );
        }
      }
      expect(offenders).toEqual([]);
    });

    test('the ladder attempts every implemented technique exactly once, and nothing else', () => {
      expect([...PIPELINE_TECHNIQUE_ORDER].sort()).toEqual([...IMPLEMENTED_TECHNIQUE_IDS].sort());
      expect(new Set(PIPELINE_TECHNIQUE_ORDER).size).toBe(PIPELINE_TECHNIQUE_ORDER.length);
    });

    /**
     * Stronger than the tier check above and worth pinning separately: attempt
     * order now equals cost-rank order, so `techniqueRank` — which is what
     * `highestOf` uses to pick the rating technique — reads the same ladder the
     * solver walks.
     */
    test('attempt order is exactly cost-rank order', () => {
      expect([...PIPELINE_TECHNIQUE_ORDER]).toEqual([...IMPLEMENTED_TECHNIQUE_IDS]);
      const ranks = PIPELINE_TECHNIQUE_ORDER.map((id) => techniqueRank(id));
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    });

    test('the two v1.1 moves are in place', () => {
      const at = (id: (typeof PIPELINE_TECHNIQUE_ORDER)[number]) =>
        PIPELINE_TECHNIQUE_ORDER.indexOf(id);
      // Advanced colouring before Expert quads.
      expect(at('SIMPLE_COLORING')).toBeLessThan(at('NAKED_QUAD'));
      expect(at('SIMPLE_COLORING')).toBeLessThan(at('HIDDEN_QUAD'));
      // Fiendish forcing chains before Ultimate AIC.
      expect(at('FORCING_CHAIN')).toBeLessThan(at('AIC'));
      expect(at('FORCING_CHAIN')).toBeLessThan(at('ALS_XZ'));
      expect(at('ALS_XZ')).toBeLessThan(at('AIC'));
      // And the within-tier order v1.0 already had is untouched.
      expect(at('NAKED_TRIPLE')).toBeLessThan(at('HIDDEN_TRIPLE'));
      expect(at('NAKED_QUAD')).toBeLessThan(at('HIDDEN_QUAD'));
      expect(at('X_WING')).toBeLessThan(at('SWORDFISH'));
      expect(at('XY_WING')).toBeLessThan(at('XYZ_WING'));
      expect(at('XYZ_WING')).toBeLessThan(at('W_WING'));
      expect(at('AIC')).toBeLessThan(at('UNIQUE_RECTANGLE'));
    });

    /**
     * The reason the ordering matters beyond tidiness: `maxTier` truncates the
     * ladder to a tier's allowed set, and that is only sound if it yields a
     * PREFIX. Otherwise a capped run can finish by a technique the uncapped run
     * never reaches, and report a different tier for the same puzzle.
     */
    test('truncating the ladder to any tier yields a prefix of it', () => {
      for (const tier of DIFFICULTIES) {
        const kept = PIPELINE_TECHNIQUE_ORDER.filter((id) =>
          TIER_ALLOWED_TECHNIQUES[tier].has(id),
        );
        expect(kept).toEqual(PIPELINE_TECHNIQUE_ORDER.slice(0, kept.length));
      }
    });
  });

  /**
   * The behavioural half of the prefix property, across every tier.
   *
   * This is the check that used to fail: capped at Fiendish a puzzle finished by
   * a forcing chain and reported Fiendish, while the uncapped run reached an AIC
   * first and reported Ultimate. Measured at 16 such disagreements over a fixed
   * 144-puzzle corpus before the v1.1 reorder, and 0 after.
   */
  test('a capped rating and an uncapped one agree for every puzzle the tier can solve', () => {
    let compared = 0;
    const disagreements: string[] = [];

    for (const difficulty of DIFFICULTIES) {
      for (let k = 0; k < 3; k++) {
        const g = generateRatedFreePlay(difficulty, { seedString: `cap-agree-${difficulty}-${k}` });
        const full = rate(g.puzzle, { checkUniqueness: false });
        for (const tier of DIFFICULTIES) {
          const capped = rate(g.puzzle, { checkUniqueness: false, maxTier: tier });
          // The tier could not finish it; a floor is not a rating, nothing to compare.
          if (!capped.ok) continue;
          compared++;
          if (!full.ok || full.tier !== capped.tier) {
            disagreements.push(
              `${difficulty}/${k} maxTier=${tier}: capped=${capped.tier} uncapped=${full.tier ?? `stall(>=${full.tierFloor})`}`,
            );
            continue;
          }
          // Identical, not merely the same label: same log, same metrics.
          expect(capped.log).toEqual(full.log);
          expect(capped.metrics).toEqual(full.metrics);
        }
      }
    }

    expect(disagreements).toEqual([]);
    expect(compared).toBeGreaterThan(0);
  }, 900_000);

  test('signature sets are the contract sets (sections 6.1-6.6)', () => {
    expect(Array.from(TIER_SIGNATURE_TECHNIQUES.novice).sort()).toEqual(['FULL_HOUSE', 'HIDDEN_SINGLE']);
    expect(Array.from(TIER_SIGNATURE_TECHNIQUES.skilled).sort()).toEqual([
      'CLAIMING_BOX_LINE',
      'HIDDEN_PAIR',
      'NAKED_PAIR',
      'POINTING_PAIR_TRIPLE',
    ]);
    expect(Array.from(TIER_SIGNATURE_TECHNIQUES.advanced).sort()).toEqual([
      'HIDDEN_TRIPLE',
      'NAKED_TRIPLE',
      'SIMPLE_COLORING',
    ]);
    expect(Array.from(TIER_SIGNATURE_TECHNIQUES.expert).sort()).toEqual([
      'MULTI_COLORING',
      'SWORDFISH',
      'X_WING',
    ]);
    expect(Array.from(TIER_SIGNATURE_TECHNIQUES.fiendish).sort()).toEqual([
      'FORCING_CHAIN',
      'W_WING',
      'XYZ_WING',
      'XY_WING',
    ]);
    expect(Array.from(TIER_SIGNATURE_TECHNIQUES.ultimate).sort()).toEqual([
      'AIC',
      'ALS_XZ',
      'BUG_PLUS_ONE',
      'NISHIO',
      'UNIQUE_RECTANGLE',
    ]);
  });
});
