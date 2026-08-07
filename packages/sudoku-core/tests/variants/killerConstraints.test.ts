import {
  COMBINATIONS,
  MAX_CAGE_SIZE,
  cageCandidateMask,
  cageOfCell,
  cageSumsFromSolution,
  findKillerConflicts,
  isCageConnected,
  isKillerPlacementLegal,
  isKillerSolved,
  isPossibleCageSum,
  killerCandidatesForCell,
  killerConflictsForPlacement,
  orthogonalNeighbours,
  sumBounds,
  validateCages,
  type KillerCages,
} from '../../src/engine/variants/killerConstraints';

const digitsOf = (mask: number): number[] => {
  const out: number[] = [];
  for (let d = 1; d <= 9; d++) if ((mask & (1 << (d - 1))) !== 0) out.push(d);
  return out;
};

describe('combination tables', () => {
  it('every listed combination really has the size and sum it is filed under', () => {
    for (let size = 1; size <= 9; size++) {
      for (let sum = 0; sum <= 45; sum++) {
        for (const mask of COMBINATIONS[size]![sum]!) {
          const ds = digitsOf(mask);
          expect(ds).toHaveLength(size);
          expect(ds.reduce((a, b) => a + b, 0)).toBe(sum);
        }
      }
    }
  });

  it('the table is complete: all 511 non-empty digit sets appear exactly once', () => {
    const seen = new Set<number>();
    let count = 0;
    for (let size = 1; size <= 9; size++) {
      for (let sum = 0; sum <= 45; sum++) {
        for (const mask of COMBINATIONS[size]![sum]!) {
          expect(seen.has(mask)).toBe(false);
          seen.add(mask);
          count++;
        }
      }
    }
    expect(count).toBe(511);
  });

  it('knows the textbook cages', () => {
    // The ones every Killer player memorises: they have exactly one combination.
    expect(COMBINATIONS[2]![17]!.map(digitsOf)).toEqual([[8, 9]]);
    expect(COMBINATIONS[2]![3]!.map(digitsOf)).toEqual([[1, 2]]);
    expect(COMBINATIONS[3]![6]!.map(digitsOf)).toEqual([[1, 2, 3]]);
    expect(COMBINATIONS[3]![24]!.map(digitsOf)).toEqual([[7, 8, 9]]);
    // And a whole row must be 45.
    expect(COMBINATIONS[9]![45]!).toHaveLength(1);
  });

  it('sum bounds match the tables', () => {
    for (let size = 1; size <= 9; size++) {
      const { min, max } = sumBounds(size);
      expect(COMBINATIONS[size]![min]!.length).toBeGreaterThan(0);
      expect(COMBINATIONS[size]![max]!.length).toBeGreaterThan(0);
      if (min > 0) expect(COMBINATIONS[size]![min - 1]!).toHaveLength(0);
      if (max < 45) expect(COMBINATIONS[size]![max + 1]!).toHaveLength(0);
      expect(isPossibleCageSum(size, min)).toBe(true);
      expect(isPossibleCageSum(size, min - 1)).toBe(false);
    }
  });
});

describe('cageCandidateMask: the propagation that makes Killer solvable', () => {
  it('a two-cell cage summing to 17 is {8,9} before anything is placed', () => {
    expect(digitsOf(cageCandidateMask(2, 17, 0))).toEqual([8, 9]);
  });

  it('placing the 9 in that cage leaves only the 8', () => {
    expect(digitsOf(cageCandidateMask(1, 8, 1 << 8))).toEqual([8]);
  });

  it('excludes digits already used in the cage', () => {
    // Three cells summing to 6 is {1,2,3}; with the 2 placed, 4 remains across two cells: {1,3}.
    expect(digitsOf(cageCandidateMask(2, 4, 1 << 1))).toEqual([1, 3]);
  });

  it('returns nothing when the remainder is unreachable', () => {
    expect(cageCandidateMask(1, 10, 0)).toBe(0);
    expect(cageCandidateMask(2, 1, 0)).toBe(0);
    expect(cageCandidateMask(2, 18, 0)).toBe(0);
    expect(cageCandidateMask(3, 45, 0)).toBe(0);
  });
});

describe('cage geometry', () => {
  it('orthogonal neighbours respect the board edges', () => {
    expect(orthogonalNeighbours(0).sort((a, b) => a - b)).toEqual([1, 9]);
    expect(orthogonalNeighbours(80).sort((a, b) => a - b)).toEqual([71, 79]);
    expect(orthogonalNeighbours(40)).toHaveLength(4);
  });

  it('connectivity is orthogonal, not diagonal', () => {
    expect(isCageConnected([0, 1, 2])).toBe(true);
    expect(isCageConnected([0, 9, 18])).toBe(true);
    expect(isCageConnected([0, 1, 10])).toBe(true);
    expect(isCageConnected([0, 10])).toBe(false); // diagonal only
    expect(isCageConnected([0, 2])).toBe(false);
    expect(isCageConnected([])).toBe(false);
  });
});

describe('validateCages', () => {
  const fullBoard = (): number[][] =>
    Array.from({ length: 81 }, (_, i) => [i]);

  it('accepts a legal partition', () => {
    const cages = fullBoard().map((cells) => ({ cells, sum: 5 }));
    expect(validateCages(cages)).toEqual({ ok: true });
  });

  it('rejects an uncovered cell', () => {
    const cages = fullBoard().slice(0, 80).map((cells) => ({ cells, sum: 5 }));
    const res = validateCages(cages);
    expect(res.ok).toBe(false);
  });

  it('rejects a cell claimed by two cages', () => {
    const cages: KillerCages = [
      { cells: [0], sum: 1 },
      { cells: [0], sum: 1 },
    ];
    expect(validateCages(cages).ok).toBe(false);
  });

  it('rejects a disconnected cage and an impossible sum', () => {
    expect(validateCages([{ cells: [0, 2], sum: 5 }]).ok).toBe(false);
    expect(validateCages([{ cells: [0, 1], sum: 1 }]).ok).toBe(false);
  });

  it('rejects an oversized cage', () => {
    const cells = Array.from({ length: MAX_CAGE_SIZE + 1 }, (_, i) => i);
    expect(validateCages([{ cells, sum: 30 }]).ok).toBe(false);
  });
});

describe('conflicts: the three distinct ways an entry can be wrong', () => {
  // A tiny hand-built board: one two-cell cage across the top-left corner summing to 5.
  const cages: KillerCages = [{ cells: [0, 1], sum: 5 }];
  const cageOf = Array.from({ length: 81 }, (_, i) => (i === 0 || i === 1 ? 0 : -1));

  it('a peer clash reports the peer', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    grid[8] = 4; // same row as cell 0, not in the cage
    const c = killerConflictsForPlacement(grid, cages, cageOf, 0, 4);
    expect(c.peers).toEqual([8]);
    expect(c.cageRepeat).toEqual([]);
  });

  it('a cage repeat is a rule break in its own right', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    grid[1] = 2;
    // Cells 0 and 1 share a row anyway, so this also clashes — what matters is that the cage
    // repeat is reported SEPARATELY, because it is a different mistake with different advice.
    const c = killerConflictsForPlacement(grid, cages, cageOf, 0, 2);
    expect(c.cageRepeat).toEqual([1]);
  });

  it('a digit that makes the total unreachable is flagged, with no cell to blame', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    // The cage needs 5 across two cells: {1,4} or {2,3}. A 9 cannot be part of any of them.
    const c = killerConflictsForPlacement(grid, cages, cageOf, 0, 9);
    expect(c.cageSum).toBe(true);
    expect(c.peers).toEqual([]);
    expect(c.cageRepeat).toEqual([]);
    expect(isKillerPlacementLegal(grid, cages, cageOf, 0, 9)).toBe(false);
  });

  it('a digit that keeps the total reachable is legal', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    for (const d of [1, 2, 3, 4]) {
      expect(isKillerPlacementLegal(grid, cages, cageOf, 0, d)).toBe(true);
    }
  });

  it('candidates are exactly the digits that keep the cage satisfiable', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    expect(killerCandidatesForCell(grid, cages, cageOf, 0)).toEqual([1, 2, 3, 4]);
    grid[1] = 2;
    expect(killerCandidatesForCell(grid, cages, cageOf, 0)).toEqual([3]);
  });

  it('board-level conflicts flag every cell of a broken cage', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    grid[0] = 9; // makes 5 unreachable
    const found = findKillerConflicts(grid, cages);
    expect(found.ok).toBe(false);
    expect(found.cageSumCells.has(0)).toBe(true);
    expect(found.cageSumCells.has(1)).toBe(true);
  });

  it('a complete board with a wrong total does not count as solved', () => {
    const solution = Array.from({ length: 81 }, (_, i) => ((i % 9) + 1) as number);
    const wrongCages: KillerCages = [{ cells: [0, 1], sum: 99 }];
    expect(isKillerSolved(solution, wrongCages)).toBe(false);
  });
});

describe('cageSumsFromSolution', () => {
  it('sums each group from the solution and sorts its cells', () => {
    const solution = Array.from({ length: 81 }, (_, i) => ((i % 9) + 1) as number);
    const cages = cageSumsFromSolution([[1, 0]], solution);
    expect(cages[0]!.cells).toEqual([0, 1]);
    expect(cages[0]!.sum).toBe(solution[0]! + solution[1]!);
  });

  it('refuses an incomplete solution', () => {
    const partial = Array.from({ length: 81 }, () => 0);
    expect(() => cageSumsFromSolution([[0]], partial)).toThrow(/complete solution/i);
  });
});

describe('cageOfCell', () => {
  it('maps each cell to its cage and rejects overlap', () => {
    const map = cageOfCell([
      { cells: [0, 1], sum: 5 },
      { cells: [2], sum: 3 },
    ]);
    expect(map[0]).toBe(0);
    expect(map[1]).toBe(0);
    expect(map[2]).toBe(1);
    expect(map[3]).toBe(-1);
    expect(() =>
      cageOfCell([
        { cells: [0], sum: 1 },
        { cells: [0], sum: 1 },
      ]),
    ).toThrow(/more than one cage/i);
  });
});
