import { assertGrid, type CellValue, type Grid } from '../grid';
import {
  ALL_DIGITS_MASK,
  BOX_CELLS,
  BOX_OF,
  COL_CELLS,
  COL_OF,
  ROW_CELLS,
  ROW_OF,
  digitOfBit,
  digitsOfMask,
  popcount,
} from '../bitboard';
import {
  CLASSIC_GEOMETRY,
  SUDOKU_X_GEOMETRY,
  WINDOKU_GEOMETRY,
  geometryOf,
  type RateGeometry,
  type RateVariant,
} from './geometry';
import type { Difficulty } from '../difficulty';
import {
  AIC_MAX_CHAIN_LENGTH,
  FORCING_CHAIN_MAX_CHAIN_LENGTH,
  RATING_TECHNIQUE_IDS,
  SIMPLE_COLORING_MAX_CHAIN_LENGTH,
  STALL_TIER_FLOOR,
  TIER_OF_TECHNIQUE,
  TIER_ORDER,
  type RatingTechniqueId,
  techniqueRank,
  tierRank,
} from './contract';

/**
 * Technique-based rating solver (contract section 8, and section 7 as amended
 * by contract v1.1).
 *
 * Implemented techniques, in the fixed priority order the solver attempts them.
 * Cheapest tier first; within a tier, the existing cheapest-first order:
 *    Novice    FULL_HOUSE, NAKED_SINGLE, HIDDEN_SINGLE
 *    Skilled   NAKED_PAIR, HIDDEN_PAIR, POINTING_PAIR_TRIPLE, CLAIMING_BOX_LINE
 *    Advanced  NAKED_TRIPLE, HIDDEN_TRIPLE, SIMPLE_COLORING
 *    Expert    NAKED_QUAD, HIDDEN_QUAD, X_WING, SWORDFISH   (MULTI_COLORING not implemented)
 *    Fiendish  XY_WING, XYZ_WING, W_WING, FORCING_CHAIN
 *    Ultimate  ALS_XZ (Classic), AIC, UNIQUE_RECTANGLE      (NISHIO, JELLYFISH, BUG_PLUS_ONE not implemented)
 *
 * The order is FIXED — that is the only thing that stops ratings drifting — and
 * it is now also MONOTONIC IN TIER: no technique is ever attempted before a
 * technique belonging to a cheaper tier. `PIPELINE_TECHNIQUE_ORDER` below is the
 * single source of truth for it, and a test asserts the monotonicity.
 *
 * WHY THIS CHANGED (contract v1.1). The v1.0 text of section 7 listed quads
 * (Expert) ahead of simple colouring (Advanced), and AIC (Ultimate) ahead of
 * forcing chains (Fiendish). Read literally — which is how it used to be
 * implemented — that contradicted section 6, which is what assigns those
 * techniques to their tiers in the first place. Two measured symptoms:
 *
 *   - Advanced drained into Expert. A position that both a quad and a colour
 *     chain could crack was rated by the quad, so a genuinely Advanced puzzle
 *     landed in Expert.
 *   - Fiendish collapsed. Any position an alternating chain could crack rated
 *     Ultimate, so Fiendish shrank to "needs a wing or a forcing chain and never
 *     needs an AIC" — far narrower than section 6.5 describes.
 *
 * v1.1 supersedes the literal section 7 list with cheapest-tier-first ordering.
 * See the v1.1 amendment at the top of
 * `docs/ultimate_sudoku_difficulty_contract_v1_0.md`. Puzzles rated under v1.0
 * may rate differently under v1.1.
 *
 * One consequence is worth naming because other code leans on it:
 * `PIPELINE_UP_TO_TIER` (`RateOptions.maxTier`) is now a true PREFIX of
 * `PIPELINE`, so a capped rating and an uncapped one agree for every puzzle the
 * tier can solve. Under the old order that was documented but NOT true — a
 * Fiendish-capped run could finish by forcing chain and report Fiendish while
 * the uncapped run finished by AIC and reported Ultimate.
 *
 * The December 2026 Classic extension adds ALS-XZ before the chain search.
 * The relative order of every existing technique is unchanged.
 *
 * MULTI_COLORING, JELLYFISH, BUG_PLUS_ONE and NISHIO are NOT implemented. When
 * the solver runs out of moves the result says so explicitly
 * (`reason: 'beyond_implemented_techniques'`) rather than guessing a tier.
 *
 * There is no backtracking anywhere in this file: `backtracking_used` is
 * structurally false (contract check B5). FORCING_CHAIN is the only technique
 * that assumes anything, and it assumes exactly one binary split whose two arms
 * are propagated by singles alone and then required to AGREE — it never uses a
 * contradiction in one arm to conclude the other, which is what would make it a
 * Nishio. Its `branch_depth` is therefore always 1.
 *
 * UNIQUE_RECTANGLE is the one technique that reasons from the puzzle having
 * exactly one solution. That is the contract's own section-8 precondition
 * (`assert unique_solution(puzzle)`), which `rate` checks by default; a caller
 * passing `checkUniqueness: false` is promising it has already checked.
 *
 * Every technique below scans in a fixed, documented order, so rating the same
 * puzzle twice always produces the identical log (contract checks E1 and E2).
 *
 * VARIANTS. Every technique takes the board geometry (units, peers, "sees") as
 * a value rather than reaching for the classic module constants, so the same
 * pipeline rates classic boards (`rate`, 27 units) and Sudoku X boards
 * (`rateX`, 29 units — the two diagonals — and diagonal-aware peers). The
 * classic geometry IS the old constants, so classic ratings are byte-identical
 * to what this file always produced. Which techniques reason through the
 * diagonals in X rating, and the two that do not (fish stay row/col-only;
 * unique rectangles bar diagonal corners), is documented on `geometry.ts` —
 * that table is the contract for what "technique-rated" means for the variant.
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
   * When the solver stalls it is `STALL_TIER_FLOOR` — the tier above the
   * hardest implemented technique. With uniqueness logic implemented that is
   * the top tier, so a stall now means "needs something this engine does not
   * have, and is at least Ultimate". An honest floor, not an exact rating.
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
  /** Nested binary assumptions used; 0 for every technique that assumes nothing. */
  branchDepth?: number;
  notes?: string;
};

const MAX_STEPS = 2_000;

function place(geo: RateGeometry, state: State, cell: number, digit: number): void {
  const bit = 1 << (digit - 1);
  state.values[cell] = digit;
  state.cands[cell] = 0;
  for (const p of geo.peers[cell]!) {
    state.cands[p]! &= ~bit;
  }
}

function initState(geo: RateGeometry, gridIn: ReadonlyArray<number>): State | null {
  const values = Int32Array.from(gridIn);
  const cands = new Int32Array(81);

  for (let i = 0; i < 81; i++) {
    const v = values[i]!;
    if (v === 0) continue;
    for (const p of geo.peers[i]!) {
      if (values[p]! === v) return null; // duplicate in a unit
    }
  }

  for (let i = 0; i < 81; i++) {
    if (values[i]! !== 0) continue;
    let mask = ALL_DIGITS_MASK;
    for (const p of geo.peers[i]!) {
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
// Novice — singles
// ---------------------------------------------------------------------------

function tryFullHouse(geo: RateGeometry, state: State): StepOutcome | null {
  for (const unit of geo.units) {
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
    place(geo, state, empty, digitsOfMask(mask)[0]!);
    return { technique: 'FULL_HOUSE', placements: 1, eliminations: 0, notes: `${unit.kind}:${unit.index}` };
  }
  return null;
}

function tryNakedSingle(geo: RateGeometry, state: State): StepOutcome | null {
  for (let i = 0; i < 81; i++) {
    if (state.values[i]! !== 0) continue;
    const mask = state.cands[i]!;
    if (popcount(mask) !== 1) continue;
    place(geo, state, i, digitsOfMask(mask)[0]!);
    return { technique: 'NAKED_SINGLE', placements: 1, eliminations: 0, notes: `cell:${i}` };
  }
  return null;
}

function tryHiddenSingle(geo: RateGeometry, state: State): StepOutcome | null {
  for (const unit of geo.units) {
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
      place(geo, state, only, d);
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
// Skilled — pairs and box-line. The subset helpers below are also what the
// Advanced triples and the Expert quads run on.
// ---------------------------------------------------------------------------

function tryNakedSubset(
  geo: RateGeometry,
  state: State,
  size: 2 | 3 | 4,
  technique: RatingTechniqueId,
): StepOutcome | null {
  for (const unit of geo.units) {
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
  geo: RateGeometry,
  state: State,
  size: 2 | 3 | 4,
  technique: RatingTechniqueId,
): StepOutcome | null {
  for (const unit of geo.units) {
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

/**
 * Box -> line: digit confined to one row/column inside a box is removed from
 * the rest of that line. In Sudoku X the diagonals are also lines a box can
 * point into: a box shares up to three cells with a diagonal, so a digit
 * confined to that intersection goes from the rest of the diagonal. Row/col
 * confinement and diagonal confinement are mutually exclusive for two-or-more
 * holders (a diagonal crosses each row and column once), so appending the
 * diagonal checks after the classic two changes nothing for classic boards —
 * `geo.diagonals` is empty there anyway.
 */
function tryPointing(geo: RateGeometry, state: State): StepOutcome | null {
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

      // Box -> diagonal (Sudoku X only; empty list for classic).
      for (const diag of geo.diagonals) {
        if (!holders.every((c) => diag.member[c]!)) continue;
        let eliminations = 0;
        for (const c of diag.cells) {
          if (BOX_OF[c]! === b) continue;
          if (state.values[c]! !== 0) continue;
          eliminations += eliminate(state, c, bit);
        }
        if (eliminations > 0) {
          return {
            technique: 'POINTING_PAIR_TRIPLE',
            placements: 0,
            eliminations,
            notes: `box:${b}->${diag.kind}:${diag.index} d:${d}`,
          };
        }
      }
    }
  }
  return null;
}

/**
 * Line -> box: digit confined to one box inside a row/column is removed from
 * the rest of that box. In Sudoku X the two diagonals are also lines whose
 * candidates for a digit can be confined to one box (a diagonal shares up to
 * three cells with a box), so they join the scan after the columns —
 * `geo.diagonals` is empty for classic, where the behaviour is unchanged.
 */
function tryClaiming(geo: RateGeometry, state: State): StepOutcome | null {
  const lines: Array<{
    kind: string;
    index: number;
    cells: readonly number[];
    inLine: (c: number) => boolean;
  }> = [
    ...ROW_CELLS.map((cells, index) => ({
      kind: 'row',
      index,
      cells,
      inLine: (c: number) => ROW_OF[c]! === index,
    })),
    ...COL_CELLS.map((cells, index) => ({
      kind: 'col',
      index,
      cells,
      inLine: (c: number) => COL_OF[c]! === index,
    })),
    ...geo.diagonals.map((diag) => ({
      kind: diag.kind as string,
      index: diag.index,
      cells: diag.cells,
      inLine: (c: number) => diag.member[c]!,
    })),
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
        if (line.inLine(c)) continue;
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
// Advanced — simple colouring (single-digit colouring)
// ---------------------------------------------------------------------------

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
function trySimpleColoring(geo: RateGeometry, state: State): StepOutcome | null {
  for (let d = 1; d <= 9; d++) {
    const bit = 1 << (d - 1);

    // Conjugate links, deduplicated (a row pair can also be a box pair).
    const edgeKeys = new Set<number>();
    for (const unit of geo.units) {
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
          if (!geo.sees(a, b)) continue;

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
        const seenA = colorA.find((x) => geo.sees(x, c));
        if (seenA === undefined) continue;
        const seenB = colorB.find((x) => geo.sees(x, c));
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
// Expert — fish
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
 *
 * Deliberately geometry-free: fish are row/column cover constructs, and the
 * diagonals do NOT participate even in Sudoku X rating (a diagonal meets each
 * row and column exactly once, so it can serve as neither base nor cover in
 * the basic fish argument). Classic row/col fish stay sound on an X board —
 * extra constraints never invalidate an elimination.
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
// Fiendish — wings: XY_WING, XYZ_WING, W_WING
// ---------------------------------------------------------------------------

/** Removes `mask` from every cell in `cells`, returning count and touched cells. */
function eliminateFrom(
  state: State,
  cells: Iterable<number>,
  mask: number,
): { eliminations: number; removed: number[] } {
  let eliminations = 0;
  const removed: number[] = [];
  for (const c of cells) {
    const n = eliminate(state, c, mask);
    if (n > 0) {
      eliminations += n;
      removed.push(c);
    }
  }
  removed.sort((a, b) => a - b);
  return { eliminations, removed };
}

/** Empty cells (excluding `exclude`) that see every cell in `anchors` and still hold `mask`. */
function cellsSeeingAll(
  geo: RateGeometry,
  state: State,
  anchors: readonly number[],
  mask: number,
  exclude: readonly number[],
): number[] {
  const out: number[] = [];
  for (let c = 0; c < 81; c++) {
    if (state.values[c]! !== 0) continue;
    if ((state.cands[c]! & mask) === 0) continue;
    if (exclude.includes(c)) continue;
    let ok = true;
    for (const a of anchors) {
      if (!geo.sees(c, a)) {
        ok = false;
        break;
      }
    }
    if (ok) out.push(c);
  }
  return out;
}

/**
 * XY_WING — pivot {x,y}, pincers {x,z} and {y,z}, both seeing the pivot.
 *
 * The pivot holds x or y. If it holds x the first pincer cannot, so that pincer
 * is z; if it holds y the second pincer is z. Either way one of the two pincers
 * is z, so z goes from every cell that sees both of them. Two inference links
 * (pivot to each pincer), no assumption.
 *
 * Fixed scan order: pivot ascending, then the two pincers ascending — the
 * contract's lowest-row-then-column tie-break (section 7).
 */
function tryXYWing(geo: RateGeometry, state: State): StepOutcome | null {
  for (let pivot = 0; pivot < 81; pivot++) {
    if (state.values[pivot]! !== 0) continue;
    const pm = state.cands[pivot]!;
    if (popcount(pm) !== 2) continue;

    const peers = geo.peers[pivot]!;
    for (let i = 0; i < peers.length; i++) {
      const a = peers[i]!;
      if (state.values[a]! !== 0) continue;
      const am = state.cands[a]!;
      if (popcount(am) !== 2) continue;
      const ax = am & pm;
      if (popcount(ax) !== 1) continue;
      const zMask = am & ~pm;

      for (let j = i + 1; j < peers.length; j++) {
        const b = peers[j]!;
        if (state.values[b]! !== 0) continue;
        const bm = state.cands[b]!;
        if (popcount(bm) !== 2) continue;
        // The pincers must lean on DIFFERENT pivot digits and share the same z.
        const by = bm & pm;
        if (popcount(by) !== 1 || by === ax) continue;
        if ((bm & ~pm) !== zMask) continue;

        const targets = cellsSeeingAll(geo, state, [a, b], zMask, [pivot, a, b]);
        const { eliminations, removed } = eliminateFrom(state, targets, zMask);
        if (eliminations === 0) continue;
        return {
          technique: 'XY_WING',
          placements: 0,
          eliminations,
          inferenceLinks: 2,
          notes: `cells:${pivot},${a},${b} d:${digitOfBit(zMask)} elims:${removed.join(',')} rule:xywing links:2`,
        };
      }
    }
  }
  return null;
}

/**
 * XYZ_WING — pivot {x,y,z}, pincers {x,z} and {y,z}, both seeing the pivot.
 *
 * Same argument as XY_WING with the pivot itself able to hold z: z is in the
 * pivot or in one of the pincers, so it goes from every cell that sees all
 * three. The extra "sees the pivot too" requirement is what makes this weaker
 * (and separate) rather than a special case.
 */
function tryXYZWing(geo: RateGeometry, state: State): StepOutcome | null {
  for (let pivot = 0; pivot < 81; pivot++) {
    if (state.values[pivot]! !== 0) continue;
    const pm = state.cands[pivot]!;
    if (popcount(pm) !== 3) continue;

    const peers = geo.peers[pivot]!;
    for (let i = 0; i < peers.length; i++) {
      const a = peers[i]!;
      if (state.values[a]! !== 0) continue;
      const am = state.cands[a]!;
      if (popcount(am) !== 2 || (am & pm) !== am) continue;

      for (let j = i + 1; j < peers.length; j++) {
        const b = peers[j]!;
        if (state.values[b]! !== 0) continue;
        const bm = state.cands[b]!;
        if (popcount(bm) !== 2 || (bm & pm) !== bm) continue;
        // Between them the pincers must cover all three pivot digits, which
        // forces them to overlap in exactly one — that shared digit is z.
        if ((am | bm) !== pm) continue;
        const zMask = am & bm;

        const targets = cellsSeeingAll(geo, state, [pivot, a, b], zMask, [pivot, a, b]);
        const { eliminations, removed } = eliminateFrom(state, targets, zMask);
        if (eliminations === 0) continue;
        return {
          technique: 'XYZ_WING',
          placements: 0,
          eliminations,
          inferenceLinks: 2,
          notes: `cells:${pivot},${a},${b} d:${digitOfBit(zMask)} elims:${removed.join(',')} rule:xyzwing links:2`,
        };
      }
    }
  }
  return null;
}

/** The two cells holding `digit` in `unit`, or null unless there are exactly two. */
function conjugatePairIn(state: State, cells: readonly number[], digit: number): [number, number] | null {
  const bit = 1 << (digit - 1);
  let p = -1;
  let q = -1;
  let n = 0;
  for (const c of cells) {
    if (state.values[c]! !== 0) continue;
    if ((state.cands[c]! & bit) === 0) continue;
    if (n === 0) p = c;
    else if (n === 1) q = c;
    n++;
    if (n > 2) return null;
  }
  return n === 2 ? [p, q] : null;
}

/**
 * W_WING — two cells with the same two candidates {x,y}, not seeing each other,
 * joined by a conjugate pair on x.
 *
 * The conjugate pair means one of its two cells is x. Whichever it is, it sees
 * one of the two {x,y} cells and knocks x out of it, leaving that cell at y. So
 * one of the pair cells is y, and y goes from every cell that sees both. Three
 * inference links: pair cell to conjugate cell, along the conjugate pair, and
 * back to the other pair cell.
 *
 * Fixed scan order: first cell ascending, second cell ascending, then the
 * eliminated digit ascending, then units in the standard row/col/box order.
 */
function tryWWing(geo: RateGeometry, state: State): StepOutcome | null {
  for (let a = 0; a < 81; a++) {
    if (state.values[a]! !== 0) continue;
    const m = state.cands[a]!;
    if (popcount(m) !== 2) continue;
    const digits = digitsOfMask(m);

    for (let b = a + 1; b < 81; b++) {
      if (state.values[b]! !== 0) continue;
      if (state.cands[b]! !== m) continue;
      if (geo.sees(a, b)) continue;

      for (const elim of digits) {
        const link = digits[0] === elim ? digits[1]! : digits[0]!;
        const elimMask = 1 << (elim - 1);

        for (const unit of geo.units) {
          const pair = conjugatePairIn(state, unit.cells, link);
          if (pair === null) continue;
          const [p, q] = pair;
          if (p === a || p === b || q === a || q === b) continue;
          // One end of the conjugate pair must cover each of the two cells.
          const covers = (geo.sees(p, a) && geo.sees(q, b)) || (geo.sees(p, b) && geo.sees(q, a));
          if (!covers) continue;

          const targets = cellsSeeingAll(geo, state, [a, b], elimMask, [a, b]);
          const { eliminations, removed } = eliminateFrom(state, targets, elimMask);
          if (eliminations === 0) continue;
          return {
            technique: 'W_WING',
            placements: 0,
            eliminations,
            inferenceLinks: 3,
            notes: `cells:${a},${b},${p},${q} d:${elim} elims:${removed.join(',')} rule:wwing links:3`,
          };
        }
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Ultimate — almost locked sets (ALS-XZ).
// ---------------------------------------------------------------------------

type AlmostLockedSet = { cells: number[]; mask: number };

/** One to three cells in one house with exactly one more candidate digit than cells. */
function almostLockedSets(geo: RateGeometry, state: State): AlmostLockedSet[] {
  const sets: AlmostLockedSet[] = [];
  for (const unit of geo.units) {
    const cells = unit.cells.filter(c => state.cands[c] !== 0 && popcount(state.cands[c]!) <= 4);
    const group: number[] = [];
    const visit = (start: number, mask: number) => {
      for (let i = start; i < cells.length; i++) {
        const c = cells[i]!;
        const next = mask | state.cands[c]!;
        const size = popcount(next);
        if (size > 4) continue;
        group.push(c);
        // A singleton already occurs exactly once in the row scan.
        if (size === group.length + 1 && (group.length > 1 || unit.kind === 'row')) {
          sets.push({ cells: [...group], mask: next });
        }
        if (group.length < 3) visit(i + 1, next);
        group.pop();
      }
    };
    visit(0, 0);
  }
  // Smaller patterns first, then the stable house and cell scan order.
  return sets.sort((a, b) => a.cells.length - b.cells.length);
}

/**
 * Each group must use all but one of its candidate digits. If all possible
 * X cells in one group see all X cells in the other, at least one group has
 * to omit X. That group must use every other digit, including the shared Z.
 * A cell outside both groups seeing every possible Z therefore cannot hold Z.
 * This is a direct counting argument. No assumption, search or uniqueness rule.
 */
function tryAlsXz(geo: RateGeometry, state: State): StepOutcome | null {
  if (geo.variant !== 'classic') return null;
  const sets = almostLockedSets(geo, state);
  for (let i = 0; i < sets.length; i++) {
    const a = sets[i]!;
    for (let j = i + 1; j < sets.length; j++) {
      const b = sets[j]!;
      const shared = a.mask & b.mask;
      if (popcount(shared) < 2 || a.cells.some(c => b.cells.includes(c))) continue;
      for (const x of digitsOfMask(shared)) {
        const xBit = 1 << (x - 1);
        const restricted = a.cells.every(c => !(state.cands[c]! & xBit) ||
          b.cells.every(p => !(state.cands[p]! & xBit) || geo.sees(c, p)));
        if (!restricted) continue;
        const both = [...a.cells, ...b.cells];
        for (const z of digitsOfMask(shared & ~xBit)) {
          const zBit = 1 << (z - 1);
          const anchors = both.filter(c => state.cands[c]! & zBit);
          const targets = cellsSeeingAll(geo, state, anchors, zBit, both);
          if (!targets.length) continue;
          const { eliminations, removed } = eliminateFrom(state, targets, zBit);
          return {
            technique: 'ALS_XZ',
            placements: 0,
            eliminations,
            notes: `cells:${both.join(',')} split:${a.cells.length} x:${x} d:${z} elims:${removed.join(',')} rule:alsxz`,
          };
        }
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Ultimate — AIC (alternating inference chain).
//
// Defined here, above FORCING_CHAIN, only because `aicTargets` and the node
// helpers below it are shared. The ladder attempts FORCING_CHAIN first: see
// PIPELINE, which is the sole authority on attempt order.
// ---------------------------------------------------------------------------

/**
 * A chain node is one candidate: `cell * 9 + (digit - 1)`, so ascending node
 * order is ascending cell then ascending digit — the contract's tie-break.
 */
const nodeOf = (cell: number, digit: number): number => cell * 9 + (digit - 1);
const cellOfNode = (node: number): number => (node / 9) | 0;
const digitOfNode = (node: number): number => (node % 9) + 1;

const AIC_STATE_COUNT = 81 * 9 * 2;

/**
 * Strong links: pairs where AT LEAST ONE of the two candidates is true.
 *
 *  - a cell with exactly two candidates (one of the two digits is the answer);
 *  - a unit where a digit has exactly two homes (one of the two cells takes it).
 *
 * Adjacency lists are sorted so the search below is reproducible.
 */
function buildStrongLinks(geo: RateGeometry, state: State): Map<number, number[]> {
  const adj = new Map<number, number[]>();
  const add = (x: number, y: number): void => {
    let list = adj.get(x);
    if (list === undefined) adj.set(x, (list = []));
    if (!list.includes(y)) list.push(y);
  };

  for (let c = 0; c < 81; c++) {
    if (state.values[c]! !== 0) continue;
    const m = state.cands[c]!;
    if (popcount(m) !== 2) continue;
    const [d1, d2] = digitsOfMask(m) as [number, number];
    add(nodeOf(c, d1), nodeOf(c, d2));
    add(nodeOf(c, d2), nodeOf(c, d1));
  }

  for (const unit of geo.units) {
    for (let d = 1; d <= 9; d++) {
      const pair = conjugatePairIn(state, unit.cells, d);
      if (pair === null) continue;
      add(nodeOf(pair[0], d), nodeOf(pair[1], d));
      add(nodeOf(pair[1], d), nodeOf(pair[0], d));
    }
  }

  for (const list of adj.values()) list.sort((x, y) => x - y);
  return adj;
}

/**
 * Weak links: pairs where AT MOST ONE of the two candidates is true — two digits
 * in one cell, or one digit in two cells that see each other.
 *
 * Only nodes that take part in a strong link are kept: a chain can neither start
 * nor continue through a candidate with no strong link, so the rest are dead
 * weight. This narrows the search, never widens it.
 */
function buildWeakLinks(
  geo: RateGeometry,
  state: State,
  nodes: readonly number[],
): Map<number, number[]> {
  const inChainGraph = new Set(nodes);
  const adj = new Map<number, number[]>();

  for (const n of nodes) {
    const c = cellOfNode(n);
    const d = digitOfNode(n);
    const out: number[] = [];

    for (const other of digitsOfMask(state.cands[c]!)) {
      if (other === d) continue;
      const m = nodeOf(c, other);
      if (inChainGraph.has(m)) out.push(m);
    }

    const bit = 1 << (d - 1);
    for (const p of geo.peers[c]!) {
      if (state.values[p]! !== 0) continue;
      if ((state.cands[p]! & bit) === 0) continue;
      const m = nodeOf(p, d);
      if (inChainGraph.has(m)) out.push(m);
    }

    out.sort((x, y) => x - y);
    adj.set(n, out);
  }
  return adj;
}

/**
 * What an AIC proves: "start is false" implies "end is true", so at least one of
 * the two is true. Every candidate weakly linked to BOTH of them is therefore
 * false. Only three shapes can be weakly linked to both, so this is a lookup
 * rather than a scan of the board:
 *
 *  - same digit at both ends: any cell seeing both ends loses that digit;
 *  - same cell at both ends: that cell loses every other digit;
 *  - otherwise: the end cells must see each other, and each loses the other
 *    end's digit.
 */
function aicTargets(
  geo: RateGeometry,
  state: State,
  start: number,
  end: number,
): Array<{ cell: number; mask: number }> {
  const cs = cellOfNode(start);
  const ds = digitOfNode(start);
  const ce = cellOfNode(end);
  const de = digitOfNode(end);
  const out: Array<{ cell: number; mask: number }> = [];

  if (ds === de) {
    if (cs === ce) return out;
    const bit = 1 << (ds - 1);
    for (let c = 0; c < 81; c++) {
      if (c === cs || c === ce) continue;
      if (state.values[c]! !== 0) continue;
      if ((state.cands[c]! & bit) === 0) continue;
      if (!geo.sees(c, cs) || !geo.sees(c, ce)) continue;
      out.push({ cell: c, mask: bit });
    }
    return out;
  }

  if (cs === ce) {
    const mask = state.cands[cs]! & ~((1 << (ds - 1)) | (1 << (de - 1)));
    if (mask !== 0) out.push({ cell: cs, mask });
    return out;
  }

  if (!geo.sees(cs, ce)) return out;
  const bitS = 1 << (ds - 1);
  const bitE = 1 << (de - 1);
  if ((state.cands[cs]! & bitE) !== 0) out.push({ cell: cs, mask: bitE });
  if ((state.cands[ce]! & bitS) !== 0) out.push({ cell: ce, mask: bitS });
  out.sort((x, y) => x.cell - y.cell);
  return out;
}

/** The cells a chain passes through, start first, consecutive repeats collapsed. */
function chainCells(parent: Int32Array, endState: number): number[] {
  const walk: number[] = [];
  let cur = endState;
  while (cur >= 0) {
    walk.push(cellOfNode(cur >> 1));
    cur = parent[cur]!;
  }
  walk.reverse();
  const out: number[] = [];
  for (const c of walk) if (out[out.length - 1] !== c) out.push(c);
  return out;
}

/**
 * AIC — a chain of candidates whose links alternate strong, weak, strong, ...,
 * strong, so that "the first is false" forces "the last is true".
 *
 * The search is a breadth-first walk over (candidate, next-link-type) states
 * from every strongly-linked candidate in ascending order. Breadth-first means
 * the first chain found between any pair of ends is the shortest one, which is
 * both the fairest to explain and a stable tie-break. Contract 6.6 caps a step
 * at 28 inference links, so the walk never goes deeper than 28 — a longer chain
 * is not built at all, and cannot be logged over budget (check B3).
 *
 * No assumption is made anywhere: `branch_depth` stays 0.
 */
function tryAic(geo: RateGeometry, state: State): StepOutcome | null {
  const strong = buildStrongLinks(geo, state);
  if (strong.size === 0) return null;
  const nodes = Array.from(strong.keys()).sort((a, b) => a - b);
  const weak = buildWeakLinks(geo, state, nodes);

  const dist = new Int32Array(AIC_STATE_COUNT);
  const parent = new Int32Array(AIC_STATE_COUNT);
  const seen = new Int32Array(AIC_STATE_COUNT);
  const queue = new Int32Array(AIC_STATE_COUNT);
  let generation = 0;

  for (const start of nodes) {
    generation++;
    let head = 0;
    let tail = 0;
    // Phase 1 = "this candidate is assumed false, the next link must be strong".
    // Phase 0 = "this candidate is proven true, the next link must be weak".
    const from = start * 2 + 1;
    seen[from] = generation;
    dist[from] = 0;
    parent[from] = -1;
    queue[tail++] = from;

    while (head < tail) {
      const cur = queue[head++]!;
      const links = dist[cur]!;
      if (links >= AIC_MAX_CHAIN_LENGTH) continue;
      const node = cur >> 1;
      const phase = cur & 1;
      const neighbours = phase === 1 ? strong.get(node) : weak.get(node);
      if (neighbours === undefined) continue;

      for (const next of neighbours) {
        if (next === node) continue;
        const to = next * 2 + (phase === 1 ? 0 : 1);
        if (seen[to] === generation) continue;
        seen[to] = generation;
        dist[to] = links + 1;
        parent[to] = cur;
        queue[tail++] = to;

        if (phase !== 1 || next === start) continue;

        const targets = aicTargets(geo, state, start, next);
        if (targets.length === 0) continue;
        let eliminations = 0;
        const removed: number[] = [];
        let digitMask = 0;
        for (const t of targets) {
          const n = eliminate(state, t.cell, t.mask);
          if (n > 0) {
            eliminations += n;
            removed.push(t.cell);
            digitMask |= t.mask;
          }
        }
        if (eliminations === 0) continue;
        removed.sort((x, y) => x - y);
        const chain = chainCells(parent, to);
        return {
          technique: 'AIC',
          placements: 0,
          eliminations,
          inferenceLinks: dist[to]!,
          notes: `cells:${chain.join(',')} d:${digitsOfMask(digitMask).join('')} elims:${removed.join(',')} rule:aic links:${dist[to]!}`,
        };
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Fiendish — FORCING_CHAIN: one binary split, both arms propagated, conclusions
//            kept only where the two arms AGREE
// ---------------------------------------------------------------------------

type BranchResult = {
  /** False when the assumption produced a contradiction; the arm is then unusable. */
  consistent: boolean;
  /** Forced placements made — one inference link each. */
  links: number;
  values: Int32Array;
  cands: Int32Array;
};

/**
 * Propagates one assumption using singles only (naked and hidden), stopping at
 * `maxLinks` forced placements.
 *
 * Stopping early is sound: everything derived so far is still implied by the
 * assumption, the arm is just weaker. Nothing here searches — the work queue
 * only ever holds placements that are already forced.
 */
function propagateAssumption(
  geo: RateGeometry,
  state: State,
  cell: number,
  digit: number,
  maxLinks: number,
): BranchResult {
  const values = Int32Array.from(state.values);
  const cands = Int32Array.from(state.cands);
  const queue: number[] = [nodeOf(cell, digit)];
  let head = 0;
  let links = 0;

  const broken = (): BranchResult => ({ consistent: false, links, values, cands });

  while (head < queue.length && links < maxLinks) {
    const item = queue[head++]!;
    const c = cellOfNode(item);
    const d = digitOfNode(item);
    const bit = 1 << (d - 1);

    if (values[c]! !== 0) {
      if (values[c]! !== d) return broken();
      continue;
    }
    if ((cands[c]! & bit) === 0) return broken();

    values[c] = d;
    cands[c] = 0;
    links++;

    for (const p of geo.peers[c]!) {
      if (values[p]! !== 0) {
        if (values[p]! === d) return broken();
        continue;
      }
      if ((cands[p]! & bit) === 0) continue;
      cands[p]! &= ~bit;
      if (cands[p]! === 0) return broken();
      if (popcount(cands[p]!) === 1) queue.push(nodeOf(p, digitOfBit(cands[p]!)));

      // Removing d from p can leave d only one home in one of p's units.
      for (const unit of geo.cellUnits[p]!) {
        let only = -1;
        let count = 0;
        let placed = false;
        for (const u of unit) {
          if (values[u]! === d) {
            placed = true;
            break;
          }
          if (values[u]! !== 0) continue;
          if ((cands[u]! & bit) === 0) continue;
          only = u;
          count++;
          if (count > 1) break;
        }
        if (placed) continue;
        if (count === 0) return broken();
        if (count === 1) queue.push(nodeOf(only, d));
      }
    }
  }

  return { consistent: true, links, values, cands };
}

/** Digits of `cell` that the arm has ruled out, relative to the real board. */
function ruledOutMask(state: State, branch: BranchResult, cell: number): number {
  const live = state.cands[cell]!;
  if (branch.values[cell]! !== 0) return live & ~(1 << (branch.values[cell]! - 1));
  return live & ~branch.cands[cell]!;
}

type ForcingSource = {
  cells: number[];
  arms: Array<{ cell: number; digit: number }>;
};

/** The binary splits the forcing search is allowed to make, in scan order. */
function forcingSources(geo: RateGeometry, state: State): ForcingSource[] {
  const out: ForcingSource[] = [];

  for (let c = 0; c < 81; c++) {
    if (state.values[c]! !== 0) continue;
    const m = state.cands[c]!;
    if (popcount(m) !== 2) continue;
    const [d1, d2] = digitsOfMask(m) as [number, number];
    out.push({ cells: [c], arms: [{ cell: c, digit: d1 }, { cell: c, digit: d2 }] });
  }

  const seenPairs = new Set<number>();
  for (const unit of geo.units) {
    for (let d = 1; d <= 9; d++) {
      const pair = conjugatePairIn(state, unit.cells, d);
      if (pair === null) continue;
      const key = (pair[0] * 81 + pair[1]) * 10 + d;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      out.push({
        cells: [pair[0], pair[1]],
        arms: [{ cell: pair[0], digit: d }, { cell: pair[1], digit: d }],
      });
    }
  }

  return out;
}

/**
 * FORCING_CHAIN — assume each side of ONE binary split in turn, propagate both
 * with singles, and keep only what both sides agree on.
 *
 * The split is either a cell with two candidates or a digit with two homes in a
 * unit; either way exactly one of the two arms is true, so anything both arms
 * produce is true regardless of which. That is a single binary branch, hence
 * `branch_depth: 1` — well inside the Fiendish cap of 2 (contract 6.5).
 *
 * Deliberately NOT used: an arm that runs into a contradiction. Concluding the
 * other arm from a contradiction is exactly Nishio, which contract 6.5 forbids
 * at Fiendish, so a source with a contradictory arm is abandoned instead.
 *
 * Contract 6.5 caps a forcing step at 16 inference links and 40 explored nodes.
 * One link is counted per forced placement — the peer eliminations that follow
 * mechanically from a placement are not counted separately, the same accounting
 * SIMPLE_COLORING uses. The budget is split evenly across the two arms, so a
 * step can report at most 16 links and at most 18 nodes.
 */
const FORCING_CHAIN_MAX_LINKS_PER_ARM = FORCING_CHAIN_MAX_CHAIN_LENGTH / 2;

function tryForcingChain(geo: RateGeometry, state: State): StepOutcome | null {
  for (const source of forcingSources(geo, state)) {
    const first = propagateAssumption(
      geo,
      state,
      source.arms[0]!.cell,
      source.arms[0]!.digit,
      FORCING_CHAIN_MAX_LINKS_PER_ARM,
    );
    if (!first.consistent) continue;
    const second = propagateAssumption(
      geo,
      state,
      source.arms[1]!.cell,
      source.arms[1]!.digit,
      FORCING_CHAIN_MAX_LINKS_PER_ARM,
    );
    if (!second.consistent) continue;

    const links = first.links + second.links;
    if (links === 0 || links > FORCING_CHAIN_MAX_CHAIN_LENGTH) continue;
    const nodes = source.arms.length + links;
    const roots = source.cells.join(',');

    // Both arms put the same digit in the same cell: that placement is proven.
    for (let c = 0; c < 81; c++) {
      if (state.values[c]! !== 0) continue;
      const v = first.values[c]!;
      if (v === 0 || v !== second.values[c]!) continue;
      place(geo, state, c, v);
      return {
        technique: 'FORCING_CHAIN',
        placements: 1,
        eliminations: 0,
        inferenceLinks: links,
        branchDepth: 1,
        notes: `cells:${c},${roots} d:${v} rule:forcing links:${links} depth:1 nodes:${nodes}`,
      };
    }

    // Both arms rule the same candidate out: that elimination is proven.
    let eliminations = 0;
    const removed: number[] = [];
    let digitMask = 0;
    for (let c = 0; c < 81; c++) {
      if (state.values[c]! !== 0) continue;
      const mask = ruledOutMask(state, first, c) & ruledOutMask(state, second, c);
      if (mask === 0) continue;
      const n = eliminate(state, c, mask);
      if (n > 0) {
        eliminations += n;
        removed.push(c);
        digitMask |= mask;
      }
    }
    if (eliminations === 0) continue;
    return {
      technique: 'FORCING_CHAIN',
      placements: 0,
      eliminations,
      inferenceLinks: links,
      branchDepth: 1,
      notes: `cells:${roots} d:${digitsOfMask(digitMask).join('')} elims:${removed.join(',')} rule:forcing links:${links} depth:1 nodes:${nodes}`,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Ultimate — uniqueness: UNIQUE_RECTANGLE
// ---------------------------------------------------------------------------

/** Band index for a row, stack index for a column — the same 3-3-3 grouping. */
const BAND_OF: readonly number[] = [0, 0, 0, 1, 1, 1, 2, 2, 2];

/**
 * UNIQUE_RECTANGLE — types 1, 2 and 4.
 *
 * Four cells at the corners of a rectangle, spanning exactly two rows, two
 * columns and two boxes, all four able to hold the same two digits {a,b}, is a
 * "deadly pattern": the two ways of placing a and b around it are both legal, so
 * a puzzle containing it would have two solutions. Since the puzzle has exactly
 * one (contract section 8 asserts it before rating), the pattern cannot complete
 * — and that is what each type spends:
 *
 *   type 1 — three corners are exactly {a,b}: the fourth cannot be a or b.
 *   type 2 — two corners are exactly {a,b} and the other two are {a,b,c}:
 *            c must land in one of those two, so c goes from every cell seeing
 *            both of them.
 *   type 4 — two corners are exactly {a,b} and, in a unit holding the other two,
 *            b has only those two homes: then a goes from both of them.
 *
 * Types 3, 5 and 6 and the BUG family are not implemented.
 *
 * Fixed scan order: row pair ascending, then column pair ascending, then the
 * digit pair ascending, then type 1, 2, 4.
 *
 * In Sudoku X (`geo.urBarredCorner` set) a rectangle with any corner on a
 * diagonal is skipped entirely: swapping the digit pair around such a
 * rectangle changes a diagonal's contents, so the "second arrangement is also
 * legal, hence two solutions" argument does not go through, and reasoning from
 * it could eliminate a true candidate.
 */
function tryUniqueRectangle(geo: RateGeometry, state: State): StepOutcome | null {
  const barred = geo.urBarredCorner;
  for (let r1 = 0; r1 < 8; r1++) {
    for (let r2 = r1 + 1; r2 < 9; r2++) {
      const sameBand = BAND_OF[r1]! === BAND_OF[r2]!;
      for (let c1 = 0; c1 < 8; c1++) {
        for (let c2 = c1 + 1; c2 < 9; c2++) {
          // Exactly two boxes: same band or same stack, never both and never neither.
          if (sameBand === (BAND_OF[c1]! === BAND_OF[c2]!)) continue;

          const corners = [r1 * 9 + c1, r1 * 9 + c2, r2 * 9 + c1, r2 * 9 + c2];
          if (barred !== null && corners.some((c) => barred[c]!)) continue;
          let common = ALL_DIGITS_MASK;
          let empty = true;
          for (const c of corners) {
            if (state.values[c]! !== 0) {
              empty = false;
              break;
            }
            common &= state.cands[c]!;
          }
          if (!empty || popcount(common) < 2) continue;

          const found = uniqueRectangleOn(geo, state, corners, common);
          if (found) return found;
        }
      }
    }
  }
  return null;
}

function uniqueRectangleOn(
  geo: RateGeometry,
  state: State,
  corners: readonly number[],
  common: number,
): StepOutcome | null {
  // Candidate deadly pairs: a two-candidate corner whose pair every corner holds.
  const pairMasks = new Set<number>();
  for (const c of corners) {
    const m = state.cands[c]!;
    if (popcount(m) === 2 && (m & common) === m) pairMasks.add(m);
  }

  for (const pair of Array.from(pairMasks).sort((a, b) => a - b)) {
    const floor = corners.filter((c) => state.cands[c]! === pair);
    const roof = corners.filter((c) => state.cands[c]! !== pair);
    // Four bare corners would mean two solutions; the caller has already
    // asserted there is one, so such a board is broken rather than solvable.
    if (floor.length === 4) continue;

    if (floor.length === 3) {
      const odd = roof[0]!;
      const { eliminations, removed } = eliminateFrom(state, [odd], pair);
      if (eliminations === 0) continue;
      return {
        technique: 'UNIQUE_RECTANGLE',
        placements: 0,
        eliminations,
        notes: `cells:${corners.join(',')} d:${digitsOfMask(pair).join('')} elims:${removed.join(',')} rule:ur1`,
      };
    }

    if (floor.length !== 2) continue;
    const [x, y] = roof as [number, number];

    // Type 2: both roof corners are the pair plus the SAME single extra digit.
    const xm = state.cands[x]!;
    const ym = state.cands[y]!;
    if (xm === ym && popcount(xm) === 3) {
      const extra = xm & ~pair;
      const targets = cellsSeeingAll(geo, state, [x, y], extra, corners);
      const { eliminations, removed } = eliminateFrom(state, targets, extra);
      if (eliminations > 0) {
        return {
          technique: 'UNIQUE_RECTANGLE',
          placements: 0,
          eliminations,
          notes: `cells:${corners.join(',')} d:${digitOfBit(extra)} elims:${removed.join(',')} rule:ur2`,
        };
      }
    }

    // Type 4: in a unit holding both roof corners, one pair digit has only those
    // two homes — then the OTHER pair digit cannot sit in either of them.
    for (const unit of geo.units) {
      if (!unit.cells.includes(x) || !unit.cells.includes(y)) continue;
      for (const strong of digitsOfMask(pair)) {
        const homes = conjugatePairIn(state, unit.cells, strong);
        if (homes === null) continue;
        if (!((homes[0] === x && homes[1] === y) || (homes[0] === y && homes[1] === x))) continue;
        const elimMask = pair & ~(1 << (strong - 1));
        const { eliminations, removed } = eliminateFrom(state, [x, y], elimMask);
        if (eliminations === 0) continue;
        return {
          technique: 'UNIQUE_RECTANGLE',
          placements: 0,
          eliminations,
          notes: `cells:${corners.join(',')} d:${digitOfBit(elimMask)} elims:${removed.join(',')} rule:ur4`,
        };
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Fixed priority pipeline (contract section 7)
// ---------------------------------------------------------------------------

type PipelineEntry = {
  technique: RatingTechniqueId;
  run: (geo: RateGeometry, state: State) => StepOutcome | null;
};

/**
 * The fixed priority order (contract section 7 as amended by v1.1). The solver
 * tries these top to bottom and applies the first one that fires.
 *
 * Grouped by tier, cheapest tier first, because that is what section 6's tier
 * definitions imply: a puzzle should be rated by the cheapest technique that can
 * actually finish it, and a technique's tier is exactly the claim "this is how
 * expensive it is". Within a tier the relative order is unchanged from v1.0 —
 * singles, then subsets, then box-line, then fish, then wings, then chains, then
 * uniqueness.
 *
 * Two entries moved relative to the v1.0 literal order, and only these two:
 * SIMPLE_COLORING (Advanced) now precedes NAKED_QUAD/HIDDEN_QUAD (Expert), and
 * FORCING_CHAIN (Fiendish) now precedes AIC (Ultimate). See the file header.
 */
const PIPELINE: readonly PipelineEntry[] = [
  // Novice — singles
  { technique: 'FULL_HOUSE', run: tryFullHouse },
  { technique: 'NAKED_SINGLE', run: tryNakedSingle },
  { technique: 'HIDDEN_SINGLE', run: tryHiddenSingle },
  // Skilled — pairs and box-line
  { technique: 'NAKED_PAIR', run: (g, s) => tryNakedSubset(g, s, 2, 'NAKED_PAIR') },
  { technique: 'HIDDEN_PAIR', run: (g, s) => tryHiddenSubset(g, s, 2, 'HIDDEN_PAIR') },
  { technique: 'POINTING_PAIR_TRIPLE', run: tryPointing },
  { technique: 'CLAIMING_BOX_LINE', run: tryClaiming },
  // Advanced — triples, then simple colouring
  { technique: 'NAKED_TRIPLE', run: (g, s) => tryNakedSubset(g, s, 3, 'NAKED_TRIPLE') },
  { technique: 'HIDDEN_TRIPLE', run: (g, s) => tryHiddenSubset(g, s, 3, 'HIDDEN_TRIPLE') },
  { technique: 'SIMPLE_COLORING', run: trySimpleColoring },
  // Expert — quads, then fish. (MULTI_COLORING is not implemented. Fish are
  // row/col-only in every geometry — see `tryFish`.)
  { technique: 'NAKED_QUAD', run: (g, s) => tryNakedSubset(g, s, 4, 'NAKED_QUAD') },
  { technique: 'HIDDEN_QUAD', run: (g, s) => tryHiddenSubset(g, s, 4, 'HIDDEN_QUAD') },
  { technique: 'X_WING', run: (_g, s) => tryFish(s, 2, 'X_WING') },
  { technique: 'SWORDFISH', run: (_g, s) => tryFish(s, 3, 'SWORDFISH') },
  // Fiendish — wings, then forcing chains
  { technique: 'XY_WING', run: tryXYWing },
  { technique: 'XYZ_WING', run: tryXYZWing },
  { technique: 'W_WING', run: tryWWing },
  { technique: 'FORCING_CHAIN', run: tryForcingChain },
  // Ultimate — Classic almost locked sets, AIC, then uniqueness. (NISHIO, JELLYFISH and BUG_PLUS_ONE are
  // not implemented; NISHIO deliberately so — see `contract.ts`.)
  { technique: 'ALS_XZ', run: tryAlsXz },
  { technique: 'AIC', run: tryAic },
  { technique: 'UNIQUE_RECTANGLE', run: tryUniqueRectangle },
];

/**
 * The techniques the ladder attempts, in the exact order it attempts them.
 *
 * Exported so the ordering invariant can be asserted from a test rather than
 * trusted: no technique may be attempted before a technique belonging to a
 * cheaper tier. That invariant was violated in v1.0 and is what contract v1.1
 * fixes, so it is encoded rather than left to review.
 */
export const PIPELINE_TECHNIQUE_ORDER: readonly RatingTechniqueId[] = PIPELINE.map(
  (entry) => entry.technique,
);

/**
 * The pipeline truncated to each tier: only techniques that tier is allowed to
 * use (contract 6.1-6.6). Used by `RateOptions.maxTier`.
 *
 * Because `PIPELINE` is now ordered cheapest-tier-first, this filter always
 * yields a true PREFIX of it. That is what makes truncation safe: everything the
 * filter drops sits strictly after everything it keeps, so it is only ever
 * reached once everything before it has already failed. A capped rating and an
 * uncapped one are therefore identical for any puzzle the tier can solve, and
 * the only thing truncation changes is the cost of discovering that a puzzle is
 * too hard — which is most of what puzzle generation does.
 *
 * Under the v1.0 order this was NOT a prefix (quads sat between the triples and
 * simple colouring; AIC sat before forcing chains), and the identity above did
 * not actually hold — a Fiendish-capped run could finish by forcing chain and
 * report Fiendish where the uncapped run finished by AIC and reported Ultimate.
 */
const PIPELINE_UP_TO_TIER: Readonly<Record<Difficulty, readonly PipelineEntry[]>> = (() => {
  const out = {} as Record<Difficulty, readonly PipelineEntry[]>;
  for (const tier of TIER_ORDER) {
    out[tier] = PIPELINE.filter((e) => tierRank(TIER_OF_TECHNIQUE[e.technique]) <= tierRank(tier));
  }
  return out;
})();

/** Honest floor for a solver that stalled having only tried techniques up to `tier`. */
function stallFloorForTier(tier: Difficulty | undefined): Difficulty {
  if (tier === undefined) return STALL_TIER_FLOOR;
  const above = TIER_ORDER[tierRank(tier) + 1];
  return above ?? TIER_ORDER[TIER_ORDER.length - 1]!;
}

const SINGLES_RANK_MAX = techniqueRank('HIDDEN_SINGLE');

/** What one technique did to a board, when run on its own. */
export type SingleTechniqueStep = {
  technique: RatingTechniqueId;
  placements: number;
  eliminations: number;
  inference_links: number;
  branch_depth: number;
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
 *
 * `variant` selects the board geometry — `'sudoku-x'` runs the technique with
 * the diagonal units and peers. Defaults to classic, so existing callers are
 * untouched.
 */
export function applySingleTechnique(
  technique: RatingTechniqueId,
  gridIn: ReadonlyArray<number>,
  variant: RateVariant = 'classic',
): SingleTechniqueStep | null {
  assertGrid(gridIn);
  const geo = geometryOf(variant);
  const entry = PIPELINE.find((p) => p.technique === technique);
  if (entry === undefined) return null;

  const state = initState(geo, gridIn);
  if (state === null) return null;

  const candidatesBefore = Array.from(state.cands);
  const outcome = entry.run(geo, state);
  if (outcome === null) return null;

  return {
    technique: outcome.technique,
    placements: outcome.placements,
    eliminations: outcome.eliminations,
    inference_links: outcome.inferenceLinks ?? 0,
    branch_depth: outcome.branchDepth ?? 0,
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
   * Only attempt techniques this tier is allowed to use. A puzzle needing
   * anything harder then stops with `reason: 'beyond_implemented_techniques'`
   * and `tierFloor` set to the tier above `maxTier`, instead of being solved by
   * a technique the caller does not care about.
   *
   * This is a cost control, not a rating change: for any puzzle the tier can
   * actually solve, the log, tier and metrics are identical with and without it.
   * That holds because the pipeline is ordered cheapest-tier-first, so the
   * truncation is a prefix and the discarded tail is only ever reached after the
   * head has already failed. Generation uses it because most of its work is
   * discovering that a candidate is too hard, and it need not learn HOW too
   * hard.
   */
  maxTier?: Difficulty;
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
 * Rates a CLASSIC puzzle by the highest technique a deterministic,
 * non-searching solver needs to finish it (contract sections 7 and 8).
 */
export function rate(gridIn: ReadonlyArray<number>, opts?: RateOptions): RateResult {
  return rateWith(CLASSIC_GEOMETRY, gridIn, opts);
}

/**
 * Rates a SUDOKU X puzzle: the same fixed pipeline run over 29 units (rows,
 * columns, boxes and both diagonals) and diagonal-aware peers, with uniqueness
 * checked under Sudoku X rules. Which techniques reason through the diagonals
 * — and that fish do not, and unique rectangles bar diagonal corners — is
 * documented on `geometry.ts`; that table is what "technique-rated" means for
 * the variant. Tiers carry the classic names, but no claim is made that an X
 * tier is calibrated against the classic tier of the same name.
 */
export function rateX(gridIn: ReadonlyArray<number>, opts?: RateOptions): RateResult {
  return rateWith(SUDOKU_X_GEOMETRY, gridIn, opts);
}

/**
 * Rates a WINDOKU (hyper Sudoku) puzzle: the same fixed pipeline run over 31
 * units (rows, columns, boxes and the four extra 3x3 windows) and
 * window-aware peers, with uniqueness checked under Windoku rules. Which
 * techniques reason through the windows — and that fish stay row/col, that
 * row/col<->window intersections are not implemented, and that unique
 * rectangles bar window corners — is documented on `geometry.ts`; that table
 * is what "technique-rated" means for the variant. Tiers carry the classic
 * names, but no claim is made that a Windoku tier is calibrated against the
 * classic tier of the same name.
 */
export function rateW(gridIn: ReadonlyArray<number>, opts?: RateOptions): RateResult {
  return rateWith(WINDOKU_GEOMETRY, gridIn, opts);
}

function rateWith(geo: RateGeometry, gridIn: ReadonlyArray<number>, opts?: RateOptions): RateResult {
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

  const state = initState(geo, gridIn);
  if (state === null) {
    return fail('invalid_givens', gridIn as Grid, [], emptyMetrics(), 'novice', null);
  }

  if (opts?.checkUniqueness !== false && geo.countSolutionsUpTo2(gridIn) !== 1) {
    return fail('not_unique', gridIn as Grid, [], emptyMetrics(), 'novice', null);
  }

  const pipeline = opts?.maxTier === undefined ? PIPELINE : PIPELINE_UP_TO_TIER[opts.maxTier];
  const stallFloor = stallFloorForTier(opts?.maxTier);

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
    for (const entry of pipeline) {
      outcome = entry.run(geo, state);
      if (outcome) break;
    }

    if (!outcome) {
      return fail(
        'beyond_implemented_techniques',
        gridOf(state),
        log,
        finishMetrics(log, placements, eliminations, densitySum, densitySamples, stallRuns),
        stallFloor,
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
      // Only FORCING_CHAIN assumes anything, and it makes exactly one binary
      // split, so this is 1 there and 0 everywhere else.
      branch_depth: outcome.branchDepth ?? 0,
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
    return fail('beyond_implemented_techniques', gridOf(state), log, metrics, stallFloor, highestOf(log));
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
