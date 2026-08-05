import {
  ANTI_DIAGONAL_CELLS,
  MAIN_DIAGONAL_CELLS,
  ON_ANTI_DIAGONAL,
  ON_MAIN_DIAGONAL,
  X_PEERS,
  X_UNITS,
  conflictsForPlacement,
  diagonalsAreComplete,
  findXConflicts,
  isXPlacementLegal,
  isXSolved,
  sharedXUnits,
  xCandidatesForCell,
} from '../../src/engine/variants/xConstraints';
import { generateXSolutionGrid } from '../../src/engine/variants/xSolve';
import { createRng } from '../../src/engine/rng';

const empty = () => Array.from({ length: 81 }, () => 0);

describe('Sudoku X geometry', () => {
  test('diagonals are the expected cells', () => {
    expect(MAIN_DIAGONAL_CELLS).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80]);
    expect(ANTI_DIAGONAL_CELLS).toEqual([8, 16, 24, 32, 40, 48, 56, 64, 72]);
  });

  test('cell 40 is the only cell on both diagonals', () => {
    const both = Array.from({ length: 81 }, (_, i) => i).filter(
      (i) => ON_MAIN_DIAGONAL[i]! && ON_ANTI_DIAGONAL[i]!,
    );
    expect(both).toEqual([40]);
  });

  test('there are 29 units, each of 9 cells', () => {
    expect(X_UNITS).toHaveLength(29);
    for (const u of X_UNITS) expect(u.cells).toHaveLength(9);
    expect(X_UNITS.filter((u) => u.kind === 'diagonal-main')).toHaveLength(1);
    expect(X_UNITS.filter((u) => u.kind === 'diagonal-anti')).toHaveLength(1);
  });

  test('peer counts: 20 off-diagonal, 26 on one diagonal, 32 at the centre', () => {
    expect(X_PEERS[1]).toHaveLength(20); // r0c1, off both diagonals
    expect(X_PEERS[0]).toHaveLength(26); // main diagonal corner
    expect(X_PEERS[8]).toHaveLength(26); // anti diagonal corner
    expect(X_PEERS[40]).toHaveLength(32); // centre, on both
  });

  test('peer relation is symmetric and excludes self', () => {
    for (let i = 0; i < 81; i++) {
      expect(X_PEERS[i]).not.toContain(i);
      for (const j of X_PEERS[i]!) expect(X_PEERS[j]).toContain(i);
    }
  });

  test('sharedXUnits reports every shared unit', () => {
    expect(sharedXUnits(0, 1)).toEqual(['row', 'box']);
    expect(sharedXUnits(0, 80)).toEqual(['diagonal-main']);
    expect(sharedXUnits(8, 72)).toEqual(['diagonal-anti']);
    // r0c0 and r1c1 are both in box 0 as well as on the main diagonal.
    expect(sharedXUnits(0, 10)).toEqual(['box', 'diagonal-main']);
    expect(sharedXUnits(40, 30)).toEqual(['box', 'diagonal-main']);
    // r0c0 and r3c3 / r4c4: different row, column and box — diagonal only.
    expect(sharedXUnits(0, 30)).toEqual(['diagonal-main']);
    expect(sharedXUnits(0, 40)).toEqual(['diagonal-main']);
    expect(sharedXUnits(5, 5)).toEqual([]);
    expect(sharedXUnits(1, 30)).toEqual([]); // r0c1 vs r3c3: nothing shared
  });
});

describe('conflictsForPlacement', () => {
  test('empty board: everything is legal', () => {
    const g = empty();
    for (let i = 0; i < 81; i++) {
      const r = conflictsForPlacement(g, i, 5);
      expect(r.ok).toBe(true);
      expect(r.cells).toEqual([]);
    }
  });

  test('erasing (value 0) never conflicts', () => {
    const g = empty();
    g[0] = 5;
    g[10] = 5; // deliberately already conflicting
    expect(conflictsForPlacement(g, 20, 0).ok).toBe(true);
  });

  test('catches a row conflict', () => {
    const g = empty();
    g[3] = 7; // r0c3, box 1
    const r = conflictsForPlacement(g, 7, 7); // r0c7, box 2 — shares the row only
    expect(r.ok).toBe(false);
    expect(r.cells).toEqual([3]);
    expect(r.conflicts[0]!.units).toEqual(['row']);
  });

  test('catches a column conflict', () => {
    const g = empty();
    g[3] = 7; // r0c3
    const r = conflictsForPlacement(g, 30, 7); // r3c3
    expect(r.ok).toBe(false);
    expect(r.cells).toEqual([3]);
    expect(r.conflicts[0]!.units).toEqual(['col']);
  });

  test('catches a box conflict', () => {
    const g = empty();
    g[0] = 7; // r0c0
    const r = conflictsForPlacement(g, 11, 7); // r1c2, same box, different row+col
    expect(r.ok).toBe(false);
    expect(r.conflicts[0]!.units).toEqual(['box']);
  });

  test('catches a DIAGONAL-ONLY conflict on the main diagonal', () => {
    const g = empty();
    g[0] = 4; // r0c0
    // r3c3 (idx 30): different row, different column, different box.
    expect(sharedXUnits(0, 30)).toEqual(['diagonal-main']);
    const r = conflictsForPlacement(g, 30, 4);
    expect(r.ok).toBe(false);
    expect(r.cells).toEqual([0]);
    expect(r.conflicts[0]!.units).toEqual(['diagonal-main']);
  });

  test('catches a DIAGONAL-ONLY conflict on the anti diagonal', () => {
    const g = empty();
    g[8] = 4; // r0c8
    // r3c5 (idx 32): different row, column and box.
    expect(sharedXUnits(8, 32)).toEqual(['diagonal-anti']);
    const r = conflictsForPlacement(g, 32, 4);
    expect(r.ok).toBe(false);
    expect(r.conflicts[0]!.units).toEqual(['diagonal-anti']);
  });

  test('a classic-legal placement can still be illegal in Sudoku X', () => {
    const g = empty();
    g[0] = 4;
    // Legal under classic rules (no shared row/col/box)...
    expect(sharedXUnits(0, 30)).not.toContain('row');
    expect(sharedXUnits(0, 30)).not.toContain('col');
    expect(sharedXUnits(0, 30)).not.toContain('box');
    // ...but illegal here, purely because of the diagonal.
    expect(isXPlacementLegal(g, 30, 4)).toBe(false);
  });

  test('the centre cell sees both diagonals', () => {
    const g = empty();
    g[0] = 3; // main diagonal
    expect(isXPlacementLegal(g, 40, 3)).toBe(false);

    const h = empty();
    h[8] = 3; // anti diagonal
    expect(isXPlacementLegal(h, 40, 3)).toBe(false);
  });

  test('reports every unit when a peer conflicts in more than one', () => {
    const g = empty();
    g[0] = 9; // r0c0
    const r = conflictsForPlacement(g, 10, 9); // r1c1: same box AND same main diagonal
    expect(r.ok).toBe(false);
    expect(r.conflicts[0]!.units).toEqual(['box', 'diagonal-main']);
  });

  test('reports multiple conflicting peers, ascending', () => {
    const g = empty();
    g[3] = 6; // r0c3 — same row as cell 0
    g[27] = 6; // r3c0 — same column as cell 0
    g[30] = 6; // r3c3 — same main diagonal only
    const r = conflictsForPlacement(g, 0, 6);
    expect(r.cells).toEqual([3, 27, 30]);
    expect(r.conflicts.map((c) => c.units)).toEqual([['row'], ['col'], ['diagonal-main']]);
  });

  test('is hypothetical: it ignores whatever already sits in the cell', () => {
    const g = empty();
    g[0] = 4;
    g[30] = 4; // already an illegal board state
    // Checking the cell that holds the digit still reports the other one.
    expect(conflictsForPlacement(g, 30, 4).cells).toEqual([0]);
    // And a different digit in the same cell is fine.
    expect(conflictsForPlacement(g, 30, 5).ok).toBe(true);
  });

  test('rejects bad input', () => {
    expect(() => conflictsForPlacement(empty(), 81, 1)).toThrow();
    expect(() => conflictsForPlacement(empty(), -1, 1)).toThrow();
    expect(() => conflictsForPlacement(empty(), 0, 10)).toThrow();
    expect(() => conflictsForPlacement(Array.from({ length: 80 }, () => 0), 0, 1)).toThrow();
  });
});

describe('findXConflicts', () => {
  test('clean partial board is ok', () => {
    const g = empty();
    g[0] = 1;
    g[10] = 2;
    const r = findXConflicts(g);
    expect(r.ok).toBe(true);
    expect(r.cells).toEqual([]);
    expect(r.pairs).toEqual([]);
  });

  test('finds a diagonal-only conflict pair once', () => {
    const g = empty();
    g[0] = 4;
    g[30] = 4;
    const r = findXConflicts(g);
    expect(r.ok).toBe(false);
    expect(r.pairs).toHaveLength(1);
    expect(r.pairs[0]).toEqual({ a: 0, b: 30, value: 4, units: ['diagonal-main'] });
    expect(r.cells).toEqual([0, 30]);
  });

  test('finds row, col, box and diagonal breaks together', () => {
    const g = empty();
    g[0] = 5;
    g[4] = 5; // r0c4 — row
    g[45] = 5; // r5c0 — column
    g[30] = 5; // r3c3 — main diagonal only
    g[10] = 5; // r1c1 — box AND main diagonal
    const r = findXConflicts(g);
    const kinds = r.pairs.flatMap((p) => p.units);
    expect(kinds).toContain('row');
    expect(kinds).toContain('col');
    expect(kinds).toContain('box');
    expect(kinds).toContain('diagonal-main');
    expect(r.cells).toEqual([0, 4, 10, 30, 45]);
  });

  test('a full valid Sudoku X solution has no conflicts', () => {
    const g = generateXSolutionGrid(createRng('conflict-check'));
    expect(findXConflicts(g).ok).toBe(true);
    expect(isXSolved(g)).toBe(true);
    expect(diagonalsAreComplete(g)).toBe(true);
  });
});

describe('xCandidatesForCell', () => {
  test('empty board gives all nine digits', () => {
    expect(xCandidatesForCell(empty(), 40)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test('a filled cell has no candidates', () => {
    const g = empty();
    g[0] = 1;
    expect(xCandidatesForCell(g, 0)).toEqual([]);
  });

  test('the diagonal removes candidates a classic solver would keep', () => {
    const g = empty();
    g[0] = 1; // main diagonal, different row/col/box from cell 30
    expect(xCandidatesForCell(g, 30)).not.toContain(1);
    // A cell off that diagonal is unaffected by the diagonal rule.
    expect(xCandidatesForCell(g, 21)).toContain(1); // r2c3 — no shared unit with 0
  });
});

describe('diagonalsAreComplete', () => {
  test('false while incomplete', () => {
    expect(diagonalsAreComplete(empty())).toBe(false);
  });

  test('false when a diagonal repeats a digit', () => {
    const g = generateXSolutionGrid(createRng('diag-broken'));
    const bad = Array.from(g);
    bad[0] = bad[10]!; // duplicate on the main diagonal
    expect(diagonalsAreComplete(bad)).toBe(false);
  });
});
