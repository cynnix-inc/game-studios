import { assertGrid, type CellValue, type Grid } from '../grid';
import {
  ALL_DIGITS_MASK,
  BOX_CELLS,
  BOX_OF,
  COL_CELLS,
  COL_OF,
  PEERS,
  ROW_CELLS,
  ROW_OF,
  UNITS,
  digitsOfMask,
  popcount,
} from '../bitboard';
import { countSolutionsUpTo2Fast } from '../fastSolve';
import type { Difficulty } from '../difficulty';
import {
  RATING_TECHNIQUE_IDS,
  SIMPLE_COLORING_MAX_CHAIN_LENGTH,
  STALL_TIER_FLOOR,
  TIER_OF_TECHNIQUE,
  type RatingTechniqueId,
  techniqueRank,
} from './contract';

/**
 * Technique-based rating solver (contract sections 7 and 8).
 *
 * Implemented techniques, in the contract's fixed priority order (section 7):
 *   1) singles        — FULL_HOUSE, NAKED_SINGLE, HIDDEN_SINGLE
 *   2) pairs / line   — NAKED_PAIR, HIDDEN_PAIR, POINTING_PAIR_TRIPLE, CLAIMING_BOX_LINE
 *   3) triples        — NAKED_TRIPLE, HIDDEN_TRIPLE
 *   4) quads          — NAKED_QUAD, HIDDEN_QUAD
 *   5) simple colour  — SIMPLE_COLORING
 *   6) fish           — X_WING, SWORDFISH
 *
 * Note the order really is quads-before-colouring: contract section 7 says so,
 * even though section 6 places colouring in Advanced and quads in Expert. The
 * spec is followed literally, because the whole point of a fixed priority order
 * is that ratings never drift. The consequence, stated plainly: a position where
 * both a quad and a colour chain are available is rated by the quad, so it lands
 * in Expert rather than Advanced.
 *
 * Nothing above fish is implemented — no multi-colouring, wings, chains, AIC,
 * uniqueness or Nishio. When the solver runs out of moves the result says so
 * explicitly (`reason: 'beyond_implemented_techniques'`) rather than guessing a
 * tier: such a puzzle is provably harder than Expert, but this engine cannot
 * tell Fiendish from Ultimate.
 *
 * There is no backtracking anywhere in this file: `backtracking_used` is
 * structurally false (contract check B5).
 *
 * Every technique below scans in a fixed, documented order, so rating the same
 * puzzle twice always produces the identical log (contract checks E1 and E2).
 */

export type RatedSolverLogEntry = {
  step_index: number;
  technique: RatingTechniqueId;
  placements: number;
  eliminations: number;
  inference_links: number;
  branch_depth: number;
  notes?: string;
};

export type RatingMetrics = {
  steps: number;
  placements: number;
  eliminations: number;
  /** Mean over solve steps of (candidates across empty cells / empty cells). */
  avg_candidates_per_empty_cell: number;
  /** Steps that required a technique above singles (contract section 5). */
  stall_runs: number;
  /** Structurally false — this solver never searches. */
  backtracking_used: false;
};

export type RateFailureReason =
  | 'invalid_givens'
  | 'not_unique'
  | 'contradiction'
  | 'beyond_implemented_techniques';

export type RateResult = {
  /** True only when the puzzle was solved end-to-end by implemented techniques. */
  ok: boolean;
  reason: RateFailureReason | null;
  /** Exact tier from the highest technique required. Null when `ok` is false. */
  tier: Difficulty | null;
  /**
   * Lowest tier the puzzle can possibly belong to. Equals `tier` when `ok`.
   * When the solver stalls it is one tier above the hardest implemented
   * technique bucket, i.e. 'expert' — an honest floor, not an exact rating.
   */
  tierFloor: Difficulty;
  highestTechnique: RatingTechniqueId | null;
  techniquesUsed: RatingTechniqueId[];
  log: RatedSolverLogEntry[];
  metrics: RatingMetrics;
  /** Filled grid when solved, otherwise the partially solved grid. */
  grid: Grid;
  clueCount: number;
};

type State = {
  values: Int32Array;
  cands: Int32Array;
};

type StepOutcome = {
  technique: RatingTechniqueId;
  placements: number;
  eliminations: number;
  /** Chain links used by this step; 0 for every non-chain technique. */
  inferenceLinks?: number;
  notes?: string;
};

const MAX_STEPS = 2_000;

function place(state: State, cell: number, digit: number): void {
  const bit = 1 << (digit - 1);
  state.values[cell] = digit;
  state.cands[cell] = 0;
  for (const p of PEERS[cell]!) {
    state.cands[p]! &= ~bit;
  }
}

function initState(gridIn: ReadonlyArray<number>): State | null {
  const values = Int32Array.from(gridIn);
  const cands = new Int32Array(81);

  for (let i = 0; i < 81; i++) {
    const v = values[i]!;
    if (v === 0) continue;
    for (const p of PEERS[i]!) {
      if (values[p]! === v) return null; // duplicate in a unit
    }
  }

  for (let i = 0; i < 81; i++) {
    if (values[i]! !== 0) continue;
    let mask = ALL_DIGITS_MASK;
    for (const p of PEERS[i]!) {
      const v = values[p]!;
      if (v !== 0) mask &= ~(1 << (v - 1));
    }
    cands[i] = mask;
  }

  return { values, cands };
}

function isSolved(state: State): boolean {
  for (let i = 0; i < 81; i++) if (state.values[i]! === 0) return false;
  return true;
}

function hasContradiction(state: State): boolean {
  for (let i = 0; i < 81; i++) {
    if (state.values[i]! === 0 && state.cands[i]! === 0) return true;
  }
  return false;
}

/** Removes `mask` bits from `cell`; returns how many candidates were removed. */
function eliminate(state: State, cell: number, mask: number): number {
  const before = state.cands[cell]!;
  const after = before & ~mask;
  if (after === before) return 0;
  state.cands[cell] = after;
  return popcount(before) - popcount(after);
}

// ---------------------------------------------------------------------------
// 1) Singles
// ---------------------------------------------------------------------------

function tryFullHouse(state: State): StepOutcome | null {
  for (const unit of UNITS) {
    let empty = -1;
    let emptyCount = 0;
    for (const c of unit.cells) {
      if (state.values[c]! === 0) {
        empty = c;
        emptyCount++;
        if (emptyCount > 1) break;
      }
    }
    if (emptyCount !== 1) continue;
    const mask = state.cands[empty]!;
    if (popcount(mask) !== 1) continue;
    place(state, empty, digitsOfMask(mask)[0]!);
    return { technique: 'FULL_HOUSE', placements: 1, eliminations: 0, notes: `${unit.kind}:${unit.index}` };
  }
  return null;
}

function tryNakedSingle(state: State): StepOutcome | null {
  for (let i = 0; i < 81; i++) {
    if (state.values[i]! !== 0) continue;
    const mask = state.cands[i]!;
    if (popcount(mask) !== 1) continue;
    place(state, i, digitsOfMask(mask)[0]!);
    return { technique: 'NAKED_SINGLE', placements: 1, eliminations: 0, notes: `cell:${i}` };
  }
  return null;
}

function tryHiddenSingle(state: State): StepOutcome | null {
  for (const unit of UNITS) {
    for (let d = 1; d <= 9; d++) {
      const bit = 1 << (d - 1);
      let only = -1;
      let count = 0;
      let alreadyPlaced = false;
      for (const c of unit.cells) {
        if (state.values[c]! === d) {
          alreadyPlaced = true;
          break;
        }
        if (state.values[c]! !== 0) continue;
        if ((state.cands[c]! & bit) === 0) continue;
        only = c;
        count++;
        if (count > 1) break;
      }
      if (alreadyPlaced || count !== 1) continue;
      place(state, only, d);
      return {
        technique: 'HIDDEN_SINGLE',
        placements: 1,
        eliminations: 0,
        notes: `${unit.kind}:${unit.index} d:${d}`,
      };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 2) Pairs and box-line
// ---------------------------------------------------------------------------

function tryNakedSubset(
  state: State,
  size: 2 | 3 | 4,
  technique: RatingTechniqueId,
): StepOutcome | null {
  for (const unit of UNITS) {
    const empties = unit.cells.filter((c) => state.values[c]! === 0);
    const candidates = empties.filter((c) => {
      const n = popcount(state.cands[c]!);
      return n >= 2 && n <= size;
    });
    if (candidates.length < size) continue;

    const combo: number[] = [];
    const search = (start: number): StepOutcome | null => {
      if (combo.length === size) {
        let union = 0;
        for (const c of combo) union |= state.cands[c]!;
        if (popcount(union) !== size) return null;

        let eliminations = 0;
        for (const c of empties) {
          if (combo.includes(c)) continue;
          eliminations += eliminate(state, c, union);
        }
        if (eliminations === 0) return null;
        return {
          technique,
          placements: 0,
          eliminations,
          notes: `${unit.kind}:${unit.index} cells:${combo.join(',')} d:${digitsOfMask(union).join('')}`,
        };
      }
      for (let k = start; k < candidates.length; k++) {
        combo.push(candidates[k]!);
        const found = search(k + 1);
        if (found) return found;
        combo.pop();
      }
      return null;
    };

    const found = search(0);
    if (found) return found;
  }
  return null;
}

function tryHiddenSubset(
  state: State,
  size: 2 | 3 | 4,
  technique: RatingTechniqueId,
): StepOutcome | null {
  for (const unit of UNITS) {
    const empties = unit.cells.filter((c) => state.values[c]! === 0);
    if (empties.length <= size) continue;

    // positions[d] = bitmask over `empties` indices where digit d is a candidate
    const positions = new Int32Array(10);
    for (let e = 0; e < empties.length; e++) {
      for (const d of digitsOfMask(state.cands[empties[e]!]!)) positions[d]! |= 1 << e;
    }

    const digits: number[] = [];
    for (let d = 1; d <= 9; d++) if (popcount(positions[d]!) >= 2) digits.push(d);
    if (digits.length < size) continue;

    const combo: number[] = [];
    const search = (start: number): StepOutcome | null => {
      if (combo.length === size) {
        let union = 0;
        for (const d of combo) union |= positions[d]!;
        if (popcount(union) !== size) return null;

        let digitMask = 0;
        for (const d of combo) digitMask |= 1 << (d - 1);

        let eliminations = 0;
        let m = union;
        const cells: number[] = [];
        while (m !== 0) {
          const bit = m & -m;
          m ^= bit;
          const cell = empties[31 - Math.clz32(bit)]!;
          cells.push(cell);
          eliminations += eliminate(state, cell, ALL_DIGITS_MASK & ~digitMask);
        }
        if (eliminations === 0) return null;
        return {
          technique,
          placements: 0,
          eliminations,
          notes: `${unit.kind}:${unit.index} cells:${cells.join(',')} d:${combo.join('')}`,
        };
      }
      for (let k = start; k < digits.length; k++) {
        combo.push(digits[k]!);
        const found = search(k + 1);
        if (found) return found;
        combo.pop();
      }
      return null;
    };

    const found = search(0);
    if (found) return found;
  }
  return null;
}

/** Box -> line: digit confined to one row/column inside a box is removed from the rest of that line. */
function tryPointing(state: State): StepOutcome | null {
  for (let b = 0; b < 9; b++) {
    const cells = BOX_CELLS[b]!;
    for (let d = 1; d <= 9; d++) {
      const bit = 1 << (d - 1);
      const holders = cells.filter((c) => state.values[c]! === 0 && (state.cands[c]! & bit) !== 0);
      if (holders.length < 2 || holders.length > 3) continue;

      const rows = new Set(holders.map((c) => ROW_OF[c]!));
      const cols = new Set(holders.map((c) => COL_OF[c]!));

      if (rows.size === 1) {
        const r = ROW_OF[holders[0]!]!;
        let eliminations = 0;
        for (const c of ROW_CELLS[r]!) {
          if (BOX_OF[c]! === b) continue;
          if (state.values[c]! !== 0) continue;
          eliminations += eliminate(state, c, bit);
        }
        if (eliminations > 0) {
          return {
            technique: 'POINTING_PAIR_TRIPLE',
            placements: 0,
            eliminations,
            notes: `box:${b}->row:${r} d:${d}`,
          };
        }
      }

      if (cols.size === 1) {
        const cc = COL_OF[holders[0]!]!;
        let eliminations = 0;
        for (const c of COL_CELLS[cc]!) {
          if (BOX_OF[c]! === b) continue;
          if (state.values[c]! !== 0) continue;
          eliminations += eliminate(state, c, bit);
        }
        if (eliminations > 0) {
          return {
            technique: 'POINTING_PAIR_TRIPLE',
            placements: 0,
            eliminations,
            notes: `box:${b}->col:${cc} d:${d}`,
          };
        }
      }
    }
  }
  return null;
}

/** Line -> box: digit confined to one box inside a row/column is removed from the rest of that box. */
function tryClaiming(state: State): StepOutcome | null {
  const lines: Array<{ kind: 'row' | 'col'; index: number; cells: readonly number[] }> = [
    ...ROW_CELLS.map((cells, index) => ({ kind: 'row' as const, index, cells })),
    ...COL_CELLS.map((cells, index) => ({ kind: 'col' as const, index, cells })),
  ];

  for (const line of lines) {
    for (let d = 1; d <= 9; d++) {
      const bit = 1 << (d - 1);
      const holders = line.cells.filter((c) => state.values[c]! === 0 && (state.cands[c]! & bit) !== 0);
      if (holders.length < 2 || holders.length > 3) continue;

      const boxes = new Set(holders.map((c) => BOX_OF[c]!));
      if (boxes.size !== 1) continue;
      const b = BOX_OF[holders[0]!]!;

      let eliminations = 0;
      for (const c of BOX_CELLS[b]!) {
        if (line.kind === 'row' ? ROW_OF[c]! === line.index : COL_OF[c]! === line.index) continue;
        if (state.values[c]! !== 0) continue;
        eliminations += eliminate(state, c, bit);
      }
      if (eliminations > 0) {
        return {
          technique: 'CLAIMING_BOX_LINE',
          placements: 0,
          eliminations,
          notes: `${line.kind}:${line.index}->box:${b} d:${d}`,
        };
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 5) Simple colouring (single-digit colouring)
// ---------------------------------------------------------------------------

/** Same row, column or box. */
function sees(a: number, b: number): boolean {
  return a !== b && (ROW_OF[a] === ROW_OF[b] || COL_OF[a] === COL_OF[b] || BOX_OF[a] === BOX_OF[b]);
}

/**
 * SIMPLE_COLORING — single-digit colouring on conjugate pairs.
 *
 * For one digit, a unit where that digit has exactly two candidate cells is a
 * "conjugate pair": exactly one of the two holds the digit. Linking every such
 * pair gives a graph whose connected components are two-colourable, and in each
 * component one colour is entirely true and the other entirely false. Two rules
 * follow, both of which are eliminations that cannot be wrong:
 *
 *   trap — two cells of the SAME colour that see each other cannot both hold the
 *          digit, so that whole colour is false and the digit goes from all of it.
 *   wrap — a cell outside the chain that sees BOTH colours has a peer holding the
 *          digit whichever colour turns out true, so the digit goes from it.
 *
 * `inference_links` is the number of conjugate links in the coloured component,
 * i.e. how many strong links a player has to trace to colour the chain. Contract
 * 6.3 caps a SIMPLE_COLORING step at 8, so longer components are skipped
 * entirely rather than used and then reported as over-budget.
 *
 * Fixed scan order: digit ascending, then components by their lowest cell index,
 * then trap before wrap.
 */
function trySimpleColoring(state: State): StepOutcome | null {
  for (let d = 1; d <= 9; d++) {
    const bit = 1 << (d - 1);

    // Conjugate links, deduplicated (a row pair can also be a box pair).
    const edgeKeys = new Set<number>();
    for (const unit of UNITS) {
      let a = -1;
      let b = -1;
      let n = 0;
      for (const c of unit.cells) {
        if (state.values[c]! !== 0) continue;
        if ((state.cands[c]! & bit) === 0) continue;
        if (n === 0) a = c;
        else if (n === 1) b = c;
        n++;
        if (n > 2) break;
      }
      if (n === 2) edgeKeys.add(Math.min(a, b) * 81 + Math.max(a, b));
    }
    if (edgeKeys.size === 0) continue;

    const edges = Array.from(edgeKeys).sort((x, y) => x - y);
    const adj = new Map<number, number[]>();
    for (const key of edges) {
      const a = Math.floor(key / 81);
      const b = key % 81;
      let la = adj.get(a);
      if (la === undefined) adj.set(a, (la = []));
      la.push(b);
      let lb = adj.get(b);
      if (lb === undefined) adj.set(b, (lb = []));
      lb.push(a);
    }
    for (const list of adj.values()) list.sort((x, y) => x - y);

    // Two-colour every component, breadth-first from its lowest cell index.
    const nodes = Array.from(adj.keys()).sort((x, y) => x - y);
    const colorOf = new Map<number, number>();
    const compOf = new Map<number, number>();
    const components: number[][] = [];
    for (const root of nodes) {
      if (compOf.has(root)) continue;
      const id = components.length;
      const queue = [root];
      compOf.set(root, id);
      colorOf.set(root, 0);
      for (let qi = 0; qi < queue.length; qi++) {
        const cur = queue[qi]!;
        for (const nb of adj.get(cur)!) {
          if (compOf.has(nb)) continue;
          compOf.set(nb, id);
          colorOf.set(nb, colorOf.get(cur)! ^ 1);
          queue.push(nb);
        }
      }
      components.push(queue.sort((x, y) => x - y));
    }

    const linksOf = new Array<number>(components.length).fill(0);
    for (const key of edges) linksOf[compOf.get(Math.floor(key / 81))!]! += 1;

    for (let id = 0; id < components.length; id++) {
      const comp = components[id]!;
      const links = linksOf[id]!;
      if (links > SIMPLE_COLORING_MAX_CHAIN_LENGTH) continue;

      // trap
      for (let i = 0; i < comp.length; i++) {
        for (let j = i + 1; j < comp.length; j++) {
          const a = comp[i]!;
          const b = comp[j]!;
          if (colorOf.get(a)! !== colorOf.get(b)!) continue;
          if (!sees(a, b)) continue;

          const falseColor = colorOf.get(a)!;
          let eliminations = 0;
          const removed: number[] = [];
          for (const c of comp) {
            if (colorOf.get(c)! !== falseColor) continue;
            const n = eliminate(state, c, bit);
            if (n > 0) {
              eliminations += n;
              removed.push(c);
            }
          }
          if (eliminations === 0) continue;
          return {
            technique: 'SIMPLE_COLORING',
            placements: 0,
            eliminations,
            inferenceLinks: links,
            notes: `d:${d} cells:${a},${b} elims:${removed.join(',')} rule:trap links:${links}`,
          };
        }
      }

      // wrap
      const colorA = comp.filter((c) => colorOf.get(c)! === 0);
      const colorB = comp.filter((c) => colorOf.get(c)! === 1);
      if (colorA.length === 0 || colorB.length === 0) continue;

      let eliminations = 0;
      const removed: number[] = [];
      let anchorA = -1;
      let anchorB = -1;
      for (let c = 0; c < 81; c++) {
        if (state.values[c]! !== 0) continue;
        if ((state.cands[c]! & bit) === 0) continue;
        if (compOf.get(c) === id) continue;
        const seenA = colorA.find((x) => sees(x, c));
        if (seenA === undefined) continue;
        const seenB = colorB.find((x) => sees(x, c));
        if (seenB === undefined) continue;
        const n = eliminate(state, c, bit);
        if (n > 0) {
          eliminations += n;
          removed.push(c);
          if (anchorA < 0) {
            anchorA = seenA;
            anchorB = seenB;
          }
        }
      }
      if (eliminations === 0) continue;
      return {
        technique: 'SIMPLE_COLORING',
        placements: 0,
        eliminations,
        inferenceLinks: links,
        notes: `d:${d} cells:${anchorA},${anchorB} elims:${removed.join(',')} rule:wrap links:${links}`,
      };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 6) Fish
// ---------------------------------------------------------------------------

const FISH_ORIENTATIONS = ['row', 'col'] as const;

/**
 * X_WING (size 2) and SWORDFISH (size 3), basic (non-finned) form.
 *
 * Take `size` base lines in which a digit has 2..`size` candidate positions. If
 * their positions together span exactly `size` cross lines, then those `size`
 * cross lines each take the digit inside one of the base lines, so the digit can
 * be removed from the rest of those cross lines.
 *
 * Fixed scan order: row-based before column-based, then base lines in ascending
 * combination order, then digit ascending — which is the contract's "lowest row,
 * then lowest column, then lowest digit" tie-break (section 7).
 */
function tryFish(state: State, size: 2 | 3, technique: RatingTechniqueId): StepOutcome | null {
  for (const orientation of FISH_ORIENTATIONS) {
    const isRowBased = orientation === 'row';
    const baseCells = isRowBased ? ROW_CELLS : COL_CELLS;
    const coverCells = isRowBased ? COL_CELLS : ROW_CELLS;
    const baseOf = isRowBased ? ROW_OF : COL_OF;
    const coverOf = isRowBased ? COL_OF : ROW_OF;

    // positions[d * 9 + line] = bitmask of cross-line indices holding digit d.
    // Walked bit by bit rather than via digitsOfMask: this runs for all 81 cells
    // on every stall, and puzzle generation happens on the player's device.
    const positions = new Int32Array(90);
    for (let line = 0; line < 9; line++) {
      for (const c of baseCells[line]!) {
        if (state.values[c]! !== 0) continue;
        const coverBit = 1 << coverOf[c]!;
        let mask = state.cands[c]!;
        while (mask !== 0) {
          const lowest = mask & -mask;
          mask ^= lowest;
          positions[(32 - Math.clz32(lowest)) * 9 + line]! |= coverBit;
        }
      }
    }

    const combo: number[] = [];
    const search = (start: number): StepOutcome | null => {
      if (combo.length === size) {
        for (let d = 1; d <= 9; d++) {
          let union = 0;
          let usable = true;
          for (const line of combo) {
            const mask = positions[d * 9 + line]!;
            const n = popcount(mask);
            // 0 or 1 position means the digit is placed or a hidden single —
            // both are handled far earlier in the pipeline.
            if (n < 2 || n > size) {
              usable = false;
              break;
            }
            union |= mask;
          }
          if (!usable) continue;
          if (popcount(union) !== size) continue;

          const bit = 1 << (d - 1);
          const corners: number[] = [];
          const removed: number[] = [];
          let eliminations = 0;
          let rest = union;
          while (rest !== 0) {
            const lowest = rest & -rest;
            rest ^= lowest;
            const cover = 31 - Math.clz32(lowest);
            for (const c of coverCells[cover]!) {
              if (state.values[c]! !== 0) continue;
              if ((state.cands[c]! & bit) === 0) continue;
              if (combo.includes(baseOf[c]!)) {
                corners.push(c);
                continue;
              }
              const n = eliminate(state, c, bit);
              if (n > 0) {
                eliminations += n;
                removed.push(c);
              }
            }
          }
          if (eliminations === 0) continue;

          corners.sort((x, y) => x - y);
          removed.sort((x, y) => x - y);
          return {
            technique,
            placements: 0,
            eliminations,
            notes: `d:${d} fish:${orientation} lines:${combo.join(',')} cells:${corners.join(',')} elims:${removed.join(',')}`,
          };
        }
        return null;
      }
      for (let line = start; line < 9; line++) {
        combo.push(line);
        const found = search(line + 1);
        if (found) return found;
        combo.pop();
      }
      return null;
    };

    const found = search(0);
    if (found) return found;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Fixed priority pipeline (contract section 7)
// ---------------------------------------------------------------------------

type PipelineEntry = {
  technique: RatingTechniqueId;
  run: (state: State) => StepOutcome | null;
};

/**
 * The contract's fixed priority order (section 7). The solver tries these top to
 * bottom and applies the first one that fires.
 */
const PIPELINE: readonly PipelineEntry[] = [
  // 1) Singles
  { technique: 'FULL_HOUSE', run: tryFullHouse },
  { technique: 'NAKED_SINGLE', run: tryNakedSingle },
  { technique: 'HIDDEN_SINGLE', run: tryHiddenSingle },
  // 2) Pairs and box-line
  { technique: 'NAKED_PAIR', run: (s) => tryNakedSubset(s, 2, 'NAKED_PAIR') },
  { technique: 'HIDDEN_PAIR', run: (s) => tryHiddenSubset(s, 2, 'HIDDEN_PAIR') },
  { technique: 'POINTING_PAIR_TRIPLE', run: tryPointing },
  { technique: 'CLAIMING_BOX_LINE', run: tryClaiming },
  // 3) Triples
  { technique: 'NAKED_TRIPLE', run: (s) => tryNakedSubset(s, 3, 'NAKED_TRIPLE') },
  { technique: 'HIDDEN_TRIPLE', run: (s) => tryHiddenSubset(s, 3, 'HIDDEN_TRIPLE') },
  // 4) Quads
  { technique: 'NAKED_QUAD', run: (s) => tryNakedSubset(s, 4, 'NAKED_QUAD') },
  { technique: 'HIDDEN_QUAD', run: (s) => tryHiddenSubset(s, 4, 'HIDDEN_QUAD') },
  // 5) Simple colouring
  { technique: 'SIMPLE_COLORING', run: trySimpleColoring },
  // 6) Fish
  { technique: 'X_WING', run: (s) => tryFish(s, 2, 'X_WING') },
  { technique: 'SWORDFISH', run: (s) => tryFish(s, 3, 'SWORDFISH') },
];

const SINGLES_RANK_MAX = techniqueRank('HIDDEN_SINGLE');

/** What one technique did to a board, when run on its own. */
export type SingleTechniqueStep = {
  technique: RatingTechniqueId;
  placements: number;
  eliminations: number;
  inference_links: number;
  notes?: string;
  /** Candidate masks before the step (bit 0 = digit 1). */
  candidatesBefore: readonly number[];
  /** Candidate masks after the step. */
  candidatesAfter: readonly number[];
  /** Cell values after the step, 0 for still-empty. */
  values: readonly number[];
};

/**
 * Runs ONE technique against a board, ignoring the priority ladder.
 *
 * This exists for testing. Several techniques — hidden quad above all — are
 * correct and implemented but almost never surface through `rate`, because a
 * cheaper technique reaches the same position first. Without a way to invoke
 * them directly they would ship untested, which is exactly how a technique that
 * eliminates a true candidate gets into production unnoticed.
 *
 * Returns null when the technique does not fire, or when the board's givens are
 * already contradictory.
 */
export function applySingleTechnique(
  technique: RatingTechniqueId,
  gridIn: ReadonlyArray<number>,
): SingleTechniqueStep | null {
  assertGrid(gridIn);
  const entry = PIPELINE.find((p) => p.technique === technique);
  if (entry === undefined) return null;

  const state = initState(gridIn);
  if (state === null) return null;

  const candidatesBefore = Array.from(state.cands);
  const outcome = entry.run(state);
  if (outcome === null) return null;

  return {
    technique: outcome.technique,
    placements: outcome.placements,
    eliminations: outcome.eliminations,
    inference_links: outcome.inferenceLinks ?? 0,
    ...(outcome.notes !== undefined ? { notes: outcome.notes } : {}),
    candidatesBefore,
    candidatesAfter: Array.from(state.cands),
    values: Array.from(state.values),
  };
}

function candidateDensity(state: State): number | null {
  let empties = 0;
  let total = 0;
  for (let i = 0; i < 81; i++) {
    if (state.values[i]! !== 0) continue;
    empties++;
    total += popcount(state.cands[i]!);
  }
  if (empties === 0) return null;
  return total / empties;
}

function emptyMetrics(): RatingMetrics {
  return {
    steps: 0,
    placements: 0,
    eliminations: 0,
    avg_candidates_per_empty_cell: 0,
    stall_runs: 0,
    backtracking_used: false,
  };
}

/** State of the board immediately after one solve step. */
export type RateStepSnapshot = {
  step: RatedSolverLogEntry;
  /** Cell values, 0 for still-empty. */
  values: readonly number[];
  /** Candidate bitmask per cell (bit 0 = digit 1); 0 for filled cells. */
  candidates: readonly number[];
};

export type RateOptions = {
  /**
   * Verify the puzzle has exactly one solution before rating (contract section 8
   * precondition). Defaults to true; pass false when the caller already knows.
   */
  checkUniqueness?: boolean;
  /**
   * Called after every applied step with a copy of the board. Purely an
   * observer: it cannot change the solve, and rating is byte-identical whether
   * or not it is supplied. Exists so tests can audit each individual step
   * against a known solution — a technique that eliminated a true candidate
   * would otherwise corrupt puzzles silently.
   */
  onStep?: (snapshot: RateStepSnapshot) => void;
};

/**
 * Rates a puzzle by the highest technique a deterministic, non-searching solver
 * needs to finish it (contract sections 7 and 8).
 */
export function rate(gridIn: ReadonlyArray<number>, opts?: RateOptions): RateResult {
  assertGrid(gridIn);
  let clueCount = 0;
  for (const v of gridIn) if (v !== 0) clueCount++;

  const fail = (reason: RateFailureReason, grid: Grid, log: RatedSolverLogEntry[], metrics: RatingMetrics, tierFloor: Difficulty, highest: RatingTechniqueId | null): RateResult => ({
    ok: false,
    reason,
    tier: null,
    tierFloor,
    highestTechnique: highest,
    techniquesUsed: uniqueTechniques(log),
    log,
    metrics,
    grid,
    clueCount,
  });

  const state = initState(gridIn);
  if (state === null) {
    return fail('invalid_givens', gridIn as Grid, [], emptyMetrics(), 'novice', null);
  }

  if (opts?.checkUniqueness !== false && countSolutionsUpTo2Fast(gridIn) !== 1) {
    return fail('not_unique', gridIn as Grid, [], emptyMetrics(), 'novice', null);
  }

  const log: RatedSolverLogEntry[] = [];
  let placements = 0;
  let eliminations = 0;
  let stallRuns = 0;
  let densitySum = 0;
  let densitySamples = 0;
  let step = 0;

  while (!isSolved(state) && step < MAX_STEPS) {
    if (hasContradiction(state)) {
      return fail(
        'contradiction',
        gridOf(state),
        log,
        finishMetrics(log, placements, eliminations, densitySum, densitySamples, stallRuns),
        'novice',
        highestOf(log),
      );
    }

    const density = candidateDensity(state);
    if (density !== null) {
      densitySum += density;
      densitySamples++;
    }

    let outcome: StepOutcome | null = null;
    for (const entry of PIPELINE) {
      outcome = entry.run(state);
      if (outcome) break;
    }

    if (!outcome) {
      return fail(
        'beyond_implemented_techniques',
        gridOf(state),
        log,
        finishMetrics(log, placements, eliminations, densitySum, densitySamples, stallRuns),
        STALL_TIER_FLOOR,
        highestOf(log),
      );
    }

    if (techniqueRank(outcome.technique) > SINGLES_RANK_MAX) stallRuns++;
    placements += outcome.placements;
    eliminations += outcome.eliminations;
    const entry: RatedSolverLogEntry = {
      step_index: step++,
      technique: outcome.technique,
      placements: outcome.placements,
      eliminations: outcome.eliminations,
      inference_links: outcome.inferenceLinks ?? 0,
      // No technique in this solver assumes anything, so nothing ever branches.
      branch_depth: 0,
      ...(outcome.notes !== undefined ? { notes: outcome.notes } : {}),
    };
    log.push(entry);
    opts?.onStep?.({
      step: entry,
      values: Array.from(state.values),
      candidates: Array.from(state.cands),
    });
  }

  const metrics = finishMetrics(log, placements, eliminations, densitySum, densitySamples, stallRuns);

  if (!isSolved(state)) {
    return fail('beyond_implemented_techniques', gridOf(state), log, metrics, STALL_TIER_FLOOR, highestOf(log));
  }

  const highest = highestOf(log);
  const tier = highest ? TIER_OF_TECHNIQUE[highest] : 'novice';

  return {
    ok: true,
    reason: null,
    tier,
    tierFloor: tier,
    highestTechnique: highest,
    techniquesUsed: uniqueTechniques(log),
    log,
    metrics,
    grid: gridOf(state),
    clueCount,
  };
}

function gridOf(state: State): Grid {
  return Array.from(state.values) as CellValue[];
}

function highestOf(log: readonly RatedSolverLogEntry[]): RatingTechniqueId | null {
  let best: RatingTechniqueId | null = null;
  for (const entry of log) {
    if (best === null || techniqueRank(entry.technique) > techniqueRank(best)) best = entry.technique;
  }
  return best;
}

function uniqueTechniques(log: readonly RatedSolverLogEntry[]): RatingTechniqueId[] {
  const seen = new Set<RatingTechniqueId>();
  for (const entry of log) seen.add(entry.technique);
  return RATING_TECHNIQUE_IDS.filter((id) => seen.has(id));
}

function finishMetrics(
  log: readonly RatedSolverLogEntry[],
  placements: number,
  eliminations: number,
  densitySum: number,
  densitySamples: number,
  stallRuns: number,
): RatingMetrics {
  return {
    steps: log.length,
    placements,
    eliminations,
    avg_candidates_per_empty_cell: densitySamples === 0 ? 0 : densitySum / densitySamples,
    stall_runs: stallRuns,
    backtracking_used: false,
  };
}
