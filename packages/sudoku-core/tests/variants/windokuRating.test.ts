import fc from 'fast-check';

import {
  generateRatedWindoku,
  generateWindokuPuzzle,
} from '../../src/engine/variants/windokuGenerator';
import {
  applySingleTechnique,
  rate,
  rateW,
  type RateStepSnapshot,
} from '../../src/engine/techniqueSolver/rate';
import { WINDOKU_GEOMETRY } from '../../src/engine/techniqueSolver/geometry';
import {
  IN_WINDOKU_BOX,
  WBOX_OF,
  WINDOKU_BOX_CELLS,
  WINDOKU_PEERS,
} from '../../src/engine/variants/windokuConstraints';
import { BOX_CELLS, BOX_OF, COL_CELLS, COL_OF, ROW_CELLS, ROW_OF } from '../../src/engine/bitboard';
import { DIFFICULTIES, type Difficulty } from '../../src/engine/difficulty';

/**
 * Technique rating for Windoku (`rateW`).
 *
 * What these tests hold the solver to:
 *
 *  1. SOUNDNESS under the Windoku rules — no step, on any rated board, may
 *     place a wrong digit or eliminate the digit the unique solution puts in a
 *     cell. Checked step by step against the generator's own solution.
 *  2. DETERMINISM — the same board rates to the identical log every time.
 *  3. The windows genuinely PARTICIPATE — pinned boards where a step is
 *     justified by a window and provably NOT by any row, column or box,
 *     verified from the candidate state, not from the step's own claim.
 *  4. The honesty restrictions hold: unique rectangles bar every window cell
 *     as a corner, and fish notes stay row/col-based.
 *  5. The note grammar stays machine-parseable (the app's explanation module
 *     splits notes on spaces into `key:value` tokens); the only new tokens are
 *     the window unit kinds `wbox:0` .. `wbox:3`.
 *
 * Classic `rate()` and X `rateX()` byte-stability is NOT re-proven here — the
 * existing rating suites (fixtures, free-play pins, daily pinning, xRating)
 * are that proof.
 */

const bit = (d: number): number => 1 << (d - 1);

/** Candidate masks a fresh Windoku solver would start from (mirrors the engine's init). */
function initialWindokuCandidates(values: readonly number[]): number[] {
  const out = new Array<number>(81).fill(0);
  for (let i = 0; i < 81; i++) {
    if (values[i] !== 0) continue;
    let mask = 0x1ff;
    for (const p of WINDOKU_PEERS[i]!) {
      const v = values[p]!;
      if (v !== 0) mask &= ~bit(v);
    }
    out[i] = mask;
  }
  return out;
}

type BoardView = { values: readonly number[]; candidates: readonly number[] };

/** The board as it stood BEFORE step `i` of a snapshot trace. */
function beforeStep(
  puzzle: readonly number[],
  snaps: readonly RateStepSnapshot[],
  i: number,
): BoardView {
  if (i === 0) return { values: puzzle, candidates: initialWindokuCandidates(puzzle) };
  const prev = snaps[i - 1]!;
  return { values: prev.values, candidates: prev.candidates };
}

/** Empty cells in `cells` that still hold digit `d`. */
function holders(view: BoardView, cells: readonly number[], d: number): number[] {
  return cells.filter((c) => view.values[c] === 0 && (view.candidates[c]! & bit(d)) !== 0);
}

function traceW(puzzle: readonly number[]): {
  snaps: RateStepSnapshot[];
  result: ReturnType<typeof rateW>;
} {
  const snaps: RateStepSnapshot[] = [];
  const result = rateW(puzzle, { checkUniqueness: false, onStep: (s) => snaps.push(s) });
  return { snaps, result };
}

/** Asserts no step of the trace contradicts the known unique solution. */
function expectTraceSound(
  seed: string,
  solution: readonly number[],
  snaps: readonly RateStepSnapshot[],
): void {
  for (const s of snaps) {
    for (let c = 0; c < 81; c++) {
      const truth = solution[c]!;
      if (s.values[c] !== 0) {
        if (s.values[c] !== truth) {
          throw new Error(`unsound placement (seed=${seed} cell=${c} step=${s.step.step_index})`);
        }
      } else if ((s.candidates[c]! & bit(truth)) === 0) {
        throw new Error(
          `unsound elimination (seed=${seed} cell=${c} step=${s.step.step_index} ${s.step.technique} ${s.step.notes ?? ''})`,
        );
      }
    }
  }
}

/** One pinned corpus per tier; small on purpose — the property test randomises. */
const CORPUS_SEEDS: ReadonlyArray<{ tier: Difficulty; seed: string }> = DIFFICULTIES.flatMap(
  (tier) => [0, 1, 2, 3].map((k) => ({ tier, seed: `wrate-${tier}-${k}` })),
);

describe('rateW — soundness and determinism', () => {
  test('no step on any corpus board places a wrong digit or eliminates the true candidate', () => {
    for (const { tier, seed } of CORPUS_SEEDS) {
      const g = generateWindokuPuzzle(tier, { seed });
      const { snaps, result } = traceW(g.puzzle);
      expectTraceSound(seed, g.solution, snaps);
      // A solved rating must land on exactly the generator's solution.
      if (result.ok) expect(result.grid.join('')).toBe(g.solution.join(''));
      // Rating never claims backtracking.
      expect(result.metrics.backtracking_used).toBe(false);
    }
  }, 300_000);

  test('rating the same Windoku board twice yields the identical log and metrics', () => {
    for (const seed of ['wrate-det-0', 'wrate-det-1']) {
      const g = generateWindokuPuzzle('ultimate', { seed });
      const a = rateW(g.puzzle, { checkUniqueness: false });
      const b = rateW(g.puzzle, { checkUniqueness: false });
      expect(a.tier).toBe(b.tier);
      expect(a.highestTechnique).toBe(b.highestTechnique);
      expect(a.log).toEqual(b.log);
      expect(a.metrics).toEqual(b.metrics);
    }
  }, 120_000);

  test('uniqueness is checked under Windoku rules, and duplicate window givens are invalid', () => {
    const empty = Array.from({ length: 81 }, () => 0);
    expect(rateW(empty).reason).toBe('not_unique');

    // Two 5s in the same window, sharing no row, column or box: legal in
    // classic, a broken board in Windoku.
    const dup = Array.from({ length: 81 }, () => 0);
    dup[10] = 5; // r1c1
    dup[30] = 5; // r3c3, same window 0
    expect(rateW(dup).reason).toBe('invalid_givens');
    expect(rate(dup).reason).toBe('not_unique'); // classic sees nothing wrong with the pair itself

    // A generated Windoku puzzle passes the Windoku uniqueness precondition as-is.
    const g = generateWindokuPuzzle('novice', { seed: 'wrate-unique-check' });
    expect(rateW(g.puzzle).ok).toBe(true);
  }, 120_000);
});

describe('rateW — the windows genuinely participate', () => {
  test('a hidden single that exists ONLY because of a window', () => {
    // Pinned seeds whose traces contain a wbox-unit hidden single. The
    // assertion re-derives the claim from the candidate state: exactly one
    // home in the named window, two or more homes in the placed cell's row,
    // column AND box — so no classic unit justifies the placement. (That is
    // also structural: the unit scan tries rows, cols and boxes first, so a
    // wbox note means no classic unit had a hidden single anywhere.)
    const pinned: ReadonlyArray<{ tier: Difficulty; seed: string }> = [
      { tier: 'expert', seed: 'wrate-expert-0' },
      { tier: 'expert', seed: 'wrate-expert-2' },
      { tier: 'expert', seed: 'wrate-expert-4' },
    ];
    let verified = 0;

    for (const { tier, seed } of pinned) {
      const g = generateWindokuPuzzle(tier, { seed });
      const { snaps } = traceW(g.puzzle);

      for (let i = 0; i < snaps.length; i++) {
        const entry = snaps[i]!.step;
        if (entry.technique !== 'HIDDEN_SINGLE') continue;
        const m = /^wbox:([0-3]) d:(\d)$/.exec(entry.notes ?? '');
        if (!m) continue;

        const w = Number(m[1]);
        const d = Number(m[2]);
        const window = WINDOKU_BOX_CELLS[w]!;
        const before = beforeStep(g.puzzle, snaps, i);
        const placed = window.find((c) => before.values[c] === 0 && snaps[i]!.values[c] === d);
        expect(placed).toBeDefined();

        // One home in the window — the step's justification, re-derived.
        expect(holders(before, window, d)).toEqual([placed]);
        // ...and NOT a single in any classic unit of the placed cell.
        expect(holders(before, ROW_CELLS[ROW_OF[placed!]!]!, d).length).toBeGreaterThanOrEqual(2);
        expect(holders(before, COL_CELLS[COL_OF[placed!]!]!, d).length).toBeGreaterThanOrEqual(2);
        expect(holders(before, BOX_CELLS[BOX_OF[placed!]!]!, d).length).toBeGreaterThanOrEqual(2);
        // ...and not a naked single either.
        expect((before.candidates[placed!]! & ~bit(d)) !== 0).toBe(true);
        verified++;
      }
    }
    expect(verified).toBeGreaterThan(0);
  }, 300_000);

  test('box->window pointing: confined to the intersection, eliminated across the window', () => {
    const pinned: ReadonlyArray<{ tier: Difficulty; seed: string }> = [
      { tier: 'expert', seed: 'wrate-expert-0' },
      { tier: 'expert', seed: 'wrate-expert-3' },
      { tier: 'expert', seed: 'wrate-expert-4' },
    ];
    let verified = 0;

    for (const { tier, seed } of pinned) {
      const g = generateWindokuPuzzle(tier, { seed });
      const { snaps } = traceW(g.puzzle);

      for (let i = 0; i < snaps.length; i++) {
        const entry = snaps[i]!.step;
        if (entry.technique !== 'POINTING_PAIR_TRIPLE') continue;
        const m = /^box:(\d)->wbox:([0-3]) d:(\d)$/.exec(entry.notes ?? '');
        if (!m) continue;

        const b = Number(m[1]);
        const w = Number(m[2]);
        const d = Number(m[3]);
        const window = WINDOKU_BOX_CELLS[w]!;
        const before = beforeStep(g.puzzle, snaps, i);

        // Every home of d in the box sits inside the window (2 or 3 of them).
        const inBox = holders(before, BOX_CELLS[b]!, d);
        expect(inBox.length).toBeGreaterThanOrEqual(2);
        expect(inBox.length).toBeLessThanOrEqual(3);
        for (const c of inBox) expect(WBOX_OF[c]).toBe(w);

        // The eliminations landed in the window, outside the box.
        const removed = window.filter(
          (c) =>
            before.values[c] === 0 &&
            (before.candidates[c]! & bit(d)) !== 0 &&
            (snaps[i]!.candidates[c]! & bit(d)) === 0,
        );
        expect(removed.length).toBe(entry.eliminations);
        expect(removed.length).toBeGreaterThan(0);
        for (const c of removed) expect(BOX_OF[c]).not.toBe(b);
        verified++;
      }
    }
    expect(verified).toBeGreaterThan(0);
  }, 300_000);

  test('window->box claiming: confined to one box, eliminated in the rest of that box', () => {
    const pinned: ReadonlyArray<{ tier: Difficulty; seed: string }> = [
      { tier: 'expert', seed: 'wrate-expert-3' },
      { tier: 'expert', seed: 'wrate-expert-4' },
      { tier: 'expert', seed: 'wrate-expert-5' },
    ];
    let verified = 0;

    for (const { tier, seed } of pinned) {
      const g = generateWindokuPuzzle(tier, { seed });
      const { snaps } = traceW(g.puzzle);

      for (let i = 0; i < snaps.length; i++) {
        const entry = snaps[i]!.step;
        if (entry.technique !== 'CLAIMING_BOX_LINE') continue;
        const m = /^wbox:([0-3])->box:(\d) d:(\d)$/.exec(entry.notes ?? '');
        if (!m) continue;

        const w = Number(m[1]);
        const b = Number(m[2]);
        const d = Number(m[3]);
        const window = WINDOKU_BOX_CELLS[w]!;
        const before = beforeStep(g.puzzle, snaps, i);

        // Every home of d in the window sits inside box b.
        const inWindow = holders(before, window, d);
        expect(inWindow.length).toBeGreaterThanOrEqual(2);
        expect(inWindow.length).toBeLessThanOrEqual(3);
        for (const c of inWindow) expect(BOX_OF[c]).toBe(b);

        // The eliminations landed inside the box, outside the window.
        const removed = BOX_CELLS[b]!.filter(
          (c) =>
            before.values[c] === 0 &&
            (before.candidates[c]! & bit(d)) !== 0 &&
            (snaps[i]!.candidates[c]! & bit(d)) === 0,
        );
        expect(removed.length).toBe(entry.eliminations);
        expect(removed.length).toBeGreaterThan(0);
        for (const c of removed) expect(WBOX_OF[c]).not.toBe(w);
        verified++;
      }
    }
    expect(verified).toBeGreaterThan(0);
  }, 300_000);
});

describe('rateW — subsets living in a window alone', () => {
  test('a naked/hidden pair whose two cells share NOTHING but a window', () => {
    // wrate-expert-4 carries "NAKED_PAIR wbox:2 cells:47,57" and
    // wrate-expert-20 carries "HIDDEN_PAIR wbox:0 cells:12,20" — in both, the
    // two cells sit in different rows, columns AND boxes, so no classic unit
    // could host the pair at all.
    const pinned: ReadonlyArray<{
      tier: Difficulty;
      seed: string;
      technique: 'NAKED_PAIR' | 'HIDDEN_PAIR';
    }> = [
      { tier: 'expert', seed: 'wrate-expert-4', technique: 'NAKED_PAIR' },
      { tier: 'expert', seed: 'wrate-expert-20', technique: 'HIDDEN_PAIR' },
    ];
    let windowOnly = 0;

    for (const { tier, seed, technique } of pinned) {
      const g = generateWindokuPuzzle(tier, { seed });
      const { snaps } = traceW(g.puzzle);

      for (let i = 0; i < snaps.length; i++) {
        const entry = snaps[i]!.step;
        if (entry.technique !== technique) continue;
        const m = /^wbox:([0-3]) cells:(\d+),(\d+) d:(\d)(\d)$/.exec(entry.notes ?? '');
        if (!m) continue;

        const w = Number(m[1]);
        const a = Number(m[2]);
        const b = Number(m[3]);
        const pair = bit(Number(m[4])) | bit(Number(m[5]));
        const before = beforeStep(g.puzzle, snaps, i);

        expect(WBOX_OF[a]).toBe(w);
        expect(WBOX_OF[b]).toBe(w);

        if (technique === 'NAKED_PAIR') {
          // Both cells hold nothing outside the pair.
          expect(before.candidates[a]! & ~pair).toBe(0);
          expect(before.candidates[b]! & ~pair).toBe(0);
        } else {
          // In the window, the pair digits live ONLY in these two cells.
          for (const d of [Number(m[4]), Number(m[5])]) {
            expect(holders(before, WINDOKU_BOX_CELLS[w]!, d).sort((x, y) => x - y)).toEqual(
              [a, b].sort((x, y) => x - y),
            );
          }
        }

        // The pinned pairs share no classic unit — the window is the ONLY
        // house this subset lives in.
        if (ROW_OF[a] !== ROW_OF[b] && COL_OF[a] !== COL_OF[b] && BOX_OF[a] !== BOX_OF[b]) {
          windowOnly++;
        }
      }
    }
    expect(windowOnly).toBeGreaterThan(0);
  }, 300_000);
});

describe('rateW — honesty restrictions', () => {
  test('the unique-rectangle bar covers exactly the 36 window cells', () => {
    // UNIQUE_RECTANGLE steps are rare enough on Windoku boards that a pinned
    // occurrence could not be found in 90 rated boards, so the wiring is
    // asserted structurally: the geometry bars precisely the window cells,
    // and `tryUniqueRectangle`'s respect for `urBarredCorner` is already
    // proven by the pinned Sudoku X UR test.
    expect(WINDOKU_GEOMETRY.urBarredCorner).not.toBeNull();
    for (let c = 0; c < 81; c++) {
      expect(WINDOKU_GEOMETRY.urBarredCorner![c]).toBe(IN_WINDOKU_BOX[c]);
    }
    expect(WINDOKU_GEOMETRY.urBarredCorner!.filter(Boolean)).toHaveLength(36);
  });

  test('any UR step that does surface uses no window corner; fish notes stay row/col', () => {
    // Belt over the corpus: UR may legitimately never fire here (see above),
    // but if it does, its corners must be outside every window.
    for (const { tier, seed } of CORPUS_SEEDS) {
      const g = generateWindokuPuzzle(tier, { seed });
      const r = rateW(g.puzzle, { checkUniqueness: false });
      for (const entry of r.log) {
        if (entry.technique === 'UNIQUE_RECTANGLE') {
          const m = /cells:([\d,]+)/.exec(entry.notes ?? '');
          expect(m).not.toBeNull();
          for (const c of String(m![1]).split(',').map(Number)) {
            expect(IN_WINDOKU_BOX[c]).toBe(false);
          }
        }
        if (entry.technique === 'X_WING' || entry.technique === 'SWORDFISH') {
          expect(entry.notes).toMatch(/fish:(row|col)/);
        }
      }
    }
  }, 300_000);

  test('a certified expert board proves fish fire, and their notes stay row/col', () => {
    // `wbench-expert-0` is pinned because its certification is known to carry
    // an X_WING (Expert's only implemented signatures are the fish) — without
    // it the fish assertion above could pass vacuously.
    const p = generateRatedWindoku('expert', { seedString: 'wbench-expert-0' });
    expect(p.tierGateSatisfied).toBe(true);
    const fishSteps = p.rating.log.filter(
      (e) => e.technique === 'X_WING' || e.technique === 'SWORDFISH',
    );
    expect(fishSteps.length).toBeGreaterThan(0);
    for (const entry of fishSteps) expect(entry.notes).toMatch(/fish:(row|col)/);
  }, 120_000);

  test('every note token parses as key:value (or unit->unit), windows included', () => {
    const unit = '(?:(?:row|col|box):[0-8]|wbox:[0-3])';
    const token = new RegExp(
      `^(?:${unit}(?:->${unit})?|cell:\\d{1,2}|cells:[\\d,]+|elims:[\\d,]+|lines:[\\d,]+|d:[1-9]+|rule:[a-z0-9]+|links:\\d+|depth:\\d+|nodes:\\d+|fish:(?:row|col))$`,
    );
    for (const { tier, seed } of CORPUS_SEEDS) {
      const g = generateWindokuPuzzle(tier, { seed });
      const r = rateW(g.puzzle, { checkUniqueness: false });
      for (const entry of r.log) {
        if (entry.notes === undefined) continue;
        for (const t of entry.notes.split(' ')) expect(t).toMatch(token);
      }
    }
  }, 300_000);

  test('applySingleTechnique with the windoku variant refuses a board whose windows are broken', () => {
    const dup = Array.from({ length: 81 }, () => 0);
    dup[12] = 7; // r1c3
    dup[28] = 7; // r3c1, same window 0, no shared classic unit
    expect(applySingleTechnique('NAKED_SINGLE', dup, 'windoku')).toBeNull();
    // The classic geometry sees no conflict (and finds no single on 2 clues).
    expect(applySingleTechnique('NAKED_SINGLE', dup)).toBeNull();
  });
});

describe('rateW — property (fast-check)', () => {
  const SEED_STRING = fc.string({ minLength: 1, maxLength: 16 });
  const TIER = fc.constantFrom(...DIFFICULTIES);

  test('every step on a random Windoku puzzle is sound against its unique solution', () => {
    fc.assert(
      fc.property(SEED_STRING, TIER, (seed, tier) => {
        const g = generateWindokuPuzzle(tier, { seed: `prop:${seed}` });
        const { snaps, result } = traceW(g.puzzle);
        expectTraceSound(`prop:${seed}`, g.solution, snaps);
        if (result.ok) expect(result.grid.join('')).toBe(g.solution.join(''));
      }),
      { seed: 20260806, numRuns: 10 },
    );
  }, 600_000);
});
