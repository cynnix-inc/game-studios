import fc from 'fast-check';

import { createRng } from '../../src/engine/rng';
import type { CellValue } from '../../src/engine/grid';
import {
  X_PEERS,
  X_UNITS,
  conflictsForPlacement,
  findXConflicts,
  isXPlacementLegal,
  isXSolved,
  sharedXUnits,
  xCandidatesForCell,
} from '../../src/engine/variants/xConstraints';
import {
  countXSolutionsUpTo2,
  generateXSolutionGrid,
  solveX,
} from '../../src/engine/variants/xSolve';
import { X_DIFFICULTIES, generateXPuzzle } from '../../src/engine/variants/xGenerator';
import { solveXWithSingles } from '../../src/engine/variants/xSingles';

const SEED_STRING = fc.string({ minLength: 1, maxLength: 24 });
const CELL = fc.integer({ min: 0, max: 80 });
const DIGIT = fc.integer({ min: 1, max: 9 });

// Puzzle generation is expensive; keep run counts small and the fast-check seed
// fixed so any failure is reproducible.
const CONFIG = { seed: 20260805, numRuns: 12 } as const;
const CHEAP_CONFIG = { seed: 20260805, numRuns: 150 } as const;

describe('Sudoku X properties (fast-check)', () => {
  test('generateXSolutionGrid always yields a valid, complete X grid', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const g = generateXSolutionGrid(createRng(seed));
        expect(isXSolved(g)).toBe(true);
        expect(countXSolutionsUpTo2(g)).toBe(1);
      }),
      { seed: 20260805, numRuns: 40 },
    );
  }, 300_000);

  test('every unit of every generated solution is a permutation of 1..9', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const g = generateXSolutionGrid(createRng(seed));
        for (const unit of X_UNITS) {
          const digits = unit.cells.map((i) => g[i]!).sort((a, b) => a - b);
          expect(digits).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        }
      }),
      { seed: 20260805, numRuns: 25 },
    );
  }, 300_000);

  test('a placement is legal exactly when no peer holds that digit', () => {
    fc.assert(
      fc.property(SEED_STRING, CELL, DIGIT, (seed, cell, digit) => {
        // Build a partially filled but rule-valid board.
        const full = generateXSolutionGrid(createRng(seed));
        const board = Array.from(full) as CellValue[];
        for (let i = 0; i < 81; i += 2) board[i] = 0;

        const peersWithDigit = X_PEERS[cell]!.filter((p) => board[p]! === digit);
        const r = conflictsForPlacement(board, cell, digit);

        expect(r.ok).toBe(peersWithDigit.length === 0);
        expect(r.cells).toEqual(peersWithDigit);
        // Every reported conflict shares at least one real unit.
        for (const c of r.conflicts) {
          expect(c.units.length).toBeGreaterThan(0);
          expect(c.units).toEqual(sharedXUnits(cell, c.cell));
        }
      }),
      CHEAP_CONFIG,
    );
  }, 300_000);

  test('conflictsForPlacement agrees with xCandidatesForCell on empty cells', () => {
    fc.assert(
      fc.property(SEED_STRING, CELL, (seed, cell) => {
        const full = generateXSolutionGrid(createRng(seed));
        const board = Array.from(full) as CellValue[];
        for (let i = 0; i < 81; i += 2) board[i] = 0;
        if (board[cell]! !== 0) return; // only meaningful for empty cells

        const cands = xCandidatesForCell(board, cell);
        for (let d = 1; d <= 9; d++) {
          expect(cands.includes(d as CellValue)).toBe(isXPlacementLegal(board, cell, d));
        }
      }),
      CHEAP_CONFIG,
    );
  }, 300_000);

  test('the true value is always a legal placement in its own solution', () => {
    fc.assert(
      fc.property(SEED_STRING, CELL, (seed, cell) => {
        const full = generateXSolutionGrid(createRng(seed));
        const board = Array.from(full) as CellValue[];
        const truth = board[cell]!;
        board[cell] = 0;
        expect(isXPlacementLegal(board, cell, truth)).toBe(true);
      }),
      CHEAP_CONFIG,
    );
  }, 300_000);

  test('generated puzzles are unique, truthful and diagonal-valid at every tier', () => {
    fc.assert(
      fc.property(SEED_STRING, fc.constantFrom(...X_DIFFICULTIES), (seed, difficulty) => {
        const gen = generateXPuzzle(difficulty, { seed, maxAttempts: 12 });

        expect(countXSolutionsUpTo2(gen.puzzle)).toBe(1);
        expect(isXSolved(gen.solution)).toBe(true);
        expect(findXConflicts(gen.puzzle).ok).toBe(true);

        for (let i = 0; i < 81; i++) {
          const v = gen.puzzle[i]!;
          expect(gen.givensMask[i]).toBe(v !== 0);
          if (v !== 0) expect(v).toBe(gen.solution[i]);
        }

        const solved = solveX(gen.puzzle);
        expect(solved.ok).toBe(true);
        if (solved.ok) expect(solved.solution).toEqual(gen.solution);
      }),
      CONFIG,
    );
  }, 600_000);

  test('generation is deterministic for any seed and tier', () => {
    fc.assert(
      fc.property(SEED_STRING, fc.constantFrom(...X_DIFFICULTIES), (seed, difficulty) => {
        const a = generateXPuzzle(difficulty, { seed, maxAttempts: 4 });
        const b = generateXPuzzle(difficulty, { seed, maxAttempts: 4 });
        expect(a.puzzle).toEqual(b.puzzle);
        expect(a.solution).toEqual(b.solution);
        expect(a.givens).toBe(b.givens);
      }),
      CONFIG,
    );
  }, 600_000);

  test('singles propagation never writes a wrong digit', () => {
    fc.assert(
      fc.property(SEED_STRING, fc.constantFrom(...X_DIFFICULTIES), (seed, difficulty) => {
        const gen = generateXPuzzle(difficulty, { seed, maxAttempts: 6 });
        const r = solveXWithSingles(gen.puzzle);
        expect(r.contradiction).toBe(false);
        for (let i = 0; i < 81; i++) {
          if (r.grid[i]! !== 0) expect(r.grid[i]).toBe(gen.solution[i]);
        }
      }),
      CONFIG,
    );
  }, 600_000);

  test('restoring a clue can never break uniqueness', () => {
    fc.assert(
      fc.property(SEED_STRING, (seed) => {
        const gen = generateXPuzzle('expert', { seed, maxAttempts: 6 });
        const withExtra = Array.from(gen.puzzle);
        const blank = withExtra.findIndex((v) => v === 0);
        if (blank < 0) return;
        withExtra[blank] = gen.solution[blank]!;
        expect(countXSolutionsUpTo2(withExtra)).toBe(1);
      }),
      CONFIG,
    );
  }, 600_000);
});
