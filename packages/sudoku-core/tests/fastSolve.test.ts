import { countSolutionsUpTo2Fast, generateSolutionGrid } from '../src/engine/fastSolve';
import { countSolutionsUpTo2 } from '../src/engine/uniqueness';
import { createRng } from '../src/engine/rng';
import { generateUnique } from '../src/engine/generator';
import { BOX_OF } from '../src/engine/bitboard';

const KNOWN_PUZZLE = [
  5, 3, 0, 0, 7, 0, 0, 0, 0,
  6, 0, 0, 1, 9, 5, 0, 0, 0,
  0, 9, 8, 0, 0, 0, 0, 6, 0,
  8, 0, 0, 0, 6, 0, 0, 0, 3,
  4, 0, 0, 8, 0, 3, 0, 0, 1,
  7, 0, 0, 0, 2, 0, 0, 0, 6,
  0, 6, 0, 0, 0, 0, 2, 8, 0,
  0, 0, 0, 4, 1, 9, 0, 0, 5,
  0, 0, 0, 0, 8, 0, 0, 7, 9,
];

/**
 * Finds an "unavoidable rectangle": two rows and two columns in two boxes whose
 * four cells hold only two digits. Blanking those four always yields exactly two
 * solutions, which makes a reliable multi-solution fixture.
 */
function findDeadlyRectangle(solution: readonly number[]): number[] | null {
  for (let r1 = 0; r1 < 9; r1++) {
    for (let r2 = r1 + 1; r2 < 9; r2++) {
      for (let c1 = 0; c1 < 9; c1++) {
        for (let c2 = c1 + 1; c2 < 9; c2++) {
          const a = solution[r1 * 9 + c1]!;
          const b = solution[r1 * 9 + c2]!;
          const c = solution[r2 * 9 + c1]!;
          const d = solution[r2 * 9 + c2]!;
          if (a !== d || b !== c || a === b) continue;
          // The two columns must sit in exactly two boxes for the swap to stay legal.
          const boxes = new Set([
            BOX_OF[r1 * 9 + c1]!,
            BOX_OF[r1 * 9 + c2]!,
            BOX_OF[r2 * 9 + c1]!,
            BOX_OF[r2 * 9 + c2]!,
          ]);
          if (boxes.size !== 2) continue;
          return [r1 * 9 + c1, r1 * 9 + c2, r2 * 9 + c1, r2 * 9 + c2];
        }
      }
    }
  }
  return null;
}

describe('fast bitmask solver', () => {
  test('countSolutionsUpTo2Fast agrees with countSolutionsUpTo2', () => {
    const empty = Array.from({ length: 81 }, () => 0);
    const solution = generateSolutionGrid(createRng('agree-seed'));

    const invalid = solution.slice() as number[];
    // Duplicate a digit inside a row.
    invalid[1] = invalid[0]!;

    const oneBlank = solution.slice() as number[];
    oneBlank[40] = 0;

    const grids: Array<{ name: string; grid: number[] }> = [
      { name: 'empty', grid: empty },
      { name: 'full solution', grid: Array.from(solution) },
      { name: 'solution minus one cell', grid: oneBlank },
      { name: 'known unique puzzle', grid: KNOWN_PUZZLE },
      { name: 'row duplicate', grid: invalid },
    ];

    const rect = findDeadlyRectangle(solution);
    expect(rect).not.toBeNull();
    const twoSolutions = solution.slice() as number[];
    for (const i of rect!) twoSolutions[i] = 0;
    grids.push({ name: 'deadly rectangle', grid: twoSolutions });

    for (const { name, grid } of grids) {
      expect(`${name}:${countSolutionsUpTo2Fast(grid)}`).toBe(`${name}:${countSolutionsUpTo2(grid)}`);
    }

    // Sanity on the fixtures themselves.
    expect(countSolutionsUpTo2Fast(empty)).toBe(2);
    expect(countSolutionsUpTo2Fast(Array.from(solution))).toBe(1);
    expect(countSolutionsUpTo2Fast(invalid)).toBe(0);
    expect(countSolutionsUpTo2Fast(twoSolutions)).toBe(2);
  });

  test('agrees with countSolutionsUpTo2 on generated puzzles', () => {
    for (let k = 0; k < 4; k++) {
      const g = generateUnique('skilled', { seed: 500 + k, maxAttempts: 4 });
      expect(countSolutionsUpTo2Fast(g.puzzle)).toBe(countSolutionsUpTo2(g.puzzle));
      expect(countSolutionsUpTo2Fast(g.puzzle)).toBe(1);
    }
  }, 60_000);

  test('generateSolutionGrid produces a valid complete grid, deterministically', () => {
    const a = generateSolutionGrid(createRng('grid-seed'));
    const b = generateSolutionGrid(createRng('grid-seed'));
    const c = generateSolutionGrid(createRng('other-seed'));

    expect(a).toEqual(b);
    expect(a).not.toEqual(c);

    expect(a).toHaveLength(81);
    expect(a.every((v) => v >= 1 && v <= 9)).toBe(true);
    for (let r = 0; r < 9; r++) {
      expect(new Set(a.slice(r * 9, r * 9 + 9)).size).toBe(9);
    }
    for (let col = 0; col < 9; col++) {
      expect(new Set(Array.from({ length: 9 }, (_, r) => a[r * 9 + col])).size).toBe(9);
    }
    for (let b3 = 0; b3 < 9; b3++) {
      const cells = a.filter((_, i) => BOX_OF[i] === b3);
      expect(new Set(cells).size).toBe(9);
    }
  });
});
