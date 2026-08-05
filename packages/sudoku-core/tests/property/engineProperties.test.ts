import fc from 'fast-check';

import { createRng } from '../../src/engine/rng';
import { countSolutionsUpTo2Fast, generateSolutionGrid } from '../../src/engine/fastSolve';
import { countSolutionsUpTo2 } from '../../src/engine/uniqueness';
import { generateRatedFreePlay } from '../../src/engine/generatorRated';
import { generateUnique } from '../../src/engine/generator';
import { rate } from '../../src/engine/techniqueSolver/rate';
import { parseGrid, serializeGrid } from '../../src/engine/serialize';
import {
  SIMPLE_COLORING_MAX_CHAIN_LENGTH,
  TIER_ALLOWED_TECHNIQUES,
  TIER_CLUE_RANGE,
  TIER_SIGNATURE_TECHNIQUES,
} from '../../src/engine/techniqueSolver/contract';

const SEED_STRING = fc.string({ minLength: 1, maxLength: 30 });

// Puzzle generation is expensive; keep run counts small and the fast-check seed
// fixed so a failure is reproducible.
const CONFIG = { seed: 20260805, numRuns: 25 } as const;
const CHEAP_CONFIG = { seed: 20260805, numRuns: 100 } as const;

describe('engine properties (fast-check)', () => {
  test('rng: the same string yields the same stream, different strings do not', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const a = Array.from({ length: 12 }, () => createRng(seed).next());
        const b = Array.from({ length: 12 }, () => createRng(seed).next());
        expect(a).toEqual(b);

        const streamA = (() => {
          const r = createRng(seed);
          return Array.from({ length: 12 }, () => r.next());
        })();
        const streamB = (() => {
          const r = createRng(`${seed}!`);
          return Array.from({ length: 12 }, () => r.next());
        })();
        expect(streamA).not.toEqual(streamB);
      }),
      CHEAP_CONFIG,
    );
  });

  test('serialize round-trips any grid the generator produces', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const grid = generateSolutionGrid(createRng(seed));
        expect(parseGrid(serializeGrid(grid))).toEqual(grid);

        const blanked = Array.from(grid) as number[];
        for (let i = 0; i < 81; i += 3) blanked[i] = 0;
        expect(Array.from(parseGrid(serializeGrid(blanked)))).toEqual(blanked);
      }),
      CHEAP_CONFIG,
    );
  });

  test('generateSolutionGrid is deterministic and always a valid full grid', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const a = generateSolutionGrid(createRng(seed));
        const b = generateSolutionGrid(createRng(seed));
        expect(a).toEqual(b);
        expect(countSolutionsUpTo2Fast(a)).toBe(1);
      }),
      CHEAP_CONFIG,
    );
  });

  test('the fast solution counter always agrees with the reference counter', () => {
    fc.assert(
      fc.property(SEED_STRING, fc.integer({ min: 1, max: 20 }), (seed, blanks) => {
        const grid = Array.from(generateSolutionGrid(createRng(seed))) as number[];
        const holes = createRng(`${seed}:holes`).shuffle(Array.from({ length: 81 }, (_, i) => i));
        for (let i = 0; i < blanks; i++) grid[holes[i]!] = 0;
        expect(countSolutionsUpTo2Fast(grid)).toBe(countSolutionsUpTo2(grid));
      }),
      { seed: 20260805, numRuns: 20 },
    );
  }, 300_000);

  test('generateRatedFreePlay always yields a unique-solution puzzle whose givens match the solution', () => {
    fc.assert(
      fc.property(SEED_STRING, fc.constantFrom('novice' as const, 'skilled' as const, 'expert' as const), (seed, difficulty) => {
        const g = generateRatedFreePlay(difficulty, { seedString: seed });

        expect(countSolutionsUpTo2Fast(g.puzzle)).toBe(1);
        for (let i = 0; i < 81; i++) {
          const v = g.puzzle[i]!;
          expect(g.givensMask[i]).toBe(v !== 0);
          if (v !== 0) expect(v).toBe(g.solution[i]);
        }

        const range = TIER_CLUE_RANGE[difficulty];
        expect(g.clueCount).toBeGreaterThanOrEqual(range.min - 1);
        expect(g.clueCount).toBeLessThanOrEqual(range.max + 1);
      }),
      CONFIG,
    );
  }, 600_000);

  test('generateRatedFreePlay is deterministic for a given string seed', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const a = generateRatedFreePlay('skilled', { seedString: seed });
        const b = generateRatedFreePlay('skilled', { seedString: seed });
        expect(serializeGrid(a.puzzle)).toBe(serializeGrid(b.puzzle));
        expect(serializeGrid(a.solution)).toBe(serializeGrid(b.solution));
        expect(a.rating.tier).toBe(b.rating.tier);
        expect(a.rating.highestTechnique).toBe(b.rating.highestTechnique);
      }),
      CONFIG,
    );
  }, 600_000);

  test('rating is deterministic and never reports a wrong solution', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const g = generateRatedFreePlay('skilled', { seedString: seed });
        const a = rate(g.puzzle);
        const b = rate(g.puzzle);

        expect(a.tier).toBe(b.tier);
        expect(a.reason).toBe(b.reason);
        expect(a.highestTechnique).toBe(b.highestTechnique);
        expect(a.log).toEqual(b.log);
        expect(a.metrics.backtracking_used).toBe(false);

        if (a.ok) expect(serializeGrid(a.grid)).toBe(serializeGrid(g.solution));
      }),
      CONFIG,
    );
  }, 600_000);

  test('every placement the rating solver makes agrees with the true solution, even when it stalls', () => {
    fc.assert(
      fc.property(
        SEED_STRING,
        fc.constantFrom('skilled' as const, 'expert' as const, 'ultimate' as const),
        (seed, difficulty) => {
          const g = generateRatedFreePlay(difficulty, { seedString: seed });
          const result = rate(g.puzzle, { checkUniqueness: false });
          // `grid` is the solved grid when ok, otherwise the partial grid.
          for (let i = 0; i < 81; i++) {
            const v = result.grid[i]!;
            if (v !== 0) expect(v).toBe(g.solution[i]);
          }
          // A stall must never be reported as a contradiction on a valid puzzle.
          expect(result.reason).not.toBe('contradiction');
          expect(result.reason).not.toBe('invalid_givens');
        },
      ),
      CONFIG,
    );
  }, 600_000);

  /**
   * The property that keeps the engine honest: a solve step may narrow the
   * board, never mislead it. If any technique ever eliminates a candidate that
   * is the cell's true value, the puzzle is silently corrupted — the player is
   * then working towards a contradiction through no fault of their own.
   */
  test('no solve step ever eliminates a true candidate, whatever the puzzle', () => {
    fc.assert(
      fc.property(
        SEED_STRING,
        fc.constantFrom(
          'novice' as const,
          'skilled' as const,
          'advanced' as const,
          'expert' as const,
          'fiendish' as const,
          'ultimate' as const,
        ),
        (seed, difficulty) => {
          const g = generateRatedFreePlay(difficulty, { seedString: seed });
          const failures: string[] = [];

          rate(g.puzzle, {
            checkUniqueness: false,
            onStep: ({ step, values, candidates }) => {
              for (let i = 0; i < 81; i++) {
                const truth = g.solution[i]!;
                if (values[i] !== 0) {
                  if (values[i] !== truth) {
                    failures.push(`${step.technique} placed ${values[i]} in ${i} (truth ${truth})`);
                  }
                } else if ((candidates[i]! & (1 << (truth - 1))) === 0) {
                  failures.push(
                    `${step.technique} removed true candidate ${truth} from cell ${i} — "${step.notes ?? ''}"`,
                  );
                }
              }
            },
          });

          expect(failures).toEqual([]);
        },
      ),
      CONFIG,
    );
  }, 900_000);

  test('a rated puzzle keeps its unique solution and its rating reproduces exactly', () => {
    fc.assert(
      fc.property(
        SEED_STRING,
        fc.constantFrom('advanced' as const, 'expert' as const),
        (seed, difficulty) => {
          const g = generateRatedFreePlay(difficulty, { seedString: seed });

          // A1/A2: still exactly one solution, and the givens are that solution.
          expect(countSolutionsUpTo2Fast(g.puzzle)).toBe(1);
          for (let i = 0; i < 81; i++) {
            const v = g.puzzle[i]!;
            if (v !== 0) expect(v).toBe(g.solution[i]);
          }

          // E1: rating is a pure function of the puzzle.
          const again = rate(g.puzzle, { checkUniqueness: false });
          expect(again.log).toEqual(g.rating.log);
          expect(again.tier).toBe(g.rating.tier);
          expect(again.tierFloor).toBe(g.rating.tierFloor);
          expect(again.metrics.backtracking_used).toBe(false);

          // B1/B2/B5: when the gate is met, the claim is a real one.
          if (g.tierGateSatisfied) {
            expect(g.rating.ok).toBe(true);
            expect(g.rating.tier).toBe(difficulty);
            for (const id of g.rating.techniquesUsed) {
              expect(TIER_ALLOWED_TECHNIQUES[difficulty].has(id)).toBe(true);
            }
            expect(
              g.rating.techniquesUsed.some((id) => TIER_SIGNATURE_TECHNIQUES[difficulty].has(id)),
            ).toBe(true);
          }

          // B3: colour chains stay inside the contract's cap.
          for (const entry of g.rating.log) {
            expect(entry.branch_depth).toBe(0);
            if (entry.technique === 'SIMPLE_COLORING') {
              expect(entry.inference_links).toBeGreaterThan(0);
              expect(entry.inference_links).toBeLessThanOrEqual(SIMPLE_COLORING_MAX_CHAIN_LENGTH);
            } else {
              expect(entry.inference_links).toBe(0);
            }
          }
        },
      ),
      { seed: 20260805, numRuns: 10 },
    );
  }, 900_000);

  test('generateUnique never throws and always yields exactly one solution', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2 ** 31 - 1 }),
        fc.constantFrom('novice' as const, 'skilled' as const, 'expert' as const),
        (seed, difficulty) => {
          const g = generateUnique(difficulty, { seed, maxAttempts: 6 });
          expect(countSolutionsUpTo2Fast(g.puzzle)).toBe(1);
          for (let i = 0; i < 81; i++) {
            const v = g.puzzle[i]!;
            if (v !== 0) expect(v).toBe(g.solution[i]);
          }
        },
      ),
      CONFIG,
    );
  }, 600_000);
});
