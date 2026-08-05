import {
  applySingleTechnique,
  rate,
  type RateStepSnapshot,
  type RatedSolverLogEntry,
} from '../src/engine/techniqueSolver/rate';
import { generateRatedFreePlay } from '../src/engine/generatorRated';
import {
  IMPLEMENTED_TECHNIQUE_IDS,
  SIMPLE_COLORING_MAX_CHAIN_LENGTH,
  TIER_OF_TECHNIQUE,
  type RatingTechniqueId,
} from '../src/engine/techniqueSolver/contract';

/**
 * Advanced and Expert techniques: NAKED_QUAD, HIDDEN_QUAD, SIMPLE_COLORING,
 * X_WING, SWORDFISH.
 *
 * The pattern of every test here is the same: never trust the solver's own word
 * for what it did. Each fixture is re-derived from the board state as it stood
 * immediately BEFORE the step, using helpers written from the definition of the
 * technique rather than from the implementation, and every eliminated candidate
 * is checked against the known solution.
 */

// ---------------------------------------------------------------------------
// Board helpers, deliberately rebuilt here rather than imported from the engine
// ---------------------------------------------------------------------------

const ROW = (c: number) => Math.floor(c / 9);
const COL = (c: number) => c % 9;
const BOX = (c: number) => Math.floor(ROW(c) / 3) * 3 + Math.floor(COL(c) / 3);

const ROWS = Array.from({ length: 9 }, (_, r) => Array.from({ length: 9 }, (_, c) => r * 9 + c));
const COLS = Array.from({ length: 9 }, (_, c) => Array.from({ length: 9 }, (_, r) => r * 9 + c));
const BOXES = Array.from({ length: 9 }, (_, b) =>
  Array.from({ length: 9 }, (_, k) => {
    const br = Math.floor(b / 3) * 3 + Math.floor(k / 3);
    const bc = (b % 3) * 3 + (k % 3);
    return br * 9 + bc;
  }),
);
const ALL_UNITS = [...ROWS, ...COLS, ...BOXES];

const sees = (a: number, b: number) =>
  a !== b && (ROW(a) === ROW(b) || COL(a) === COL(b) || BOX(a) === BOX(b));

const bit = (d: number) => 1 << (d - 1);
const hasDigit = (mask: number, d: number) => (mask & bit(d)) !== 0;
const digitsOf = (mask: number) => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => hasDigit(mask, d));

function toGrid(s: string): number[] {
  return Array.from(s, (ch) => Number(ch));
}

/** Cells of the unit named by a `row:N` / `col:N` / `box:N` token. */
function unitCells(kind: string, index: number): number[] {
  if (kind === 'row') return ROWS[index]!;
  if (kind === 'col') return COLS[index]!;
  return BOXES[index]!;
}

// ---------------------------------------------------------------------------
// Note parsing (mirrors apps/sudoku/.../logicHint.ts, so drift shows up here)
// ---------------------------------------------------------------------------

type Notes = {
  unit: { kind: string; index: number } | null;
  cells: number[];
  elims: number[];
  digits: number[];
  lines: number[];
  rule: string | null;
  fish: string | null;
};

function parseNotes(notes: string | undefined): Notes {
  const out: Notes = { unit: null, cells: [], elims: [], digits: [], lines: [], rule: null, fish: null };
  for (const token of (notes ?? '').split(' ')) {
    let m = /^(row|col|box):([0-8])$/.exec(token);
    if (m) {
      out.unit = { kind: m[1]!, index: Number(m[2]) };
      continue;
    }
    m = /^cells:([\d,]+)$/.exec(token);
    if (m) {
      out.cells = m[1]!.split(',').map(Number);
      continue;
    }
    m = /^elims:([\d,]+)$/.exec(token);
    if (m) {
      out.elims = m[1]!.split(',').map(Number);
      continue;
    }
    m = /^lines:([\d,]+)$/.exec(token);
    if (m) {
      out.lines = m[1]!.split(',').map(Number);
      continue;
    }
    m = /^d:([1-9]+)$/.exec(token);
    if (m) {
      out.digits = m[1]!.split('').map(Number);
      continue;
    }
    m = /^rule:(\w+)$/.exec(token);
    if (m) {
      out.rule = m[1]!;
      continue;
    }
    m = /^fish:(row|col)$/.exec(token);
    if (m) out.fish = m[1]!;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Running a puzzle and capturing the board before/after every step
// ---------------------------------------------------------------------------

type Trace = {
  log: readonly RatedSolverLogEntry[];
  /** Board after step i. */
  after: RateStepSnapshot[];
  /** Board before step i (candidates and values). */
  before: (i: number) => { values: readonly number[]; candidates: readonly number[] };
};

function trace(puzzle: string): Trace {
  const after: RateStepSnapshot[] = [];
  const result = rate(toGrid(puzzle), {
    checkUniqueness: false,
    onStep: (s) => after.push(s),
  });
  const initial = initialState(toGrid(puzzle));
  return {
    log: result.log,
    after,
    before: (i) => (i === 0 ? initial : { values: after[i - 1]!.values, candidates: after[i - 1]!.candidates }),
  };
}

/** Candidates implied by the givens alone, computed independently of the engine. */
function initialState(grid: readonly number[]) {
  const values = grid.slice();
  const candidates = grid.map((v, i) => {
    if (v !== 0) return 0;
    let mask = 0x1ff;
    for (let p = 0; p < 81; p++) {
      if (!sees(i, p)) continue;
      const pv = values[p]!;
      if (pv !== 0) mask &= ~bit(pv);
    }
    return mask;
  });
  return { values, candidates };
}

function stepOf(t: Trace, technique: RatingTechniqueId): { index: number; entry: RatedSolverLogEntry } {
  const index = t.log.findIndex((e) => e.technique === technique);
  expect(index).toBeGreaterThanOrEqual(0);
  return { index, entry: t.log[index]! };
}

/** Candidates the step removed, per cell. */
function removedByStep(t: Trace, index: number): Map<number, number[]> {
  const before = t.before(index).candidates;
  const afterCands = t.after[index]!.candidates;
  const out = new Map<number, number[]>();
  for (let c = 0; c < 81; c++) {
    const lost = before[c]! & ~afterCands[c]!;
    if (lost !== 0) out.set(c, digitsOf(lost));
  }
  return out;
}

/** The heart of it: nothing a step removes may be the cell's true value. */
function expectEliminationsSound(removed: Map<number, number[]>, solution: string) {
  const sol = toGrid(solution);
  for (const [cell, digits] of removed) {
    for (const d of digits) {
      expect({ cell, d, truth: sol[cell] }).not.toEqual({ cell, d, truth: d });
    }
  }
}

// ---------------------------------------------------------------------------
// Fixtures — each is a real puzzle on which the named technique genuinely fires
// ---------------------------------------------------------------------------

const NAKED_QUAD_FIXTURE = {
  puzzle: '000301000500906008003004205904000000020400001080003000000018490060000870000000000',
  solution: '842351769517926348693874215954182637326497581781563924235718496169245873478639152',
};

const HIDDEN_QUAD_FIXTURE = {
  puzzle: '800009050720000300006000090004050960900632000000000000382000004600200000000500700',
  solution: '843719652729465381516328497234157968978632145165894273382976514657241839491583726',
};

const SIMPLE_COLORING_FIXTURE = {
  puzzle: '005200004030050908000490001000800060500030007070009000001000805090000003000002070',
  solution: '915268734436751928782493651143827569529136487678549312261374895897615243354982176',
};

const X_WING_FIXTURE = {
  puzzle: '706002509000000102000930000050023060009800750004000003000000000040018006300240000',
  solution: '716482539893675142425931678158723964239864751674159283582396417947518326361247895',
};

const SWORDFISH_FIXTURE = {
  puzzle: '000906240400030000060500000100008007002000408003600001030070000000005809600400070',
  solution: '317986245425731986869524713146258397592317468783649521931872654274165839658493172',
};

// ---------------------------------------------------------------------------
// NAKED_QUAD
// ---------------------------------------------------------------------------

describe('NAKED_QUAD', () => {
  test('fires on the pinned board and its eliminations are the ones the pattern justifies', () => {
    const t = trace(NAKED_QUAD_FIXTURE.puzzle);
    const { index, entry } = stepOf(t, 'NAKED_QUAD');
    const notes = parseNotes(entry.notes);
    const before = t.before(index);

    expect(notes.unit).not.toBeNull();
    expect(notes.cells).toHaveLength(4);
    expect(notes.digits).toHaveLength(4);

    // The four cells between them hold exactly four digits — that is the pattern.
    let union = 0;
    for (const c of notes.cells) {
      union |= before.candidates[c]!;
      expect(before.values[c]).toBe(0);
    }
    expect(digitsOf(union)).toEqual(notes.digits);
    expect(digitsOf(union)).toHaveLength(4);

    // Therefore those four digits are used up inside the unit, and can go from
    // every other empty cell of it — and from nowhere else on the board.
    const cells = unitCells(notes.unit!.kind, notes.unit!.index);
    const removed = removedByStep(t, index);
    let removedCount = 0;
    for (const [cell, digits] of removed) {
      expect(cells).toContain(cell);
      expect(notes.cells).not.toContain(cell);
      for (const d of digits) expect(notes.digits).toContain(d);
      removedCount += digits.length;
    }
    expect(removedCount).toBe(entry.eliminations);
    expect(entry.eliminations).toBeGreaterThan(0);
    expect(entry.placements).toBe(0);

    // Every removal must also be independently checked against the truth.
    expectEliminationsSound(removed, NAKED_QUAD_FIXTURE.solution);
  });
});

// ---------------------------------------------------------------------------
// HIDDEN_QUAD
// ---------------------------------------------------------------------------

describe('HIDDEN_QUAD', () => {
  test('fires in isolation and only strips non-member digits from the four cells', () => {
    const step = applySingleTechnique('HIDDEN_QUAD', toGrid(HIDDEN_QUAD_FIXTURE.puzzle));
    expect(step).not.toBeNull();
    const notes = parseNotes(step!.notes);
    expect(notes.unit).not.toBeNull();
    expect(notes.cells).toHaveLength(4);
    expect(notes.digits).toHaveLength(4);

    const cells = unitCells(notes.unit!.kind, notes.unit!.index);
    const before = step!.candidatesBefore;

    // Each of the four digits is confined to these four cells within the unit,
    // and between them they cover all four — that is what makes it a quad
    // rather than a smaller hidden subset. Individual digits may sit in only
    // some of the four.
    const covered = new Set<number>();
    for (const d of notes.digits) {
      const holders = cells.filter((c) => step!.values[c] === 0 && hasDigit(before[c]!, d));
      expect(holders.length).toBeGreaterThanOrEqual(2);
      for (const c of holders) {
        expect(notes.cells).toContain(c);
        covered.add(c);
      }
    }
    expect([...covered].sort((a, b) => a - b)).toEqual([...notes.cells].sort((a, b) => a - b));

    // So nothing else can live in them.
    const removed = new Map<number, number[]>();
    let removedCount = 0;
    for (let c = 0; c < 81; c++) {
      const lost = before[c]! & ~step!.candidatesAfter[c]!;
      if (lost === 0) continue;
      removed.set(c, digitsOf(lost));
      removedCount += digitsOf(lost).length;
      expect(notes.cells).toContain(c);
      for (const d of digitsOf(lost)) expect(notes.digits).not.toContain(d);
    }
    expect(removedCount).toBe(step!.eliminations);
    expect(step!.eliminations).toBeGreaterThan(0);

    expectEliminationsSound(removed, HIDDEN_QUAD_FIXTURE.solution);
  });
});

// ---------------------------------------------------------------------------
// SIMPLE_COLORING
// ---------------------------------------------------------------------------

/** Conjugate links for one digit, rebuilt from the definition. */
function colourChain(
  values: readonly number[],
  candidates: readonly number[],
  d: number,
): { colour: Map<number, number>; component: Map<number, number>; linksOf: (cell: number) => number } {
  const edges = new Set<string>();
  for (const cells of ALL_UNITS) {
    const holders = cells.filter((c) => values[c] === 0 && hasDigit(candidates[c]!, d));
    if (holders.length === 2) edges.add(`${Math.min(...holders)}-${Math.max(...holders)}`);
  }
  const adj = new Map<number, number[]>();
  for (const e of edges) {
    const [a, b] = e.split('-').map(Number) as [number, number];
    (adj.get(a) ?? adj.set(a, []).get(a)!).push(b);
    (adj.get(b) ?? adj.set(b, []).get(b)!).push(a);
  }
  const colour = new Map<number, number>();
  const component = new Map<number, number>();
  let id = 0;
  for (const root of [...adj.keys()].sort((a, b) => a - b)) {
    if (component.has(root)) continue;
    const q = [root];
    component.set(root, id);
    colour.set(root, 0);
    for (let i = 0; i < q.length; i++) {
      for (const nb of adj.get(q[i]!)!) {
        if (component.has(nb)) continue;
        component.set(nb, id);
        colour.set(nb, colour.get(q[i]!)! ^ 1);
        q.push(nb);
      }
    }
    id++;
  }
  // Links belonging to each connected chain, counted separately: the contract's
  // chain-length cap is about the one chain a step uses, not the whole board.
  const perComponent = new Array<number>(id).fill(0);
  for (const e of edges) {
    const a = Number(e.split('-')[0]);
    const id2 = component.get(a)!;
    perComponent[id2] = (perComponent[id2] ?? 0) + 1;
  }
  return { colour, component, linksOf: (cell) => perComponent[component.get(cell)!] ?? 0 };
}

describe('SIMPLE_COLORING', () => {
  test('fires on the pinned board and the colour chain really justifies the removals', () => {
    const t = trace(SIMPLE_COLORING_FIXTURE.puzzle);
    const { index, entry } = stepOf(t, 'SIMPLE_COLORING');
    const notes = parseNotes(entry.notes);
    const before = t.before(index);

    expect(notes.digits).toHaveLength(1);
    const d = notes.digits[0]!;
    const [a, b] = notes.cells as [number, number];

    const chain = colourChain(before.values, before.candidates, d);
    // Both anchors are in the same conjugate-link chain.
    expect(chain.component.get(a)).toBeDefined();
    expect(chain.component.get(a)).toBe(chain.component.get(b));

    const removed = removedByStep(t, index);
    const compId = chain.component.get(a)!;
    const members = [...chain.component.entries()].filter(([, c]) => c === compId).map(([cell]) => cell);

    if (notes.rule === 'trap') {
      // Two same-coloured cells that see each other: that colour is impossible.
      expect(chain.colour.get(a)).toBe(chain.colour.get(b));
      expect(sees(a, b)).toBe(true);
      const dead = chain.colour.get(a)!;
      for (const [cell, digits] of removed) {
        expect(digits).toEqual([d]);
        expect(members).toContain(cell);
        expect(chain.colour.get(cell)).toBe(dead);
      }
    } else {
      expect(notes.rule).toBe('wrap');
      expect(chain.colour.get(a)).not.toBe(chain.colour.get(b));
      for (const [cell, digits] of removed) {
        expect(digits).toEqual([d]);
        // Outside the chain, but seeing both of its colours.
        expect(members).not.toContain(cell);
        expect(members.some((m) => chain.colour.get(m) === 0 && sees(m, cell))).toBe(true);
        expect(members.some((m) => chain.colour.get(m) === 1 && sees(m, cell))).toBe(true);
      }
    }

    // Contract 6.3: a colouring step may use at most 8 inference links.
    expect(entry.inference_links).toBe(chain.linksOf(a));
    expect(entry.inference_links).toBeGreaterThan(0);
    expect(entry.inference_links).toBeLessThanOrEqual(SIMPLE_COLORING_MAX_CHAIN_LENGTH);
    expect(entry.branch_depth).toBe(0);
    expect(entry.placements).toBe(0);

    expectEliminationsSound(removed, SIMPLE_COLORING_FIXTURE.solution);
  });

  test('never reports a colour chain longer than the contract allows', () => {
    let coloured = 0;
    for (const difficulty of ['advanced', 'expert'] as const) {
      for (let k = 0; k < 4; k++) {
        const g = generateRatedFreePlay(difficulty, { seedString: `colour-cap-${difficulty}-${k}` });
        for (const entry of g.rating.log) {
          if (entry.technique !== 'SIMPLE_COLORING') continue;
          coloured++;
          expect(entry.inference_links).toBeGreaterThan(0);
          expect(entry.inference_links).toBeLessThanOrEqual(SIMPLE_COLORING_MAX_CHAIN_LENGTH);
        }
      }
    }
    expect(coloured).toBeGreaterThan(0);
  }, 600_000);
});

// ---------------------------------------------------------------------------
// Fish: X_WING and SWORDFISH
// ---------------------------------------------------------------------------

function expectValidFish(t: Trace, technique: 'X_WING' | 'SWORDFISH', size: 2 | 3, solution: string) {
  const { index, entry } = stepOf(t, technique);
  const notes = parseNotes(entry.notes);
  const before = t.before(index);

  expect(notes.digits).toHaveLength(1);
  const d = notes.digits[0]!;
  expect(notes.lines).toHaveLength(size);
  expect(notes.fish === 'row' || notes.fish === 'col').toBe(true);

  const rowBased = notes.fish === 'row';
  const baseLines = rowBased ? ROWS : COLS;
  const coverLines = rowBased ? COLS : ROWS;
  const baseIndexOf = rowBased ? ROW : COL;
  const coverIndexOf = rowBased ? COL : ROW;

  // Each base line holds the digit in 2..size places, and together they span
  // exactly `size` cover lines. That is the whole of the fish argument.
  const covers = new Set<number>();
  for (const line of notes.lines) {
    const holders = baseLines[line]!.filter(
      (c) => before.values[c] === 0 && hasDigit(before.candidates[c]!, d),
    );
    expect(holders.length).toBeGreaterThanOrEqual(2);
    expect(holders.length).toBeLessThanOrEqual(size);
    for (const c of holders) covers.add(coverIndexOf(c));
  }
  expect(covers.size).toBe(size);

  // So the digit is used up inside the base lines, and goes from the rest of
  // the cover lines — and from nothing else.
  const removed = removedByStep(t, index);
  let removedCount = 0;
  for (const [cell, digits] of removed) {
    expect(digits).toEqual([d]);
    expect(covers.has(coverIndexOf(cell))).toBe(true);
    expect(notes.lines).not.toContain(baseIndexOf(cell));
    removedCount += 1;
  }
  expect(removedCount).toBe(entry.eliminations);
  expect(entry.eliminations).toBeGreaterThan(0);
  expect(entry.placements).toBe(0);
  expect(entry.inference_links).toBe(0);
  expect(entry.branch_depth).toBe(0);

  // Every cover-line cell outside the base lines that held the digit must have
  // been cleared — a fish that only does part of its job is a bug.
  for (const cover of covers) {
    for (const c of coverLines[cover]!) {
      if (before.values[c] !== 0) continue;
      if (notes.lines.includes(baseIndexOf(c))) continue;
      if (!hasDigit(before.candidates[c]!, d)) continue;
      expect(removed.get(c)).toEqual([d]);
    }
  }

  expectEliminationsSound(removed, solution);
}

describe('X_WING', () => {
  test('fires on the pinned board with exactly the eliminations the pattern justifies', () => {
    expectValidFish(trace(X_WING_FIXTURE.puzzle), 'X_WING', 2, X_WING_FIXTURE.solution);
  });
});

describe('SWORDFISH', () => {
  test('fires on the pinned board with exactly the eliminations the pattern justifies', () => {
    expectValidFish(trace(SWORDFISH_FIXTURE.puzzle), 'SWORDFISH', 3, SWORDFISH_FIXTURE.solution);
  });
});

// ---------------------------------------------------------------------------
// The one that matters most: no technique may ever remove a true candidate
// ---------------------------------------------------------------------------

describe('step-by-step soundness audit', () => {
  const FIXTURES = [
    NAKED_QUAD_FIXTURE,
    HIDDEN_QUAD_FIXTURE,
    SIMPLE_COLORING_FIXTURE,
    X_WING_FIXTURE,
    SWORDFISH_FIXTURE,
  ];

  /**
   * After every single step, every empty cell must still hold its true value as
   * a candidate, and every filled cell must hold its true value. A technique
   * that eliminated a true candidate would corrupt the puzzle silently; this is
   * the check that makes that impossible to ship.
   */
  function auditSolve(puzzle: readonly number[], solution: readonly number[]) {
    const failures: string[] = [];
    const result = rate(puzzle, {
      checkUniqueness: false,
      onStep: ({ step, values, candidates }) => {
        for (let c = 0; c < 81; c++) {
          const truth = solution[c]!;
          if (values[c] !== 0) {
            if (values[c] !== truth) {
              failures.push(`step ${step.step_index} (${step.technique}) placed ${values[c]} in cell ${c}, truth ${truth}`);
            }
          } else if (!hasDigit(candidates[c]!, truth)) {
            failures.push(`step ${step.step_index} (${step.technique}) removed true candidate ${truth} from cell ${c} — notes "${step.notes ?? ''}"`);
          }
        }
      },
    });
    return { failures, result };
  }

  test.each(FIXTURES.map((f, i) => [i, f] as const))(
    'fixture %i: no step ever removes a true candidate',
    (_i, fixture) => {
      const { failures } = auditSolve(toGrid(fixture.puzzle), toGrid(fixture.solution));
      expect(failures).toEqual([]);
    },
  );

  test('no step ever removes a true candidate, across every tier and many seeds', () => {
    let steps = 0;
    const seen = new Set<RatingTechniqueId>();
    for (const difficulty of ['novice', 'skilled', 'advanced', 'expert', 'fiendish', 'ultimate'] as const) {
      for (let k = 0; k < 4; k++) {
        const g = generateRatedFreePlay(difficulty, { seedString: `audit-${difficulty}-${k}` });
        const { failures, result } = auditSolve(g.puzzle, g.solution);
        expect(failures).toEqual([]);
        steps += result.log.length;
        for (const t of result.techniquesUsed) seen.add(t);
      }
    }
    expect(steps).toBeGreaterThan(200);
    // The sweep has to have actually exercised the new work, or it proves nothing.
    expect(Array.from(seen)).toContain('SIMPLE_COLORING');
  }, 900_000);

  test('the same audit holds when each technique is run on its own', () => {
    // Running a technique out of ladder order is the harshest case: nothing
    // cheaper has tidied the board up first.
    for (let k = 0; k < 40; k++) {
      const g = generateRatedFreePlay('expert', { seedString: `solo-audit-${k}`, maxAttempts: 2 });
      for (const technique of IMPLEMENTED_TECHNIQUE_IDS) {
        const step = applySingleTechnique(technique, g.puzzle);
        if (step === null) continue;
        for (let c = 0; c < 81; c++) {
          const truth = g.solution[c]!;
          if (step.values[c] !== 0) {
            expect(step.values[c]).toBe(truth);
          } else {
            expect(hasDigit(step.candidatesAfter[c]!, truth)).toBe(true);
          }
        }
      }
    }
  }, 900_000);
});

// ---------------------------------------------------------------------------
// Determinism (contract acceptance checks E1 and E2)
// ---------------------------------------------------------------------------

describe('determinism', () => {
  const ALL = [
    NAKED_QUAD_FIXTURE,
    HIDDEN_QUAD_FIXTURE,
    SIMPLE_COLORING_FIXTURE,
    X_WING_FIXTURE,
    SWORDFISH_FIXTURE,
  ];

  test.each(ALL.map((f, i) => [i, f] as const))(
    'E1 fixture %i: rating the same puzzle twice is byte-identical',
    (_i, fixture) => {
      const a = rate(toGrid(fixture.puzzle));
      const b = rate(toGrid(fixture.puzzle));
      expect(a.log).toEqual(b.log);
      expect(a.tier).toBe(b.tier);
      expect(a.tierFloor).toBe(b.tierFloor);
      expect(a.highestTechnique).toBe(b.highestTechnique);
      expect(a.techniquesUsed).toEqual(b.techniquesUsed);
      expect(a.metrics).toEqual(b.metrics);
      expect(a.grid).toEqual(b.grid);
    },
  );

  test('the observer hook cannot change the rating', () => {
    const quiet = rate(toGrid(X_WING_FIXTURE.puzzle));
    const watched = rate(toGrid(X_WING_FIXTURE.puzzle), { onStep: () => undefined });
    expect(watched.log).toEqual(quiet.log);
    expect(watched.metrics).toEqual(quiet.metrics);
  });

  /**
   * E2 pins: these are the ratings the fixed tie-breaks produce today. If a
   * change to scan order moves any of them, the rating has drifted and the
   * change needs a contract version bump, not a fixture update.
   *
   * The naked-quad board used to be one the solver could not finish, and pinned
   * the honest-floor path. Now that wings and chains are implemented it solves
   * through to the end and rates Fiendish on its W-wing — a plain example of
   * what implementing a technique does to a rating, and exactly the kind of move
   * these pins exist to make visible.
   */
  test('E2: pinned tier and highest technique for every fixture', () => {
    const pins = [
      { puzzle: NAKED_QUAD_FIXTURE.puzzle, tier: 'fiendish', tierFloor: 'fiendish', highest: 'W_WING' },
      { puzzle: SIMPLE_COLORING_FIXTURE.puzzle, tier: 'advanced', tierFloor: 'advanced', highest: 'SIMPLE_COLORING' },
      { puzzle: X_WING_FIXTURE.puzzle, tier: 'expert', tierFloor: 'expert', highest: 'X_WING' },
      { puzzle: SWORDFISH_FIXTURE.puzzle, tier: 'expert', tierFloor: 'expert', highest: 'SWORDFISH' },
    ] as const;

    for (const pin of pins) {
      const r = rate(toGrid(pin.puzzle));
      expect({
        id: pin.puzzle.slice(0, 12),
        tier: r.tier,
        tierFloor: r.tierFloor,
        highest: r.highestTechnique,
      }).toEqual({
        id: pin.puzzle.slice(0, 12),
        tier: pin.tier,
        tierFloor: pin.tierFloor,
        highest: pin.highest,
      });
      // A reported tier always equals the tier of the hardest technique used.
      if (r.tier !== null) expect(TIER_OF_TECHNIQUE[r.highestTechnique!]).toBe(r.tier);
      expect(r.metrics.backtracking_used).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// Log shape — apps/sudoku/.../logicHint.ts parses these notes
// ---------------------------------------------------------------------------

describe('solver log shape', () => {
  test('every note is made of tokens the hint parser understands', () => {
    // Same token grammar as logicHint.ts's parseStepNotes, plus the extra
    // debug-only tokens it is designed to ignore. A note that matched none of
    // these would silently degrade the in-game Logic hint.
    const TOKEN =
      /^(?:(?:row|col|box):[0-8](?:->(?:row|col|box):[0-8])?|cell:\d{1,2}|cells:[\d,]+|elims:[\d,]+|lines:[\d,]+|d:[1-9]+|rule:(?:trap|wrap|xywing|xyzwing|wwing|aic|forcing|ur1|ur2|ur4)|links:\d+|depth:\d+|nodes:\d+|fish:(?:row|col))$/;

    const puzzles = [
      NAKED_QUAD_FIXTURE.puzzle,
      HIDDEN_QUAD_FIXTURE.puzzle,
      SIMPLE_COLORING_FIXTURE.puzzle,
      X_WING_FIXTURE.puzzle,
      SWORDFISH_FIXTURE.puzzle,
    ];
    let checked = 0;
    for (const puzzle of puzzles) {
      for (const entry of rate(toGrid(puzzle), { checkUniqueness: false }).log) {
        expect(entry.notes).toBeDefined();
        for (const token of entry.notes!.split(' ')) {
          expect({ technique: entry.technique, token, ok: TOKEN.test(token) }).toEqual({
            technique: entry.technique,
            token,
            ok: true,
          });
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  test('contract section 2: subsets and fish report no links and no branching', () => {
    // Techniques in THIS file are all plain patterns: they trace no chain and
    // assume nothing. Chain and branch reporting for the wings, AIC, forcing
    // chains and unique rectangles is pinned in
    // `techniqueSolverWingsChainsUniqueness.test.ts`.
    const PLAIN: readonly RatingTechniqueId[] = [
      'FULL_HOUSE',
      'NAKED_SINGLE',
      'HIDDEN_SINGLE',
      'NAKED_PAIR',
      'HIDDEN_PAIR',
      'POINTING_PAIR_TRIPLE',
      'CLAIMING_BOX_LINE',
      'NAKED_TRIPLE',
      'HIDDEN_TRIPLE',
      'NAKED_QUAD',
      'HIDDEN_QUAD',
      'X_WING',
      'SWORDFISH',
    ];

    for (const fixture of [SIMPLE_COLORING_FIXTURE, X_WING_FIXTURE, SWORDFISH_FIXTURE, NAKED_QUAD_FIXTURE]) {
      const r = rate(toGrid(fixture.puzzle), { checkUniqueness: false });
      expect(r.metrics.backtracking_used).toBe(false);
      for (const entry of r.log) {
        expect(entry.placements + entry.eliminations).toBeGreaterThan(0);
        if (entry.technique === 'SIMPLE_COLORING') {
          expect(entry.inference_links).toBeGreaterThan(0);
          expect(entry.branch_depth).toBe(0);
        } else if (PLAIN.includes(entry.technique)) {
          expect({ t: entry.technique, links: entry.inference_links, depth: entry.branch_depth }).toEqual({
            t: entry.technique,
            links: 0,
            depth: 0,
          });
        }
      }
    }
  });
});
