import {
  EVEN_CELL_COUNT,
  EVEN_DIGITS_MASK,
  ODD_DIGITS_MASK,
  allowedMaskForCell,
  evenOddCandidatesForCell,
  evenOddConflictsForPlacement,
  findEvenOddConflicts,
  isEvenDigit,
  isEvenOddPlacementLegal,
  isEvenOddSolved,
  marksFromSolution,
  parityAllows,
} from '../../src/engine/variants/evenOddConstraints';
import { generateEvenOddSolution } from '../../src/engine/variants/evenOddSolve';
import { createRng } from '../../src/engine/rng';
import { ALL_DIGITS_MASK } from '../../src/engine/bitboard';

function solutionAndMarks(seed = 'constraints') {
  return generateEvenOddSolution(createRng(seed));
}

describe('parity masks', () => {
  it('the two masks are exactly the even and odd digits, and partition all nine', () => {
    const digitsOf = (mask: number) => {
      const out: number[] = [];
      for (let d = 1; d <= 9; d++) if ((mask & (1 << (d - 1))) !== 0) out.push(d);
      return out;
    };
    expect(digitsOf(EVEN_DIGITS_MASK)).toEqual([2, 4, 6, 8]);
    expect(digitsOf(ODD_DIGITS_MASK)).toEqual([1, 3, 5, 7, 9]);
    expect(EVEN_DIGITS_MASK & ODD_DIGITS_MASK).toBe(0);
    expect(EVEN_DIGITS_MASK | ODD_DIGITS_MASK).toBe(ALL_DIGITS_MASK);
  });

  it('a marked cell may only draw even digits, an unmarked one only odd', () => {
    const marks = Array.from({ length: 81 }, (_, i) => i % 2 === 0);
    expect(allowedMaskForCell(marks, 0)).toBe(EVEN_DIGITS_MASK);
    expect(allowedMaskForCell(marks, 1)).toBe(ODD_DIGITS_MASK);
  });

  it('parityAllows treats an empty cell as unconstrained', () => {
    const marks = Array.from({ length: 81 }, () => true);
    expect(parityAllows(marks, 0, 0)).toBe(true);
    expect(parityAllows(marks, 0, 4)).toBe(true);
    expect(parityAllows(marks, 0, 5)).toBe(false);
  });

  it('isEvenDigit is the plain arithmetic test', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].filter(isEvenDigit)).toEqual([2, 4, 6, 8]);
  });
});

describe('marksFromSolution', () => {
  it('marks exactly the even cells, and there are always 36 of them', () => {
    for (const seed of ['a', 'b', 'c']) {
      const { solution, marks } = solutionAndMarks(seed);
      expect(marks).toHaveLength(81);
      for (let i = 0; i < 81; i++) expect(marks[i]).toBe(isEvenDigit(solution[i]!));
      expect(marks.filter(Boolean)).toHaveLength(EVEN_CELL_COUNT);
    }
  });

  it('every row, column and box holds exactly four marked cells', () => {
    const { marks } = solutionAndMarks('rows');
    for (let u = 0; u < 9; u++) {
      let row = 0;
      let col = 0;
      let box = 0;
      for (let k = 0; k < 9; k++) {
        if (marks[u * 9 + k]) row++;
        if (marks[k * 9 + u]) col++;
        const r = Math.floor(u / 3) * 3 + Math.floor(k / 3);
        const c = (u % 3) * 3 + (k % 3);
        if (marks[r * 9 + c]) box++;
      }
      expect([row, col, box]).toEqual([4, 4, 4]);
    }
  });

  it('refuses an incomplete grid — marks are meaningless without a solution', () => {
    const partial = Array.from({ length: 81 }, (_, i) => (i === 5 ? 0 : 1));
    expect(() => marksFromSolution(partial)).toThrow(/complete solution/i);
  });

  it('rejects a wrong-length grid', () => {
    expect(() => marksFromSolution([1, 2, 3])).toThrow(/length-81/i);
  });
});

describe('conflicts: the two distinct ways an entry can be wrong', () => {
  it('a peer clash reports the peers and no parity break', () => {
    const { solution, marks } = solutionAndMarks('peers');
    const grid = solution.slice() as number[];
    // Empty a cell, then try the digit that its row neighbour already holds,
    // choosing a neighbour of the same parity so ONLY the peer rule is broken.
    const cell = 40;
    const truth = solution[cell]!;
    grid[cell] = 0;
    const rowStart = Math.floor(cell / 9) * 9;
    let clashDigit = 0;
    for (let k = 0; k < 9; k++) {
      const other = rowStart + k;
      if (other === cell) continue;
      if (isEvenDigit(solution[other]!) === isEvenDigit(truth)) {
        clashDigit = solution[other]!;
        break;
      }
    }
    expect(clashDigit).toBeGreaterThan(0);
    const c = evenOddConflictsForPlacement(grid, marks, cell, clashDigit);
    expect(c.peers.length).toBeGreaterThan(0);
    expect(c.parity).toBe(false);
    expect(isEvenOddPlacementLegal(grid, marks, cell, clashDigit)).toBe(false);
  });

  it('a parity break reports parity and points at no other cell', () => {
    const { marks } = solutionAndMarks('parity');
    // An EMPTY grid on purpose. In a full solution with one cell blanked, the
    // peers already hold every digit but the truth, so no wrong-parity digit is
    // ever peer-free and the case under test could not arise. Empty, the only
    // thing that can be wrong is the parity — which is exactly the case that
    // has no partner cell to highlight.
    const grid = Array.from({ length: 81 }, () => 0);
    const cell = 0;
    let wrongParity = 0;
    for (let d = 1; d <= 9; d++) {
      if (isEvenDigit(d) !== marks[cell]) {
        wrongParity = d;
        break;
      }
    }
    expect(wrongParity).toBeGreaterThan(0);
    const c = evenOddConflictsForPlacement(grid, marks, cell, wrongParity);
    expect(c.parity).toBe(true);
    expect(c.peers).toEqual([]);
    expect(isEvenOddPlacementLegal(grid, marks, cell, wrongParity)).toBe(false);
  });

  it('the truth is always legal in its own solution', () => {
    const { solution, marks } = solutionAndMarks('truth');
    for (let i = 0; i < 81; i++) {
      const grid = solution.slice() as number[];
      grid[i] = 0;
      expect(isEvenOddPlacementLegal(grid, marks, i, solution[i]!)).toBe(true);
    }
  });

  it('is hypothetical: the cell’s own current digit never counts against it', () => {
    const { solution, marks } = solutionAndMarks('hypothetical');
    for (const i of [0, 17, 40, 80]) {
      expect(isEvenOddPlacementLegal(solution, marks, i, solution[i]!)).toBe(true);
    }
  });

  it('placing 0 (clearing) is never a conflict', () => {
    const { solution, marks } = solutionAndMarks('clear');
    const c = evenOddConflictsForPlacement(solution, marks, 3, 0);
    expect(c).toEqual({ peers: [], parity: false });
  });

  it('rejects bad input rather than guessing', () => {
    const { solution, marks } = solutionAndMarks('bad');
    expect(() => evenOddConflictsForPlacement(solution, marks, -1, 4)).toThrow(/out of range/i);
    expect(() => evenOddConflictsForPlacement(solution, marks, 81, 4)).toThrow(/out of range/i);
    expect(() => evenOddConflictsForPlacement(solution, marks, 0, 10)).toThrow(/out of range/i);
    expect(() => evenOddConflictsForPlacement(solution, marks.slice(1), 0, 4)).toThrow(/length 81/i);
  });
});

describe('findEvenOddConflicts', () => {
  it('a solved board is clean', () => {
    const { solution, marks } = solutionAndMarks('clean');
    const found = findEvenOddConflicts(solution, marks);
    expect(found.ok).toBe(true);
    expect(found.cells.size).toBe(0);
    expect(found.parityCells.size).toBe(0);
  });

  it('separates a parity break from a peer clash', () => {
    const { solution, marks } = solutionAndMarks('separate');
    const grid = solution.slice() as number[];
    // Flip one cell to the opposite parity: guaranteed to be a parity break,
    // and it may or may not also clash with a peer.
    const cell = 12;
    grid[cell] = marks[cell] ? 1 : 2;
    const found = findEvenOddConflicts(grid, marks);
    expect(found.ok).toBe(false);
    expect(found.parityCells.has(cell)).toBe(true);
  });

  it('a classically valid board can still break Even/Odd', () => {
    const { solution, marks } = solutionAndMarks('classic-ok');
    // Swap two cells in the same row that hold digits of different parity:
    // still a permutation of the row, so no peer clash, but both parities wrong.
    const grid = solution.slice() as number[];
    const rowStart = 27;
    let a = -1;
    let b = -1;
    for (let k = 0; k < 9 && b < 0; k++) {
      for (let j = k + 1; j < 9; j++) {
        if (isEvenDigit(solution[rowStart + k]!) !== isEvenDigit(solution[rowStart + j]!)) {
          a = rowStart + k;
          b = rowStart + j;
          break;
        }
      }
    }
    expect(b).toBeGreaterThan(-1);
    grid[a] = solution[b]!;
    grid[b] = solution[a]!;
    const found = findEvenOddConflicts(grid, marks);
    expect(found.cells.size).toBeGreaterThan(0);
    expect(found.parityCells.has(a)).toBe(true);
    expect(found.parityCells.has(b)).toBe(true);
  });
});

describe('candidates', () => {
  it('an empty cell never offers a digit of the wrong parity', () => {
    const { solution, marks } = solutionAndMarks('candidates');
    for (const i of [0, 5, 23, 44, 61, 80]) {
      const grid = solution.slice() as number[];
      grid[i] = 0;
      for (const d of evenOddCandidatesForCell(grid, marks, i)) {
        expect(isEvenDigit(d)).toBe(marks[i]);
      }
    }
  });

  it('candidates and conflicts agree on every empty cell', () => {
    const { solution, marks } = solutionAndMarks('agree');
    const grid = solution.slice() as number[];
    for (const i of [3, 19, 47, 72]) grid[i] = 0;
    for (const i of [3, 19, 47, 72]) {
      const cands = evenOddCandidatesForCell(grid, marks, i);
      for (let d = 1; d <= 9; d++) {
        expect(cands.includes(d as 1)).toBe(isEvenOddPlacementLegal(grid, marks, i, d));
      }
    }
  });

  it('the truth is always among a cell’s candidates', () => {
    const { solution, marks } = solutionAndMarks('truth-cand');
    for (let i = 0; i < 81; i++) {
      const grid = solution.slice() as number[];
      grid[i] = 0;
      expect(evenOddCandidatesForCell(grid, marks, i)).toContain(solution[i]);
    }
  });
});

describe('isEvenOddSolved', () => {
  it('true for the solution it was derived from', () => {
    const { solution, marks } = solutionAndMarks('solved');
    expect(isEvenOddSolved(solution, marks)).toBe(true);
  });

  it('false while any cell is empty', () => {
    const { solution, marks } = solutionAndMarks('incomplete');
    const grid = solution.slice() as number[];
    grid[10] = 0;
    expect(isEvenOddSolved(grid, marks)).toBe(false);
  });

  it('false for a full board whose parity is wrong, even if classically valid', () => {
    const { solution } = solutionAndMarks('inverted');
    // Invert every mark: the grid is a perfect classic solution, and every
    // single cell now has the wrong parity. Checking the rules rather than
    // comparing to a stored solution is what catches this.
    const inverted = solution.map((v) => !isEvenDigit(v));
    expect(isEvenOddSolved(solution, inverted)).toBe(false);
  });
});
