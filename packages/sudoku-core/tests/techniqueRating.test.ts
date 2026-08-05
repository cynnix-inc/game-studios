import { rate } from '../src/engine/techniqueSolver/rate';
import { generateRatedFreePlay } from '../src/engine/generatorRated';
import {
  IMPLEMENTED_TECHNIQUE_IDS,
  TIER_ALLOWED_TECHNIQUES,
  TIER_OF_TECHNIQUE,
  TIER_SIGNATURE_TECHNIQUES,
  techniqueRank,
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
    expect(result.tierFloor).toBe('expert');
    expect(result.metrics.backtracking_used).toBe(false);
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

  test('all nine implemented techniques actually fire across a fixed seed sweep', () => {
    const seen = new Set<string>();
    for (const difficulty of DIFFICULTIES) {
      for (let k = 0; k < 6; k++) {
        const g = generateRatedFreePlay(difficulty, { seedString: `cov-${difficulty}-${k}` });
        for (const t of g.rating.techniquesUsed) seen.add(t);
      }
    }
    for (const id of IMPLEMENTED_TECHNIQUE_IDS) {
      expect(Array.from(seen)).toContain(id);
    }
  }, 600_000);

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
  });
});
