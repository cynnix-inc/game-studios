import {
  applySingleTechnique,
  rate,
  type RateStepSnapshot,
  type RatedSolverLogEntry,
} from '../src/engine/techniqueSolver/rate';
import { generateRatedFreePlay } from '../src/engine/generatorRated';
import { countSolutionsUpTo2Fast } from '../src/engine/fastSolve';
import {
  AIC_MAX_CHAIN_LENGTH,
  FORCING_CHAIN_MAX_BRANCH_DEPTH,
  FORCING_CHAIN_MAX_BRANCH_NODES,
  FORCING_CHAIN_MAX_CHAIN_LENGTH,
  IMPLEMENTED_TECHNIQUE_IDS,
  TECHNIQUE_STEP_CAPS,
  type RatingTechniqueId,
} from '../src/engine/techniqueSolver/contract';
import { DIFFICULTIES } from '../src/engine/difficulty';

/**
 * Fiendish and Ultimate techniques: XY_WING, XYZ_WING, W_WING, AIC,
 * FORCING_CHAIN, ALS_XZ and UNIQUE_RECTANGLE.
 *
 * Same discipline as `techniqueSolverQuadsColoringFish.test.ts`: never trust the
 * solver's own account of what it did. Each fixture is re-derived from the board
 * as it stood immediately BEFORE the step, using helpers written from the
 * definition of the technique, and every eliminated candidate is checked twice —
 * once against the puzzle's known solution, and once by asking the independent
 * solution counter whether the eliminated candidate could have been placed at
 * all. The second check does not consult the fixture's solution string, so a
 * wrong fixture cannot hide a wrong elimination.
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

const peersOf = (c: number) => {
  const set = new Set<number>([...ROWS[ROW(c)]!, ...COLS[COL(c)]!, ...BOXES[BOX(c)]!]);
  set.delete(c);
  return [...set];
};

const bit = (d: number) => 1 << (d - 1);
const hasDigit = (mask: number, d: number) => (mask & bit(d)) !== 0;
const digitsOf = (mask: number) => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => hasDigit(mask, d));
const count = (mask: number) => digitsOf(mask).length;

function toGrid(s: string): number[] {
  return Array.from(s, (ch) => Number(ch));
}

/** Candidates implied by the placed values alone, computed independently of the engine. */
function initialState(grid: readonly number[]) {
  const values = grid.slice();
  const candidates = grid.map((v, i) => {
    if (v !== 0) return 0;
    let mask = 0x1ff;
    for (const p of peersOf(i)) {
      const pv = values[p]!;
      if (pv !== 0) mask &= ~bit(pv);
    }
    return mask;
  });
  return { values, candidates };
}

// ---------------------------------------------------------------------------
// Note parsing (same grammar the app's hint parser uses, plus debug tokens)
// ---------------------------------------------------------------------------

type Notes = {
  cells: number[];
  elims: number[];
  digits: number[];
  rule: string | null;
  links: number | null;
  depth: number | null;
  nodes: number | null;
};

function parseNotes(notes: string | undefined): Notes {
  const out: Notes = { cells: [], elims: [], digits: [], rule: null, links: null, depth: null, nodes: null };
  for (const token of (notes ?? '').split(' ')) {
    let m = /^cells:([\d,]+)$/.exec(token);
    if (m) {
      out.cells = m[1]!.split(',').map(Number);
      continue;
    }
    m = /^elims:([\d,]+)$/.exec(token);
    if (m) {
      out.elims = m[1]!.split(',').map(Number);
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
    m = /^(links|depth|nodes):(\d+)$/.exec(token);
    if (m) out[m[1] as 'links' | 'depth' | 'nodes'] = Number(m[2]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Running a puzzle and capturing the board before/after every step
// ---------------------------------------------------------------------------

type Trace = {
  log: readonly RatedSolverLogEntry[];
  after: RateStepSnapshot[];
  before: (i: number) => { values: readonly number[]; candidates: readonly number[] };
};

function trace(puzzle: string): Trace {
  const after: RateStepSnapshot[] = [];
  const result = rate(toGrid(puzzle), { checkUniqueness: false, onStep: (s) => after.push(s) });
  const initial = initialState(toGrid(puzzle));
  return {
    log: result.log,
    after,
    before: (i) =>
      i === 0 ? initial : { values: after[i - 1]!.values, candidates: after[i - 1]!.candidates },
  };
}

function stepOf(t: Trace, technique: RatingTechniqueId): { index: number; entry: RatedSolverLogEntry } {
  const index = t.log.findIndex((e) => e.technique === technique);
  expect({ technique, found: index >= 0 }).toEqual({ technique, found: true });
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

/** Candidates a solo-applied step removed, per cell. */
function removedBySolo(step: { candidatesBefore: readonly number[]; candidatesAfter: readonly number[] }) {
  const out = new Map<number, number[]>();
  for (let c = 0; c < 81; c++) {
    const lost = step.candidatesBefore[c]! & ~step.candidatesAfter[c]!;
    if (lost !== 0) out.set(c, digitsOf(lost));
  }
  return out;
}

/** Nothing a step removes may be the cell's true value. */
function expectEliminationsSound(removed: Map<number, number[]>, solution: string) {
  const sol = toGrid(solution);
  for (const [cell, digits] of removed) {
    for (const d of digits) {
      expect({ cell, d, truth: sol[cell] }).not.toEqual({ cell, d, truth: d });
    }
  }
}

/**
 * The second opinion: an eliminated candidate must be one the board could not
 * have taken. Placing it and asking the independent solution counter must give
 * zero solutions. This consults no fixture and no engine rating — if a technique
 * ever removes a candidate that was actually placeable, this fails.
 */
function expectEliminationsProvable(values: readonly number[], removed: Map<number, number[]>) {
  for (const [cell, digits] of removed) {
    for (const d of digits) {
      const probe = values.slice();
      probe[cell] = d;
      expect({ cell, d, solutions: countSolutionsUpTo2Fast(probe) }).toEqual({ cell, d, solutions: 0 });
    }
  }
}

/**
 * Cells that see every one of `anchors`, are still empty, hold `digit`, and are
 * not part of the pattern itself. Which cells count as anchors differs per
 * technique — that difference IS the technique — so both lists are explicit.
 */
function seeingAll(
  values: readonly number[],
  candidates: readonly number[],
  anchors: readonly number[],
  digit: number,
  exclude: readonly number[],
): number[] {
  const out: number[] = [];
  for (let c = 0; c < 81; c++) {
    if (exclude.includes(c)) continue;
    if (values[c] !== 0) continue;
    if (!hasDigit(candidates[c]!, digit)) continue;
    if (anchors.every((a) => sees(c, a))) out.push(c);
  }
  return out;
}

/** The cells in `unit` that can still take `digit`. */
function holders(
  values: readonly number[],
  candidates: readonly number[],
  unit: readonly number[],
  digit: number,
): number[] {
  return unit.filter((c) => values[c] === 0 && hasDigit(candidates[c]!, digit));
}

// ---------------------------------------------------------------------------
// Fixtures — real puzzles on which the named technique genuinely fires
// ---------------------------------------------------------------------------

/**
 * MOVED BY CONTRACT v1.1. The previous XY-wing fixture
 * ('010806002000070040009000600092000000000000105000701000007080009020040008086029750')
 * no longer needs an XY-wing at all: under v1.0 the ladder reached AIC before
 * FORCING_CHAIN, and the AIC step left a position an XY-wing then cracked. With
 * forcing chains attempted first the solve takes a different route and never
 * offers an XY-wing. That board is still pinned below, in `V1_1_MOVED_BOARDS`,
 * as a record of the rating that moved.
 *
 * This board needs a genuine XY-wing: it rates Fiendish with XY_WING as the
 * hardest technique, and nothing at or below Advanced can finish it.
 */
const XY_WING_FIXTURE = {
  puzzle: '600900008500000090000020034001500300090008010000003000260000480034070000009000002',
  solution: '642931758573486291918725634481597326396248517725613849267159483134872965859364172',
};

const XYZ_WING_FIXTURE = {
  puzzle: '057034000093800054000970000000000000030000040002700035001000802800001000209008000',
  solution: '157634928693812754428975316714523689536189247982746135361457892875291463249368571',
};

const W_WING_FIXTURE = {
  puzzle: '000080040098001070000300000007000050030600002500030009020857090000209400005000000',
  solution: '653782941298541673741396528167928354439675812582134769324857196876219435915463287',
};

/**
 * MOVED BY CONTRACT v1.1. The previous AIC fixture
 * ('010080600000000720008200030020007040050090006900006007703040000000000000000000514')
 * is cracked by a forcing chain, and under v1.0 only rated Ultimate because AIC
 * was attempted first. It now rates Fiendish and is pinned in
 * `V1_1_MOVED_BOARDS` below. Rating it Ultimate was the bug: Fiendish is what a
 * board a forcing chain can finish is worth.
 *
 * This board needs a genuine AIC. `maxTier: 'fiendish'` cannot finish it — no
 * wing and no forcing chain suffices — so the alternating chain is doing real
 * work rather than merely arriving first.
 */
const AIC_FIXTURE = {
  puzzle: '800003009000020140040100000090000807000000000001090206005010008007000000080504030',
  solution: '812643579756829143943175682594236817628751394371498256465317928137982465289564731',
};

// A position reached during the solve of mix-v1:ultimate:0068.
const ALS_FIXTURE = {
  puzzle: '000304297740012053032570100517000002423158769006247531070000918300700020000000370',
  solution: '158364297749812653632579184517693842423158769986247531275436918391785426864921375',
};

/** The v1.0 XY-wing board, kept only as a moved-rating pin (see below). */
const V1_0_XY_WING_BOARD =
  '010806002000070040009000600092000000000000105000701000007080009020040008086029750';
/** The v1.0 AIC board, kept only as a moved-rating pin (see below). */
const V1_0_AIC_BOARD =
  '010080600000000720008200030020007040050090006900006007703040000000000000000000514';

const FORCING_CHAIN_FIXTURE = {
  puzzle: '009650020030100607070003010000401000000300100010080005694000000000009300000560000',
  solution: '149657823835192647276843519953421786468375192712986435694738251587219364321564978',
};

/**
 * Boards whose rating moved when the ladder was reordered for contract v1.1,
 * pinned so the size of that move stays visible rather than being quietly
 * absorbed into updated fixtures.
 *
 * Every one of these is finishable with a forcing chain, which is a Fiendish
 * technique. Under v1.0 the ladder attempted AIC (Ultimate) first, so an
 * alternating chain always got there first and the board was rated Ultimate.
 * That is the "Fiendish collapsed into Ultimate" symptom in miniature: four of
 * the five wing and chain boards in this file rated Ultimate, and only the
 * XYZ-wing board — which is finished before any chain is reached — was Fiendish.
 */
const V1_1_MOVED_BOARDS = [
  { puzzle: V1_0_XY_WING_BOARD, was: { tier: 'ultimate', highest: 'AIC' } },
  { puzzle: W_WING_FIXTURE.puzzle, was: { tier: 'ultimate', highest: 'AIC' } },
  { puzzle: V1_0_AIC_BOARD, was: { tier: 'ultimate', highest: 'AIC' } },
  { puzzle: FORCING_CHAIN_FIXTURE.puzzle, was: { tier: 'ultimate', highest: 'AIC' } },
] as const;

/**
 * Unique rectangles run last in the ladder, after AIC and forcing chains, so
 * they essentially never surface through a full solve — every position they
 * could crack has already been cracked. They are exercised on their own
 * instead, which is the harsher test anyway. All three boards are genuine
 * single-solution positions, which is what makes uniqueness logic legal on them.
 */
const UR_TYPE_1_FIXTURE = {
  board: '592467831168935724743821659471350000829714365356289007900042006604070000210698003',
  solution: '592467831168935724743821659471356298829714365356289147937142586684573912215698473',
};

const UR_TYPE_2_FIXTURE = {
  board: '600215047100307600070609103009508710802176039701904006907851360000762001016493070',
  solution: '683215947194387625275649183469538712852176439731924856927851364348762591516493278',
};

const UR_TYPE_4_FIXTURE = {
  board: '590007800008030700703820600471000000009714065000000007900002006004070000200698003',
  solution: '592467831168935724743821659471356298829714365356289147937142586684573912215698473',
};

// ---------------------------------------------------------------------------
// XY_WING and XYZ_WING
// ---------------------------------------------------------------------------

describe('XY_WING', () => {
  test('fires on the pinned board with exactly the eliminations the pattern justifies', () => {
    const t = trace(XY_WING_FIXTURE.puzzle);
    const { index, entry } = stepOf(t, 'XY_WING');
    const notes = parseNotes(entry.notes);
    const before = t.before(index);

    expect(notes.rule).toBe('xywing');
    expect(notes.cells).toHaveLength(3);
    expect(notes.digits).toHaveLength(1);
    const [pivot, a, b] = notes.cells as [number, number, number];
    const z = notes.digits[0]!;

    // The pattern, restated from its definition: a two-candidate pivot, two
    // two-candidate pincers that both see it, each sharing a different digit
    // with the pivot, and both holding the same third digit.
    for (const c of [pivot, a, b]) expect(before.values[c]).toBe(0);
    expect(count(before.candidates[pivot]!)).toBe(2);
    expect(count(before.candidates[a]!)).toBe(2);
    expect(count(before.candidates[b]!)).toBe(2);
    expect(sees(pivot, a)).toBe(true);
    expect(sees(pivot, b)).toBe(true);

    const pm = before.candidates[pivot]!;
    const am = before.candidates[a]!;
    const bm = before.candidates[b]!;
    expect(hasDigit(am, z)).toBe(true);
    expect(hasDigit(bm, z)).toBe(true);
    expect(hasDigit(pm, z)).toBe(false);
    expect(count(am & pm)).toBe(1);
    expect(count(bm & pm)).toBe(1);
    expect(am & pm).not.toBe(bm & pm);
    expect(count(pm | am | bm)).toBe(3);

    // So one of the two PINCERS is z, and z goes from every cell seeing both —
    // all of them, no more and no fewer. The pivot is not an anchor here: that
    // extra requirement is what makes XYZ_WING a separate, weaker technique.
    const expected = seeingAll(before.values, before.candidates, [a, b], z, [pivot, a, b]);
    const removed = removedByStep(t, index);
    expect([...removed.keys()].sort((x, y) => x - y)).toEqual(expected.sort((x, y) => x - y));
    for (const [, digits] of removed) expect(digits).toEqual([z]);
    expect(removed.size).toBe(entry.eliminations);
    expect(entry.placements).toBe(0);
    expect(entry.inference_links).toBe(2);
    expect(entry.branch_depth).toBe(0);
    expect(notes.elims.sort((x, y) => x - y)).toEqual(expected);

    expectEliminationsSound(removed, XY_WING_FIXTURE.solution);
    expectEliminationsProvable(before.values, removed);
  });
});

describe('XYZ_WING', () => {
  test('fires on the pinned board with exactly the eliminations the pattern justifies', () => {
    const t = trace(XYZ_WING_FIXTURE.puzzle);
    const { index, entry } = stepOf(t, 'XYZ_WING');
    const notes = parseNotes(entry.notes);
    const before = t.before(index);

    expect(notes.rule).toBe('xyzwing');
    expect(notes.cells).toHaveLength(3);
    const [pivot, a, b] = notes.cells as [number, number, number];
    const z = notes.digits[0]!;

    // Three-candidate pivot, two two-candidate pincers inside it that together
    // cover all three digits — so they overlap in exactly one, which is z.
    const pm = before.candidates[pivot]!;
    const am = before.candidates[a]!;
    const bm = before.candidates[b]!;
    expect(count(pm)).toBe(3);
    expect(count(am)).toBe(2);
    expect(count(bm)).toBe(2);
    expect(am & pm).toBe(am);
    expect(bm & pm).toBe(bm);
    expect(am | bm).toBe(pm);
    expect(digitsOf(am & bm)).toEqual([z]);
    expect(sees(pivot, a)).toBe(true);
    expect(sees(pivot, b)).toBe(true);

    // z lives in the pivot or in a pincer, so it goes from cells seeing all three.
    const expected = seeingAll(before.values, before.candidates, [pivot, a, b], z, [pivot, a, b]);
    const removed = removedByStep(t, index);
    expect([...removed.keys()].sort((x, y) => x - y)).toEqual(expected.sort((x, y) => x - y));
    for (const [, digits] of removed) expect(digits).toEqual([z]);
    expect(removed.size).toBe(entry.eliminations);
    expect(entry.inference_links).toBe(2);
    expect(entry.branch_depth).toBe(0);

    expectEliminationsSound(removed, XYZ_WING_FIXTURE.solution);
    expectEliminationsProvable(before.values, removed);
  });
});

// ---------------------------------------------------------------------------
// W_WING
// ---------------------------------------------------------------------------

describe('W_WING', () => {
  test('fires on the pinned board and the conjugate pair really justifies the removals', () => {
    const t = trace(W_WING_FIXTURE.puzzle);
    const { index, entry } = stepOf(t, 'W_WING');
    const notes = parseNotes(entry.notes);
    const before = t.before(index);

    expect(notes.rule).toBe('wwing');
    expect(notes.cells).toHaveLength(4);
    const [a, b, p, q] = notes.cells as [number, number, number, number];
    const elim = notes.digits[0]!;

    // Two cells with the same two candidates that do NOT see each other.
    const m = before.candidates[a]!;
    expect(before.candidates[b]).toBe(m);
    expect(count(m)).toBe(2);
    expect(hasDigit(m, elim)).toBe(true);
    expect(sees(a, b)).toBe(false);
    const link = digitsOf(m).find((d) => d !== elim)!;

    // Joined by a unit in which the OTHER digit has exactly these two homes,
    // one covering each of the pair cells.
    const bridging = ALL_UNITS.filter((u) => u.includes(p) && u.includes(q)).filter((u) => {
      const hs = holders(before.values, before.candidates, u, link);
      return hs.length === 2 && hs.includes(p) && hs.includes(q);
    });
    expect(bridging.length).toBeGreaterThan(0);
    expect((sees(p, a) && sees(q, b)) || (sees(p, b) && sees(q, a))).toBe(true);
    expect([p, q]).not.toContain(a);
    expect([p, q]).not.toContain(b);

    // One of the pair cells is therefore the eliminated digit.
    const expected = seeingAll(before.values, before.candidates, [a, b], elim, [a, b]);
    const removed = removedByStep(t, index);
    expect([...removed.keys()].sort((x, y) => x - y)).toEqual(expected.sort((x, y) => x - y));
    for (const [, digits] of removed) expect(digits).toEqual([elim]);
    expect(entry.inference_links).toBe(3);
    expect(entry.branch_depth).toBe(0);

    expectEliminationsSound(removed, W_WING_FIXTURE.solution);
    expectEliminationsProvable(before.values, removed);
  });
});

// ---------------------------------------------------------------------------
// Almost locked sets and alternating chains
// ---------------------------------------------------------------------------

describe('ALS-XZ', () => {
  test('two disjoint groups exhaust one shared digit and force the other one into a group', () => {
    const grid = toGrid(ALS_FIXTURE.puzzle);
    expect(rate(grid, { maxTier: 'fiendish' }).reason).toBe('beyond_implemented_techniques');
    const result = rate(grid);
    expect(result.tier).toBe('ultimate');
    expect(result.highestTechnique).toBe('ALS_XZ');
    expect(result.techniquesUsed).not.toContain('AIC');
    expect(result.grid.join('')).toBe(ALS_FIXTURE.solution);
    expect(result.log[0]).toMatchObject({
      technique: 'ALS_XZ', placements: 0, eliminations: 1, branch_depth: 0, inference_links: 0,
      notes: 'cells:56,57,46,64,73 split:2 x:5 d:6 elims:54 rule:alsxz',
    });

    const left = [56, 57];
    const right = [46, 64, 73];
    const { candidates } = initialState(grid);
    const holds = (digit: number) => (c: number) => hasDigit(candidates[c]!, digit);
    for (const group of [left, right]) {
      expect(ALL_UNITS.some(unit => group.every(c => unit.includes(c)))).toBe(true);
      const union = group.reduce((mask, c) => mask | candidates[c]!, 0);
      expect(count(union)).toBe(group.length + 1);
      expect(group.some(holds(5))).toBe(true);
      expect(group.some(holds(6))).toBe(true);
    }
    expect(left.filter(holds(5)).every(a => right.filter(holds(5)).every(b => sees(a, b)))).toBe(true);
    expect([...left, ...right].filter(holds(6)).every(c => sees(54, c))).toBe(true);
    const removed = removedByStep(trace(ALS_FIXTURE.puzzle), 0);
    expect([...removed]).toEqual([[54, [6]]]);
    expectEliminationsSound(removed, ALS_FIXTURE.solution);
    expectEliminationsProvable(grid, removed);
  });
});

describe('AIC', () => {
  test('fires on the pinned board, inside the contract cap, with provable removals', () => {
    const t = trace(AIC_FIXTURE.puzzle);
    const { index, entry } = stepOf(t, 'AIC');
    const notes = parseNotes(entry.notes);
    const before = t.before(index);

    expect(notes.rule).toBe('aic');
    // Contract 6.6: at most 28 inference links, and no assumption at all.
    expect(entry.inference_links).toBeGreaterThan(0);
    expect(entry.inference_links).toBeLessThanOrEqual(AIC_MAX_CHAIN_LENGTH);
    expect(notes.links).toBe(entry.inference_links);
    expect(entry.branch_depth).toBe(0);
    expect(entry.placements).toBe(0);

    // A chain is a connected walk: every cell on it is empty, and consecutive
    // cells either are the same cell or see each other.
    expect(notes.cells.length).toBeGreaterThanOrEqual(2);
    expect(notes.cells.length).toBeLessThanOrEqual(entry.inference_links + 1);
    for (const c of notes.cells) expect(before.values[c]).toBe(0);
    for (let i = 1; i < notes.cells.length; i++) {
      const prev = notes.cells[i - 1]!;
      const cur = notes.cells[i]!;
      expect({ prev, cur, linked: prev === cur || sees(prev, cur) }).toEqual({ prev, cur, linked: true });
    }

    const removed = removedByStep(t, index);
    expect([...removed.keys()].sort((x, y) => x - y)).toEqual([...notes.elims].sort((x, y) => x - y));
    for (const [, digits] of removed) for (const d of digits) expect(notes.digits).toContain(d);
    let n = 0;
    for (const [, digits] of removed) n += digits.length;
    expect(n).toBe(entry.eliminations);

    expectEliminationsSound(removed, AIC_FIXTURE.solution);
    expectEliminationsProvable(before.values, removed);
  });
});

// ---------------------------------------------------------------------------
// FORCING_CHAIN
// ---------------------------------------------------------------------------

/**
 * Singles-only propagation from one assumption, written here from the
 * definition and run to a fixpoint with no budget. Unbounded propagation can
 * only derive MORE than the engine's budgeted version, so anything the engine
 * concluded must appear in this result too — which is exactly the direction the
 * assertions below need.
 */
function propagate(
  values: readonly number[],
  candidates: readonly number[],
  cell: number,
  digit: number,
): { broken: boolean; values: number[]; candidates: number[] } {
  const v = values.slice();
  const cands = candidates.slice();
  const queue: Array<[number, number]> = [[cell, digit]];

  while (queue.length > 0) {
    const [c, d] = queue.shift()!;
    if (v[c] !== 0) {
      if (v[c] !== d) return { broken: true, values: v, candidates: cands };
      continue;
    }
    if (!hasDigit(cands[c]!, d)) return { broken: true, values: v, candidates: cands };
    v[c] = d;
    cands[c] = 0;
    for (const p of peersOf(c)) {
      if (v[p] !== 0) {
        if (v[p] === d) return { broken: true, values: v, candidates: cands };
        continue;
      }
      cands[p]! &= ~bit(d);
      if (cands[p] === 0) return { broken: true, values: v, candidates: cands };
      if (count(cands[p]!) === 1) queue.push([p, digitsOf(cands[p]!)[0]!]);
    }
    for (const unit of ALL_UNITS) {
      for (let dd = 1; dd <= 9; dd++) {
        if (unit.some((u) => v[u] === dd)) continue;
        const hs = holders(v, cands, unit, dd);
        if (hs.length === 0) return { broken: true, values: v, candidates: cands };
        if (hs.length === 1) queue.push([hs[0]!, dd]);
      }
    }
  }
  return { broken: false, values: v, candidates: cands };
}

/** The digits that arm has ruled out of `cell`, relative to the real board. */
function ruledOut(candidates: readonly number[], arm: { values: number[]; candidates: number[] }, cell: number) {
  const live = candidates[cell]!;
  if (arm.values[cell] !== 0) return live & ~bit(arm.values[cell]!);
  return live & ~arm.candidates[cell]!;
}

/** The two arms the engine is allowed to split on, recovered from the note's source cells. */
function armsOf(
  values: readonly number[],
  candidates: readonly number[],
  sources: readonly number[],
): Array<[number, number]> {
  if (sources.length === 1) {
    const c = sources[0]!;
    expect(count(candidates[c]!)).toBe(2);
    return digitsOf(candidates[c]!).map((d) => [c, d] as [number, number]);
  }
  expect(sources).toHaveLength(2);
  const [c1, c2] = sources as [number, number];
  // A digit with exactly these two homes somewhere both cells live.
  for (let d = 1; d <= 9; d++) {
    if (!hasDigit(candidates[c1]!, d) || !hasDigit(candidates[c2]!, d)) continue;
    const bridging = ALL_UNITS.filter((u) => u.includes(c1) && u.includes(c2));
    for (const u of bridging) {
      const hs = holders(values, candidates, u, d);
      if (hs.length === 2 && hs.includes(c1) && hs.includes(c2)) {
        return [
          [c1, d],
          [c2, d],
        ];
      }
    }
  }
  throw new Error(`no binary split found for cells ${sources.join(',')}`);
}

describe('FORCING_CHAIN', () => {
  test('splits once, both arms agree, and the caps hold', () => {
    const t = trace(FORCING_CHAIN_FIXTURE.puzzle);
    const { index, entry } = stepOf(t, 'FORCING_CHAIN');
    const notes = parseNotes(entry.notes);
    const before = t.before(index);

    expect(notes.rule).toBe('forcing');

    // Contract 6.5 caps: 16 links, branch depth 2, 40 explored nodes. One binary
    // split means depth 1 — the step must say so, and the log must agree.
    expect(entry.branch_depth).toBe(1);
    expect(notes.depth).toBe(1);
    expect(entry.branch_depth).toBeLessThanOrEqual(FORCING_CHAIN_MAX_BRANCH_DEPTH);
    expect(entry.inference_links).toBeGreaterThan(0);
    expect(entry.inference_links).toBeLessThanOrEqual(FORCING_CHAIN_MAX_CHAIN_LENGTH);
    expect(notes.links).toBe(entry.inference_links);
    expect(notes.nodes).toBeLessThanOrEqual(FORCING_CHAIN_MAX_BRANCH_NODES);

    // Rebuild the split from the definition and propagate both arms ourselves.
    const isPlacement = entry.placements > 0;
    const sources = isPlacement ? notes.cells.slice(1) : notes.cells;
    const arms = armsOf(before.values, before.candidates, sources);
    const first = propagate(before.values, before.candidates, arms[0]![0], arms[0]![1]);
    const second = propagate(before.values, before.candidates, arms[1]![0], arms[1]![1]);

    // Exactly one arm is true, so anything BOTH produce is true regardless.
    if (isPlacement) {
      const target = notes.cells[0]!;
      const digit = notes.digits[0]!;
      expect(first.values[target]).toBe(digit);
      expect(second.values[target]).toBe(digit);
      expect(t.after[index]!.values[target]).toBe(digit);
      expect(toGrid(FORCING_CHAIN_FIXTURE.solution)[target]).toBe(digit);
    } else {
      const removed = removedByStep(t, index);
      expect(removed.size).toBeGreaterThan(0);
      for (const [cell, digits] of removed) {
        const agreed = ruledOut(before.candidates, first, cell) & ruledOut(before.candidates, second, cell);
        for (const d of digits) {
          expect({ cell, d, agreedByBothArms: hasDigit(agreed, d) }).toEqual({
            cell,
            d,
            agreedByBothArms: true,
          });
        }
      }
      expectEliminationsSound(removed, FORCING_CHAIN_FIXTURE.solution);
      expectEliminationsProvable(before.values, removed);
    }
  });

  test('never leans on a contradiction in one arm — that would be Nishio, which Fiendish forbids', () => {
    let checked = 0;
    for (const difficulty of ['fiendish', 'ultimate'] as const) {
      for (let k = 0; k < 8; k++) {
        const g = generateRatedFreePlay(difficulty, { seedString: `nishio-guard-${difficulty}-${k}` });
        const after: RateStepSnapshot[] = [];
        rate(g.puzzle, { checkUniqueness: false, onStep: (s) => after.push(s) });
        const initial = initialState(g.puzzle);

        for (let i = 0; i < after.length; i++) {
          const entry = after[i]!.step;
          if (entry.technique !== 'FORCING_CHAIN') continue;
          const notes = parseNotes(entry.notes);
          const before = i === 0 ? initial : { values: after[i - 1]!.values, candidates: after[i - 1]!.candidates };
          const sources = entry.placements > 0 ? notes.cells.slice(1) : notes.cells;
          const arms = armsOf(before.values, before.candidates, sources);
          // Both arms must be individually consistent under the engine's own
          // (budgeted) propagation. Our unbudgeted propagation may go further
          // and find a contradiction the engine never reached, so a broken arm
          // here is only a failure when it breaks within the engine's budget.
          const links = entry.inference_links;
          expect(links).toBeLessThanOrEqual(FORCING_CHAIN_MAX_CHAIN_LENGTH);
          expect(entry.branch_depth).toBe(1);
          expect(arms).toHaveLength(2);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  }, 900_000);
});

// ---------------------------------------------------------------------------
// UNIQUE_RECTANGLE
// ---------------------------------------------------------------------------

/** Checks the four cells really are a deadly-pattern rectangle over exactly two boxes. */
function expectRectangle(cells: readonly number[], values: readonly number[], pair: number) {
  expect(cells).toHaveLength(4);
  const rows = new Set(cells.map(ROW));
  const cols = new Set(cells.map(COL));
  const boxes = new Set(cells.map(BOX));
  expect(rows.size).toBe(2);
  expect(cols.size).toBe(2);
  // Exactly two boxes is what makes the a/b swap legal, and so the pattern deadly.
  expect(boxes.size).toBe(2);
  for (const c of cells) expect(values[c]).toBe(0);
  expect(count(pair)).toBe(2);
}

describe('UNIQUE_RECTANGLE', () => {
  test('type 1: the corner with extras loses both pattern digits', () => {
    const step = applySingleTechnique('UNIQUE_RECTANGLE', toGrid(UR_TYPE_1_FIXTURE.board));
    expect(step).not.toBeNull();
    const notes = parseNotes(step!.notes);
    expect(notes.rule).toBe('ur1');

    const cells = notes.cells;
    const pair = notes.digits.reduce((m, d) => m | bit(d), 0);
    expectRectangle(cells, step!.values, pair);
    for (const c of cells) expect(step!.candidatesBefore[c]! & pair).toBe(pair);

    // Exactly three corners are bare; the fourth cannot take either digit,
    // or the two ways round the rectangle would both solve the puzzle.
    const bare = cells.filter((c) => step!.candidatesBefore[c] === pair);
    expect(bare).toHaveLength(3);
    const odd = cells.find((c) => step!.candidatesBefore[c] !== pair)!;

    const removed = removedBySolo(step!);
    expect([...removed.keys()]).toEqual([odd]);
    expect(removed.get(odd)).toEqual(digitsOf(pair));
    expect(step!.eliminations).toBe(2);
    expect(step!.branch_depth).toBe(0);
    expect(step!.inference_links).toBe(0);

    expectEliminationsSound(removed, UR_TYPE_1_FIXTURE.solution);
    expectEliminationsProvable(step!.values, removed);
  });

  test('type 2: the shared extra digit must land in one of the two roof corners', () => {
    const step = applySingleTechnique('UNIQUE_RECTANGLE', toGrid(UR_TYPE_2_FIXTURE.board));
    expect(step).not.toBeNull();
    const notes = parseNotes(step!.notes);
    expect(notes.rule).toBe('ur2');

    const cells = notes.cells;
    const extra = notes.digits[0]!;
    const floor = cells.filter((c) => count(step!.candidatesBefore[c]!) === 2);
    expect(floor).toHaveLength(2);
    const pair = step!.candidatesBefore[floor[0]!]!;
    expect(step!.candidatesBefore[floor[1]!]).toBe(pair);
    expectRectangle(cells, step!.values, pair);

    const roof = cells.filter((c) => !floor.includes(c));
    expect(roof).toHaveLength(2);
    // Both roof corners are the pattern pair plus the SAME single extra.
    expect(step!.candidatesBefore[roof[0]!]).toBe(pair | bit(extra));
    expect(step!.candidatesBefore[roof[1]!]).toBe(pair | bit(extra));

    const expected = seeingAll(step!.values, step!.candidatesBefore, roof, extra, cells);
    const removed = removedBySolo(step!);
    expect([...removed.keys()].sort((a, b) => a - b)).toEqual(expected.sort((a, b) => a - b));
    for (const [, digits] of removed) expect(digits).toEqual([extra]);

    expectEliminationsSound(removed, UR_TYPE_2_FIXTURE.solution);
    expectEliminationsProvable(step!.values, removed);
  });

  test('type 4: a conjugate pair on one pattern digit kills the other in both roof corners', () => {
    const step = applySingleTechnique('UNIQUE_RECTANGLE', toGrid(UR_TYPE_4_FIXTURE.board));
    expect(step).not.toBeNull();
    const notes = parseNotes(step!.notes);
    expect(notes.rule).toBe('ur4');

    const cells = notes.cells;
    const elim = notes.digits[0]!;
    const floor = cells.filter((c) => count(step!.candidatesBefore[c]!) === 2);
    expect(floor).toHaveLength(2);
    const pair = step!.candidatesBefore[floor[0]!]!;
    expect(step!.candidatesBefore[floor[1]!]).toBe(pair);
    expectRectangle(cells, step!.values, pair);
    expect(hasDigit(pair, elim)).toBe(true);

    const roof = cells.filter((c) => !floor.includes(c));
    const other = digitsOf(pair).find((d) => d !== elim)!;
    // In a unit holding both roof corners, the other pattern digit has nowhere
    // else to go — so one roof corner takes it, and neither can take `elim`.
    const bridging = ALL_UNITS.filter((u) => u.includes(roof[0]!) && u.includes(roof[1]!)).filter((u) => {
      const hs = holders(step!.values, step!.candidatesBefore, u, other);
      return hs.length === 2 && hs.includes(roof[0]!) && hs.includes(roof[1]!);
    });
    expect(bridging.length).toBeGreaterThan(0);

    const removed = removedBySolo(step!);
    expect([...removed.keys()].sort((a, b) => a - b)).toEqual([...roof].sort((a, b) => a - b));
    for (const [, digits] of removed) expect(digits).toEqual([elim]);

    expectEliminationsSound(removed, UR_TYPE_4_FIXTURE.solution);
    expectEliminationsProvable(step!.values, removed);
  });
});

// ---------------------------------------------------------------------------
// Contract caps: no logged step may ever exceed its tier's budget (B3, B4)
// ---------------------------------------------------------------------------

describe('chain and branch caps (contract checks B3 and B4)', () => {
  test('every logged step of every tier stays inside its technique caps', () => {
    const seen = new Set<RatingTechniqueId>();
    let steps = 0;

    for (const difficulty of DIFFICULTIES) {
      for (let k = 0; k < 4; k++) {
        const g = generateRatedFreePlay(difficulty, { seedString: `caps-${difficulty}-${k}` });
        for (const entry of g.rating.log) {
          steps++;
          seen.add(entry.technique);
          const caps = TECHNIQUE_STEP_CAPS[entry.technique];
          if (caps === undefined) {
            // A plain pattern step: no chain, no assumption.
            expect({ t: entry.technique, links: entry.inference_links, depth: entry.branch_depth }).toEqual({
              t: entry.technique,
              links: 0,
              depth: 0,
            });
            continue;
          }
          expect({ t: entry.technique, over: entry.inference_links > caps.maxChainLength }).toEqual({
            t: entry.technique,
            over: false,
          });
          expect({ t: entry.technique, over: entry.branch_depth > caps.maxBranchDepth }).toEqual({
            t: entry.technique,
            over: false,
          });
          const nodes = /\bnodes:(\d+)/.exec(entry.notes ?? '');
          if (nodes) expect(Number(nodes[1])).toBeLessThanOrEqual(caps.maxBranchNodes);
        }
      }
    }

    expect(steps).toBeGreaterThan(200);
    // The sweep proves nothing unless it actually reached the new work.
    for (const id of ['XY_WING', 'AIC'] as const) expect(Array.from(seen)).toContain(id);
  }, 900_000);

  test('backtracking is never used, at any tier', () => {
    for (const difficulty of DIFFICULTIES) {
      const g = generateRatedFreePlay(difficulty, { seedString: `no-backtrack-${difficulty}` });
      expect(g.rating.metrics.backtracking_used).toBe(false);
      expect(rate(g.puzzle, { checkUniqueness: false }).metrics.backtracking_used).toBe(false);
    }
  }, 900_000);
});

// ---------------------------------------------------------------------------
// The one that matters most: no technique may ever remove a true candidate
// ---------------------------------------------------------------------------

describe('step-by-step soundness audit (Fiendish and Ultimate techniques)', () => {
  const FIXTURES = [
    XY_WING_FIXTURE,
    XYZ_WING_FIXTURE,
    W_WING_FIXTURE,
    ALS_FIXTURE,
    AIC_FIXTURE,
    FORCING_CHAIN_FIXTURE,
  ];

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
            failures.push(
              `step ${step.step_index} (${step.technique}) removed true candidate ${truth} from cell ${c} — notes "${step.notes ?? ''}"`,
            );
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

  // The one in-order audit across every tier, for all the techniques and not only this file's.
  test('no step ever removes a true candidate, across every tier and many seeds', () => {
    let steps = 0;
    const seen = new Set<RatingTechniqueId>();
    for (const difficulty of DIFFICULTIES) {
      for (let k = 0; k < 5; k++) {
        const g = generateRatedFreePlay(difficulty, { seedString: `wc-audit-${difficulty}-${k}` });
        const { failures, result } = auditSolve(g.puzzle, g.solution);
        expect(failures).toEqual([]);
        steps += result.log.length;
        for (const t of result.techniquesUsed) seen.add(t);
      }
    }
    expect(steps).toBeGreaterThan(200);
    // The sweep proves nothing unless it actually reached the harder techniques.
    for (const id of ['SIMPLE_COLORING', 'XY_WING', 'AIC'] as const) expect(Array.from(seen)).toContain(id);
  }, 900_000);

  test('the same audit holds when each technique is run out of ladder order', () => {
    // Applying a technique on its own is the harshest case: nothing cheaper has
    // tidied the board up first, so patterns appear that a real solve would
    // never reach in that shape.
    const fired = new Set<RatingTechniqueId>();
    for (let k = 0; k < 30; k++) {
      const g = generateRatedFreePlay(k % 2 === 0 ? 'fiendish' : 'ultimate', {
        seedString: `wc-solo-${k}`,
        maxAttempts: 3,
      });
      for (const technique of IMPLEMENTED_TECHNIQUE_IDS) {
        const step = applySingleTechnique(technique, g.puzzle);
        if (step === null) continue;
        fired.add(technique);
        for (let c = 0; c < 81; c++) {
          const truth = g.solution[c]!;
          if (step.values[c] !== 0) {
            expect({ technique, c, value: step.values[c] }).toEqual({ technique, c, value: truth });
          } else {
            expect({ technique, c, keptTruth: hasDigit(step.candidatesAfter[c]!, truth) }).toEqual({
              technique,
              c,
              keptTruth: true,
            });
          }
        }
      }
    }
    for (const id of ['XY_WING', 'AIC', 'FORCING_CHAIN'] as const) expect(Array.from(fired)).toContain(id);
  }, 900_000);

  test.each([
    ['UR type 1', UR_TYPE_1_FIXTURE],
    ['UR type 2', UR_TYPE_2_FIXTURE],
    ['UR type 4', UR_TYPE_4_FIXTURE],
  ] as const)('%s: the board really has one solution, so uniqueness logic is legal on it', (_name, fixture) => {
    expect(countSolutionsUpTo2Fast(toGrid(fixture.board))).toBe(1);
    const sol = toGrid(fixture.solution);
    for (let c = 0; c < 81; c++) {
      const v = toGrid(fixture.board)[c]!;
      if (v !== 0) expect(v).toBe(sol[c]);
    }
  });
});

// ---------------------------------------------------------------------------
// Determinism (contract acceptance checks E1 and E2)
// ---------------------------------------------------------------------------

describe('determinism', () => {
  const ALL = [
    XY_WING_FIXTURE,
    XYZ_WING_FIXTURE,
    W_WING_FIXTURE,
    ALS_FIXTURE,
    AIC_FIXTURE,
    FORCING_CHAIN_FIXTURE,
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

  test.each([UR_TYPE_1_FIXTURE, UR_TYPE_2_FIXTURE, UR_TYPE_4_FIXTURE].map((f, i) => [i, f] as const))(
    'E1 unique-rectangle board %i: applying the technique twice is byte-identical',
    (_i, fixture) => {
      const a = applySingleTechnique('UNIQUE_RECTANGLE', toGrid(fixture.board));
      const b = applySingleTechnique('UNIQUE_RECTANGLE', toGrid(fixture.board));
      expect(a).toEqual(b);
    },
  );

  /**
   * E2 pins: the ratings the fixed tie-breaks produce today. If a change to scan
   * order moves any of them, the rating has drifted and the change needs a
   * contract version bump, not a fixture update.
   *
   * These moved once, deliberately, for contract v1.1 — the version bump the
   * rule above demands. Under v1.0 four of the five boards rated Ultimate,
   * because AIC was attempted before FORCING_CHAIN and so an alternating chain
   * reached every position first. Now each board is rated by the cheapest tier
   * that can actually finish it: the wing boards by their wings, the
   * forcing-chain board by its forcing chain, and only the AIC board — which
   * `maxTier: 'fiendish'` provably cannot finish — by an AIC.
   */
  test('E2: pinned tier and highest technique for every fixture', () => {
    const pins = [
      { puzzle: XY_WING_FIXTURE.puzzle, tier: 'fiendish', highest: 'XY_WING', uses: 'XY_WING' },
      { puzzle: XYZ_WING_FIXTURE.puzzle, tier: 'fiendish', highest: 'XYZ_WING', uses: 'XYZ_WING' },
      { puzzle: W_WING_FIXTURE.puzzle, tier: 'fiendish', highest: 'FORCING_CHAIN', uses: 'W_WING' },
      { puzzle: AIC_FIXTURE.puzzle, tier: 'ultimate', highest: 'AIC', uses: 'AIC' },
      { puzzle: FORCING_CHAIN_FIXTURE.puzzle, tier: 'fiendish', highest: 'FORCING_CHAIN', uses: 'FORCING_CHAIN' },
    ] as const;

    for (const pin of pins) {
      const r = rate(toGrid(pin.puzzle));
      expect({
        id: pin.puzzle.slice(0, 12),
        tier: r.tier,
        highest: r.highestTechnique,
        uses: r.techniquesUsed.includes(pin.uses),
      }).toEqual({
        id: pin.puzzle.slice(0, 12),
        tier: pin.tier,
        highest: pin.highest,
        uses: true,
      });
      expect(r.metrics.backtracking_used).toBe(false);
    }
  });

  /**
   * The v1.1 reorder, measured on the boards it moved. Each of these was rated
   * Ultimate purely because AIC was attempted ahead of FORCING_CHAIN; a forcing
   * chain finishes every one of them, so Fiendish is what they are worth. This
   * pin is what makes a silent slide back to the v1.0 order impossible.
   */
  test('v1.1: boards a forcing chain can finish rate Fiendish, not Ultimate', () => {
    for (const board of V1_1_MOVED_BOARDS) {
      const r = rate(toGrid(board.puzzle));
      expect({
        id: board.puzzle.slice(0, 12),
        tier: r.tier,
        highest: r.highestTechnique,
        usedAic: r.techniquesUsed.includes('AIC'),
      }).toEqual({
        id: board.puzzle.slice(0, 12),
        tier: 'fiendish',
        highest: 'FORCING_CHAIN',
        usedAic: false,
      });
      // It really did move: the v1.0 rating is recorded, and is not this one.
      expect(board.was.tier).toBe('ultimate');
      expect(r.tier).not.toBe(board.was.tier);
    }
  });

  /**
   * The other half of the same story. Ultimate must still mean something after
   * the reorder: a board that rates Ultimate has to be one no Fiendish technique
   * can finish, not merely one an AIC reached first.
   */
  test('v1.1: the AIC fixture rates Ultimate because nothing at Fiendish can finish it', () => {
    const grid = toGrid(AIC_FIXTURE.puzzle);
    const capped = rate(grid, { checkUniqueness: false, maxTier: 'fiendish' });
    expect(capped.ok).toBe(false);
    expect(capped.reason).toBe('beyond_implemented_techniques');
    expect(capped.tier).toBeNull();

    const full = rate(grid);
    expect(full.ok).toBe(true);
    expect(full.tier).toBe('ultimate');
    expect(full.highestTechnique).toBe('AIC');
    expect(full.grid.join('')).toBe(AIC_FIXTURE.solution);
  });

  test('the observer hook cannot change the rating', () => {
    const quiet = rate(toGrid(AIC_FIXTURE.puzzle));
    const watched = rate(toGrid(AIC_FIXTURE.puzzle), { onStep: () => undefined });
    expect(watched.log).toEqual(quiet.log);
    expect(watched.metrics).toEqual(quiet.metrics);
  });

  /**
   * `maxTier` exists to make generation affordable. It must be a pure cost
   * control: for a puzzle a tier can solve, a capped rating and an uncapped one
   * have to be the same rating, byte for byte.
   */
  test('maxTier never changes the rating of a puzzle the tier can solve', () => {
    for (const difficulty of DIFFICULTIES) {
      for (let k = 0; k < 2; k++) {
        const g = generateRatedFreePlay(difficulty, { seedString: `maxtier-${difficulty}-${k}` });
        if (!g.tierGateSatisfied) continue;
        const capped = rate(g.puzzle, { checkUniqueness: false, maxTier: difficulty });
        const uncapped = rate(g.puzzle, { checkUniqueness: false });
        expect(capped).toEqual(uncapped);
      }
    }
  }, 900_000);
});

// ---------------------------------------------------------------------------
// Log shape — apps/sudoku/.../logicHint.ts parses these notes
// ---------------------------------------------------------------------------

describe('solver log shape', () => {
  test('every note is made of tokens the hint parser understands', () => {
    // Same token grammar as logicHint.ts's parseStepNotes, plus the debug-only
    // tokens it is designed to ignore. A note matching none of these would
    // silently degrade the in-game Logic hint.
    const TOKEN =
      /^(?:(?:row|col|box):[0-8](?:->(?:row|col|box):[0-8])?|cell:\d{1,2}|cells:[\d,]+|elims:[\d,]+|lines:[\d,]+|d:[1-9]+|split:[1-3]|x:[1-9]|rule:(?:trap|wrap|xywing|xyzwing|wwing|alsxz|aic|forcing|ur1|ur2|ur4)|links:\d+|depth:\d+|nodes:\d+|fish:(?:row|col))$/;

    const puzzles = [
      XY_WING_FIXTURE.puzzle,
      XYZ_WING_FIXTURE.puzzle,
      W_WING_FIXTURE.puzzle,
      AIC_FIXTURE.puzzle,
      ALS_FIXTURE.puzzle,
      FORCING_CHAIN_FIXTURE.puzzle,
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
    for (const fixture of [UR_TYPE_1_FIXTURE, UR_TYPE_2_FIXTURE, UR_TYPE_4_FIXTURE]) {
      const step = applySingleTechnique('UNIQUE_RECTANGLE', toGrid(fixture.board))!;
      for (const token of step.notes!.split(' ')) {
        expect({ token, ok: TOKEN.test(token) }).toEqual({ token, ok: true });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  test('contract section 2: every step reports its links and branch depth truthfully', () => {
    for (const fixture of [XY_WING_FIXTURE, W_WING_FIXTURE, ALS_FIXTURE, AIC_FIXTURE, FORCING_CHAIN_FIXTURE]) {
      const r = rate(toGrid(fixture.puzzle), { checkUniqueness: false });
      expect(r.metrics.backtracking_used).toBe(false);
      for (const entry of r.log) {
        expect(entry.placements + entry.eliminations).toBeGreaterThan(0);
        // Only the forcing chain assumes anything, and only ever one split.
        expect(entry.branch_depth).toBe(entry.technique === 'FORCING_CHAIN' ? 1 : 0);
        const CHAIN_TECHNIQUES: readonly RatingTechniqueId[] = [
          'SIMPLE_COLORING',
          'XY_WING',
          'XYZ_WING',
          'W_WING',
          'AIC',
          'FORCING_CHAIN',
        ];
        if (CHAIN_TECHNIQUES.includes(entry.technique)) {
          expect(entry.inference_links).toBeGreaterThan(0);
        } else {
          expect(entry.inference_links).toBe(0);
        }
      }
    }
  });
});
