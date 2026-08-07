import fc from 'fast-check';

import { createRng } from '../../src/engine/rng';
import {
  EVEN_CELL_COUNT,
  evenOddCandidatesForCell,
  isEvenDigit,
  isEvenOddPlacementLegal,
  isEvenOddSolved,
  marksFromSolution,
} from '../../src/engine/variants/evenOddConstraints';
import {
  countEvenOddSolutionsUpTo2,
  generateEvenOddSolution,
} from '../../src/engine/variants/evenOddSolve';
import { solveEvenOddWithSingles } from '../../src/engine/variants/evenOddSingles';
import { generateEvenOddPuzzle } from '../../src/engine/variants/evenOddGenerator';
import { PEERS } from '../../src/engine/bitboard';

const SEED_STRING = fc.string({ minLength: 1, maxLength: 24 });
const CELL = fc.integer({ min: 0, max: 80 });
const DIGIT = fc.integer({ min: 1, max: 9 });

/** Pinned so a failure is always reproducible; matches the other variants' suites. */
const CONFIG = { seed: 20260807, numRuns: 12 } as const;
const CHEAP_CONFIG = { seed: 20260807, numRuns: 150 } as const;

describe('Even/Odd properties (fast-check)', () => {
  it('every generated solution is valid, and its marks are exactly its even cells', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const { solution, marks } = generateEvenOddSolution(createRng(seed));
        expect(isEvenOddSolved(solution, marks)).toBe(true);
        expect(marks).toEqual(marksFromSolution(solution));
        expect(marks.filter(Boolean)).toHaveLength(EVEN_CELL_COUNT);
      }),
      CONFIG,
    );
  }, 300_000);

  it('every unit of a solution is a permutation of 1..9', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const { solution } = generateEvenOddSolution(createRng(seed));
        for (let u = 0; u < 9; u++) {
          const row = new Set<number>();
          const col = new Set<number>();
          const box = new Set<number>();
          for (let k = 0; k < 9; k++) {
            row.add(solution[u * 9 + k]!);
            col.add(solution[k * 9 + u]!);
            const r = Math.floor(u / 3) * 3 + Math.floor(k / 3);
            const c = (u % 3) * 3 + (k % 3);
            box.add(solution[r * 9 + c]!);
          }
          expect(row.size).toBe(9);
          expect(col.size).toBe(9);
          expect(box.size).toBe(9);
        }
      }),
      CONFIG,
    );
  }, 300_000);

  it('a placement is legal exactly when parity fits and no peer holds the digit', () => {
    const { solution, marks } = generateEvenOddSolution(createRng('legality'));
    fc.assert(
      fc.property(CELL, DIGIT, (cell, digit) => {
        const grid = solution.slice() as number[];
        grid[cell] = 0;
        const parityOk = isEvenDigit(digit) === marks[cell];
        const peerHolds = PEERS[cell]!.some((p) => grid[p] === digit);
        expect(isEvenOddPlacementLegal(grid, marks, cell, digit)).toBe(parityOk && !peerHolds);
      }),
      CHEAP_CONFIG,
    );
  }, 300_000);

  it('candidates never include a digit of the wrong parity', () => {
    const { solution, marks } = generateEvenOddSolution(createRng('cands'));
    fc.assert(
      fc.property(CELL, (cell) => {
        const grid = solution.slice() as number[];
        grid[cell] = 0;
        for (const d of evenOddCandidatesForCell(grid, marks, cell)) {
          expect(isEvenDigit(d)).toBe(marks[cell]);
        }
      }),
      CHEAP_CONFIG,
    );
  }, 300_000);

  it('the truth is always legal in its own solution', () => {
    const { solution, marks } = generateEvenOddSolution(createRng('truth'));
    fc.assert(
      fc.property(CELL, (cell) => {
        const grid = solution.slice() as number[];
        grid[cell] = 0;
        expect(isEvenOddPlacementLegal(grid, marks, cell, solution[cell]!)).toBe(true);
      }),
      CHEAP_CONFIG,
    );
  }, 300_000);

  it('generated puzzles are unique and truthful for any seed', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const p = generateEvenOddPuzzle('advanced', { seed });
        expect(countEvenOddSolutionsUpTo2(p.puzzle, p.marks)).toBe(1);
        expect(p.givens).toBe(p.puzzle.filter((v) => v !== 0).length);
        for (let i = 0; i < 81; i++) {
          if (p.puzzle[i] !== 0) expect(p.puzzle[i]).toBe(p.solution[i]);
        }
      }),
      CONFIG,
    );
  }, 600_000);

  it('generation is deterministic for any seed', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const a = generateEvenOddPuzzle('skilled', { seed });
        const b = generateEvenOddPuzzle('skilled', { seed });
        expect(a.puzzle).toEqual(b.puzzle);
        expect(a.marks).toEqual(b.marks);
      }),
      CONFIG,
    );
  }, 600_000);

  it('singles propagation never writes a wrong digit', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const p = generateEvenOddPuzzle('expert', { seed });
        const res = solveEvenOddWithSingles(p.puzzle, p.marks);
        for (let i = 0; i < 81; i++) {
          if (res.grid[i] !== 0) expect(res.grid[i]).toBe(p.solution[i]);
        }
      }),
      CONFIG,
    );
  }, 600_000);

  it('restoring a removed clue can never break uniqueness', () => {
    fc.assert(
      fc.property(SEED_STRING, CELL, (seed, cell) => {
        const p = generateEvenOddPuzzle('advanced', { seed });
        if (p.puzzle[cell] !== 0) return;
        const grid = p.puzzle.slice() as number[];
        grid[cell] = p.solution[cell]!;
        expect(countEvenOddSolutionsUpTo2(grid, p.marks)).toBe(1);
      }),
      CONFIG,
    );
  }, 600_000);
});
