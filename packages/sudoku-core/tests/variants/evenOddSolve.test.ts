import {
  countEvenOddSolutionsUpTo2,
  generateEvenOddSolution,
  solveEvenOdd,
} from '../../src/engine/variants/evenOddSolve';
import {
  isEvenDigit,
  isEvenOddSolved,
  marksFromSolution,
  type EvenOddMarks,
} from '../../src/engine/variants/evenOddConstraints';
import { countSolutionsUpTo2Fast } from '../../src/engine/fastSolve';
import { createRng } from '../../src/engine/rng';

/**
 * A deliberately naive solution counter, sharing NO code with the bitmask
 * solver under test: plain arrays, first-empty-cell order, legality checked by
 * scanning the row, column and box. Slow, obviously correct, and the only way
 * to catch a bug that lives in the fast counter's mask bookkeeping.
 */
function naiveCountEvenOdd(grid: readonly number[], marks: EvenOddMarks, cap = 2): number {
  const g = grid.slice();

  const legal = (cell: number, v: number): boolean => {
    if (marks[cell] !== isEvenDigit(v)) return false;
    const r = Math.floor(cell / 9);
    const c = cell % 9;
    for (let k = 0; k < 9; k++) {
      if (g[r * 9 + k] === v) return false;
      if (g[k * 9 + c] === v) return false;
    }
    const br = Math.floor(r / 3) * 3;
    const bc = Math.floor(c / 3) * 3;
    for (let dr = 0; dr < 3; dr++) {
      for (let dc = 0; dc < 3; dc++) {
        if (g[(br + dr) * 9 + (bc + dc)] === v) return false;
      }
    }
    return true;
  };

  let count = 0;
  const recurse = (): void => {
    if (count >= cap) return;
    const cell = g.indexOf(0);
    if (cell === -1) {
      count++;
      return;
    }
    for (let v = 1; v <= 9; v++) {
      if (!legal(cell, v)) continue;
      g[cell] = v;
      recurse();
      g[cell] = 0;
      if (count >= cap) return;
    }
  };

  // Reject invalid givens the same way the real counter does.
  for (let i = 0; i < 81; i++) {
    const v = g[i]!;
    if (v === 0) continue;
    g[i] = 0;
    if (!legal(i, v)) {
      g[i] = v;
      return 0;
    }
    g[i] = v;
  }

  recurse();
  return count;
}

describe('generateEvenOddSolution', () => {
  it('produces a valid, complete board with its own marks', () => {
    for (const seed of ['s1', 's2', 's3']) {
      const { solution, marks } = generateEvenOddSolution(createRng(seed));
      expect(solution).toHaveLength(81);
      expect(solution.every((v) => v >= 1 && v <= 9)).toBe(true);
      expect(isEvenOddSolved(solution, marks)).toBe(true);
    }
  });

  it('is deterministic for a given seed, and different seeds differ', () => {
    const a = generateEvenOddSolution(createRng('same')).solution;
    const b = generateEvenOddSolution(createRng('same')).solution;
    const c = generateEvenOddSolution(createRng('other')).solution;
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('the marks it returns are exactly the ones derived from its solution', () => {
    const { solution, marks } = generateEvenOddSolution(createRng('derived'));
    expect(marks).toEqual(marksFromSolution(solution));
  });
});

describe('countEvenOddSolutionsUpTo2', () => {
  it('a complete valid board counts 1', () => {
    const { solution, marks } = generateEvenOddSolution(createRng('complete'));
    expect(countEvenOddSolutionsUpTo2(solution, marks)).toBe(1);
  });

  it('a board whose given breaks parity counts 0', () => {
    const { solution, marks } = generateEvenOddSolution(createRng('broken'));
    const grid = solution.slice() as number[];
    grid[0] = marks[0] ? 1 : 2; // wrong parity for its own cell
    expect(countEvenOddSolutionsUpTo2(grid, marks)).toBe(0);
  });

  it('a board with a repeated digit counts 0', () => {
    const { solution, marks } = generateEvenOddSolution(createRng('repeat'));
    const grid = solution.slice() as number[];
    // Copy a same-parity digit from elsewhere in the row over its neighbour.
    const row = 0;
    let a = -1;
    for (let k = 1; k < 9; k++) {
      if (isEvenDigit(solution[row * 9 + k]!) === isEvenDigit(solution[row * 9]!)) {
        a = row * 9 + k;
        break;
      }
    }
    expect(a).toBeGreaterThan(-1);
    grid[a] = solution[row * 9]!;
    expect(countEvenOddSolutionsUpTo2(grid, marks)).toBe(0);
  });

  it('an empty grid has many solutions', () => {
    const { marks } = generateEvenOddSolution(createRng('empty'));
    expect(countEvenOddSolutionsUpTo2(Array.from({ length: 81 }, () => 0), marks)).toBe(2);
  });

  it('agrees with an independent naive counter on partly-dug boards', () => {
    const { solution, marks } = generateEvenOddSolution(createRng('agreement'));
    const rng = createRng('holes');
    for (const holes of [1, 2, 3, 6, 10]) {
      const grid = solution.slice() as number[];
      for (const i of rng.shuffle(Array.from({ length: 81 }, (_, k) => k)).slice(0, holes)) {
        grid[i] = 0;
      }
      expect(countEvenOddSolutionsUpTo2(grid, marks)).toBe(naiveCountEvenOdd(grid, marks));
    }
  });

  it('detects a second solution once a forcing clue is removed', () => {
    const { solution, marks } = generateEvenOddSolution(createRng('second'));
    // Removing an entire same-parity pair from one row leaves both orders open
    // ONLY if the two cells share parity; pick such a pair.
    const grid = solution.slice() as number[];
    let a = -1;
    let b = -1;
    for (let k = 0; k < 9 && b < 0; k++) {
      for (let j = k + 1; j < 9; j++) {
        if (isEvenDigit(solution[k]!) === isEvenDigit(solution[j]!)) {
          // Same row (row 0), same parity, and in different boxes/columns so
          // nothing else pins them down.
          if (Math.floor(k / 3) !== Math.floor(j / 3)) {
            a = k;
            b = j;
            break;
          }
        }
      }
    }
    expect(b).toBeGreaterThan(-1);
    grid[a] = 0;
    grid[b] = 0;
    const n = countEvenOddSolutionsUpTo2(grid, marks);
    expect(n).toBe(naiveCountEvenOdd(grid, marks));
  });

  it('a parity-unique puzzle need not be unique under classic rules', () => {
    // This is the whole point of the variant: the marks carry real information,
    // so a board can pin down exactly one Even/Odd solution while admitting
    // several classic ones.
    const { solution, marks } = generateEvenOddSolution(createRng('carries-info'));
    const grid = solution.slice() as number[];
    const rng = createRng('dig');
    for (const i of rng.shuffle(Array.from({ length: 81 }, (_, k) => k))) {
      const backup = grid[i]!;
      grid[i] = 0;
      if (countEvenOddSolutionsUpTo2(grid, marks) !== 1) grid[i] = backup;
    }
    expect(countEvenOddSolutionsUpTo2(grid, marks)).toBe(1);
    expect(countSolutionsUpTo2Fast(grid)).toBe(2);
  });
});

describe('solveEvenOdd', () => {
  it('round-trips a dug puzzle back to its solution', () => {
    const { solution, marks } = generateEvenOddSolution(createRng('roundtrip'));
    const grid = solution.slice() as number[];
    for (const i of [0, 9, 18, 27, 36, 45]) grid[i] = 0;
    const res = solveEvenOdd(grid, marks);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.solution).toEqual(solution);
  });

  it('reports invalid givens rather than searching', () => {
    const { solution, marks } = generateEvenOddSolution(createRng('invalid'));
    const grid = solution.slice() as number[];
    grid[0] = marks[0] ? 3 : 4;
    const res = solveEvenOdd(grid, marks);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('invalid');
  });

  it('reports no-solution for a legal-looking but unsatisfiable board', () => {
    const { solution } = generateEvenOddSolution(createRng('unsat'));
    // Marks that demand a parity the grid cannot supply: invert one cell's mark
    // and blank that cell, so its row still needs the digit it can no longer take.
    const marks = marksFromSolution(solution).slice();
    const grid = solution.slice() as number[];
    grid[4] = 0;
    marks[4] = !marks[4];
    const res = solveEvenOdd(grid, marks);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('no-solution');
  });
});
