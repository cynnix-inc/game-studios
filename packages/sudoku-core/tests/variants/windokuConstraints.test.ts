import {
  IN_WINDOKU_BOX,
  WBOX_OF,
  WINDOKU_BOX_CELLS,
  WINDOKU_PEERS,
  WINDOKU_UNITS,
  findWindokuConflicts,
  isWindokuPlacementLegal,
  isWindokuSolved,
  sharedWindokuUnits,
  windokuBoxesAreComplete,
  windokuCandidatesForCell,
  windokuConflictsForPlacement,
} from '../../src/engine/variants/windokuConstraints';
import { generateWindokuSolutionGrid } from '../../src/engine/variants/windokuSolve';
import { createRng } from '../../src/engine/rng';

const empty = () => Array.from({ length: 81 }, () => 0);

describe('Windoku geometry', () => {
  test('the four windows are the expected cells', () => {
    expect(WINDOKU_BOX_CELLS).toEqual([
      [10, 11, 12, 19, 20, 21, 28, 29, 30], // rows 1..3, cols 1..3
      [14, 15, 16, 23, 24, 25, 32, 33, 34], // rows 1..3, cols 5..7
      [46, 47, 48, 55, 56, 57, 64, 65, 66], // rows 5..7, cols 1..3
      [50, 51, 52, 59, 60, 61, 68, 69, 70], // rows 5..7, cols 5..7
    ]);
  });

  test('the windows are disjoint and cover exactly 36 cells', () => {
    const seen = new Set<number>();
    for (const cells of WINDOKU_BOX_CELLS) {
      for (const i of cells) {
        expect(seen.has(i)).toBe(false);
        seen.add(i);
      }
    }
    expect(seen.size).toBe(36);
    expect(IN_WINDOKU_BOX.filter(Boolean)).toHaveLength(36);
    for (let i = 0; i < 81; i++) {
      expect(IN_WINDOKU_BOX[i]).toBe(WBOX_OF[i]! >= 0);
      if (WBOX_OF[i]! >= 0) expect(WINDOKU_BOX_CELLS[WBOX_OF[i]!]).toContain(i);
    }
  });

  test('there are 31 units, each of 9 cells', () => {
    expect(WINDOKU_UNITS).toHaveLength(31);
    for (const u of WINDOKU_UNITS) expect(u.cells).toHaveLength(9);
    expect(WINDOKU_UNITS.filter((u) => u.kind === 'wbox')).toHaveLength(4);
  });

  test('peer counts: 20 outside windows (centre included), 23 or 24 inside', () => {
    expect(WINDOKU_PEERS[1]).toHaveLength(20); // r0c1, outside every window
    // Unlike Sudoku X, the centre cell gains nothing: r4c4 is in no window.
    expect(WINDOKU_PEERS[40]).toHaveLength(20);
    // 2x2 overlap with the window's corner classic box: 23 peers.
    expect(WINDOKU_PEERS[10]).toHaveLength(23); // r1c1
    expect(WINDOKU_PEERS[20]).toHaveLength(23); // r2c2
    // The other five window cells: 24 peers.
    expect(WINDOKU_PEERS[12]).toHaveLength(24); // r1c3
    expect(WINDOKU_PEERS[30]).toHaveLength(24); // r3c3
    // Every window cell is 23 or 24; every other cell exactly 20.
    for (let i = 0; i < 81; i++) {
      const n = WINDOKU_PEERS[i]!.length;
      if (IN_WINDOKU_BOX[i]!) expect([23, 24]).toContain(n);
      else expect(n).toBe(20);
    }
  });

  test('peer relation is symmetric and excludes self', () => {
    for (let i = 0; i < 81; i++) {
      expect(WINDOKU_PEERS[i]).not.toContain(i);
      for (const j of WINDOKU_PEERS[i]!) expect(WINDOKU_PEERS[j]).toContain(i);
    }
  });

  test('sharedWindokuUnits reports every shared unit', () => {
    // r1c1 and r1c2: same row, same box, same window.
    expect(sharedWindokuUnits(10, 11)).toEqual(['row', 'box', 'wbox']);
    // r1c1 and r3c3: different row, column and box — window only.
    expect(sharedWindokuUnits(10, 30)).toEqual(['wbox']);
    // r1c3 and r3c1: boxes 1 and 3 — window only.
    expect(sharedWindokuUnits(12, 28)).toEqual(['wbox']);
    // r1c1 (window 0) and r1c5 (window 1): row only — windows are disjoint.
    expect(sharedWindokuUnits(10, 14)).toEqual(['row']);
    // r0c0 is outside every window; r1c1 shares only the box with it.
    expect(sharedWindokuUnits(0, 10)).toEqual(['box']);
    expect(sharedWindokuUnits(5, 5)).toEqual([]);
    expect(sharedWindokuUnits(1, 30)).toEqual([]); // r0c1 vs r3c3: nothing shared
  });
});

describe('windokuConflictsForPlacement', () => {
  test('empty board: everything is legal', () => {
    const g = empty();
    for (let i = 0; i < 81; i++) {
      const r = windokuConflictsForPlacement(g, i, 5);
      expect(r.ok).toBe(true);
      expect(r.cells).toEqual([]);
    }
  });

  test('erasing (value 0) never conflicts', () => {
    const g = empty();
    g[10] = 5;
    g[30] = 5; // deliberately already conflicting
    expect(windokuConflictsForPlacement(g, 20, 0).ok).toBe(true);
  });

  test('catches a row conflict', () => {
    const g = empty();
    g[3] = 7; // r0c3, box 1
    const r = windokuConflictsForPlacement(g, 7, 7); // r0c7, box 2 — shares the row only
    expect(r.ok).toBe(false);
    expect(r.cells).toEqual([3]);
    expect(r.conflicts[0]!.units).toEqual(['row']);
  });

  test('catches a column conflict', () => {
    const g = empty();
    g[3] = 7; // r0c3
    const r = windokuConflictsForPlacement(g, 30, 7); // r3c3
    expect(r.ok).toBe(false);
    expect(r.cells).toEqual([3]);
    expect(r.conflicts[0]!.units).toEqual(['col']);
  });

  test('catches a box conflict', () => {
    const g = empty();
    g[0] = 7; // r0c0
    const r = windokuConflictsForPlacement(g, 11, 7); // r1c2, same box, different row+col
    expect(r.ok).toBe(false);
    expect(r.conflicts[0]!.units).toEqual(['box']);
  });

  test('catches a WINDOW-ONLY conflict', () => {
    const g = empty();
    g[10] = 4; // r1c1, window 0
    // r3c3 (idx 30): different row, different column, different box.
    expect(sharedWindokuUnits(10, 30)).toEqual(['wbox']);
    const r = windokuConflictsForPlacement(g, 30, 4);
    expect(r.ok).toBe(false);
    expect(r.cells).toEqual([10]);
    expect(r.conflicts[0]!.units).toEqual(['wbox']);
  });

  test('window-only conflicts exist in all four windows', () => {
    // (corner, opposite corner) of each window share nothing classic.
    for (const [a, b] of [
      [12, 28], // window 0: r1c3 vs r3c1
      [16, 32], // window 1: r1c7 vs r3c5
      [48, 64], // window 2: r5c3 vs r7c1
      [52, 68], // window 3: r5c7 vs r7c5
    ] as const) {
      expect(sharedWindokuUnits(a, b)).toEqual(['wbox']);
      const g = empty();
      g[a] = 6;
      const r = windokuConflictsForPlacement(g, b, 6);
      expect(r.ok).toBe(false);
      expect(r.conflicts[0]!.units).toEqual(['wbox']);
    }
  });

  test('a classic-legal placement can still be illegal in Windoku', () => {
    const g = empty();
    g[10] = 4;
    // Legal under classic rules (no shared row/col/box)...
    expect(sharedWindokuUnits(10, 30)).not.toContain('row');
    expect(sharedWindokuUnits(10, 30)).not.toContain('col');
    expect(sharedWindokuUnits(10, 30)).not.toContain('box');
    // ...but illegal here, purely because of the window.
    expect(isWindokuPlacementLegal(g, 30, 4)).toBe(false);
  });

  test('reports every unit when a peer conflicts in more than one', () => {
    const g = empty();
    g[10] = 9; // r1c1
    const r = windokuConflictsForPlacement(g, 20, 9); // r2c2: same box AND same window
    expect(r.ok).toBe(false);
    expect(r.conflicts[0]!.units).toEqual(['box', 'wbox']);
  });

  test('reports multiple conflicting peers, ascending', () => {
    const g = empty();
    g[13] = 6; // r1c4 — same row as cell 10
    g[30] = 6; // r3c3 — same window only
    g[46] = 6; // r5c1 — same column (in window 2, a DIFFERENT window)
    const r = windokuConflictsForPlacement(g, 10, 6);
    expect(r.cells).toEqual([13, 30, 46]);
    expect(r.conflicts.map((c) => c.units)).toEqual([['row'], ['wbox'], ['col']]);
  });

  test('is hypothetical: it ignores whatever already sits in the cell', () => {
    const g = empty();
    g[10] = 4;
    g[30] = 4; // already an illegal board state
    // Checking the cell that holds the digit still reports the other one.
    expect(windokuConflictsForPlacement(g, 30, 4).cells).toEqual([10]);
    // And a different digit in the same cell is fine.
    expect(windokuConflictsForPlacement(g, 30, 5).ok).toBe(true);
  });

  test('rejects bad input', () => {
    expect(() => windokuConflictsForPlacement(empty(), 81, 1)).toThrow();
    expect(() => windokuConflictsForPlacement(empty(), -1, 1)).toThrow();
    expect(() => windokuConflictsForPlacement(empty(), 0, 10)).toThrow();
    expect(() => windokuConflictsForPlacement(Array.from({ length: 80 }, () => 0), 0, 1)).toThrow();
  });
});

describe('findWindokuConflicts', () => {
  test('clean partial board is ok', () => {
    const g = empty();
    g[0] = 1;
    g[10] = 2;
    const r = findWindokuConflicts(g);
    expect(r.ok).toBe(true);
    expect(r.cells).toEqual([]);
    expect(r.pairs).toEqual([]);
  });

  test('finds a window-only conflict pair once', () => {
    const g = empty();
    g[10] = 4;
    g[30] = 4;
    const r = findWindokuConflicts(g);
    expect(r.ok).toBe(false);
    expect(r.pairs).toHaveLength(1);
    expect(r.pairs[0]).toEqual({ a: 10, b: 30, value: 4, units: ['wbox'] });
    expect(r.cells).toEqual([10, 30]);
  });

  test('finds row, col, box and window breaks together', () => {
    const g = empty();
    g[10] = 5; // r1c1
    g[13] = 5; // r1c4 — row
    g[46] = 5; // r5c1 — column
    g[30] = 5; // r3c3 — window only
    g[20] = 5; // r2c2 — box AND window
    const r = findWindokuConflicts(g);
    const kinds = r.pairs.flatMap((p) => p.units);
    expect(kinds).toContain('row');
    expect(kinds).toContain('col');
    expect(kinds).toContain('box');
    expect(kinds).toContain('wbox');
    expect(r.cells).toEqual([10, 13, 20, 30, 46]);
  });

  test('a full valid Windoku solution has no conflicts', () => {
    const g = generateWindokuSolutionGrid(createRng('conflict-check'));
    expect(findWindokuConflicts(g).ok).toBe(true);
    expect(isWindokuSolved(g)).toBe(true);
    expect(windokuBoxesAreComplete(g)).toBe(true);
  });
});

describe('windokuCandidatesForCell', () => {
  test('empty board gives all nine digits', () => {
    expect(windokuCandidatesForCell(empty(), 20)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test('a filled cell has no candidates', () => {
    const g = empty();
    g[10] = 1;
    expect(windokuCandidatesForCell(g, 10)).toEqual([]);
  });

  test('the window removes candidates a classic solver would keep', () => {
    const g = empty();
    g[10] = 1; // window 0, different row/col/box from cell 30
    expect(windokuCandidatesForCell(g, 30)).not.toContain(1);
    // A cell outside that window is unaffected by the window rule.
    expect(windokuCandidatesForCell(g, 4)).toContain(1); // r0c4 — no shared unit with 10
  });
});

describe('windokuBoxesAreComplete', () => {
  test('false while incomplete', () => {
    expect(windokuBoxesAreComplete(empty())).toBe(false);
  });

  test('false when a window repeats a digit', () => {
    const g = generateWindokuSolutionGrid(createRng('window-broken'));
    const bad = Array.from(g);
    bad[10] = bad[20]!; // duplicate inside window 0
    expect(windokuBoxesAreComplete(bad)).toBe(false);
  });
});
