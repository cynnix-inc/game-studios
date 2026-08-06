import fc from 'fast-check';

import { generateXPuzzle } from '../src/engine/variants/xGenerator';
import {
  applySingleTechnique,
  rate,
  rateX,
  type RateStepSnapshot,
} from '../src/engine/techniqueSolver/rate';
import {
  ANTI_DIAGONAL_CELLS,
  MAIN_DIAGONAL_CELLS,
  ON_ANTI_DIAGONAL,
  ON_MAIN_DIAGONAL,
  X_PEERS,
} from '../src/engine/variants/xConstraints';
import { BOX_CELLS, BOX_OF, COL_CELLS, COL_OF, ROW_CELLS, ROW_OF } from '../src/engine/bitboard';
import { DIFFICULTIES, type Difficulty } from '../src/engine/difficulty';

/**
 * Technique rating for Sudoku X (`rateX`).
 *
 * What these tests hold the solver to:
 *
 *  1. SOUNDNESS under the X rules — no step, on any rated board, may place a
 *     wrong digit or eliminate the digit the unique solution puts in a cell.
 *     Checked step by step against the generator's own solution.
 *  2. DETERMINISM — the same board rates to the identical log every time.
 *  3. The diagonals genuinely PARTICIPATE — pinned boards where a step is
 *     justified by a diagonal and provably NOT by any row, column or box,
 *     verified from the candidate state, not from the step's own claim.
 *  4. The two honesty restrictions hold: unique rectangles never use a
 *     diagonal corner, and fish notes stay row/col-based.
 *  5. The note grammar stays machine-parseable (the app's explanation module
 *     splits notes on spaces into `key:value` tokens); the only new tokens are
 *     the diagonal unit kinds `dmain:0` / `danti:0`.
 *
 * Classic `rate()` byte-stability is NOT re-proven here — the existing rating
 * suite (fixtures, free-play pins, daily pinning) is that proof.
 */

const bit = (d: number): number => 1 << (d - 1);

/** Candidate masks a fresh X solver would start from (mirrors the engine's init). */
function initialXCandidates(values: readonly number[]): number[] {
  const out = new Array<number>(81).fill(0);
  for (let i = 0; i < 81; i++) {
    if (values[i] !== 0) continue;
    let mask = 0x1ff;
    for (const p of X_PEERS[i]!) {
      const v = values[p]!;
      if (v !== 0) mask &= ~bit(v);
    }
    out[i] = mask;
  }
  return out;
}

type BoardView = { values: readonly number[]; candidates: readonly number[] };

/** The board as it stood BEFORE step `i` of a snapshot trace. */
function beforeStep(puzzle: readonly number[], snaps: readonly RateStepSnapshot[], i: number): BoardView {
  if (i === 0) return { values: puzzle, candidates: initialXCandidates(puzzle) };
  const prev = snaps[i - 1]!;
  return { values: prev.values, candidates: prev.candidates };
}

/** Empty cells in `cells` that still hold digit `d`. */
function holders(view: BoardView, cells: readonly number[], d: number): number[] {
  return cells.filter((c) => view.values[c] === 0 && (view.candidates[c]! & bit(d)) !== 0);
}

function traceX(puzzle: readonly number[]): { snaps: RateStepSnapshot[]; result: ReturnType<typeof rateX> } {
  const snaps: RateStepSnapshot[] = [];
  const result = rateX(puzzle, { checkUniqueness: false, onStep: (s) => snaps.push(s) });
  return { snaps, result };
}

/** Asserts no step of the trace contradicts the known unique solution. */
function expectTraceSound(seed: string, solution: readonly number[], snaps: readonly RateStepSnapshot[]): void {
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
  (tier) => [0, 1, 2, 3].map((k) => ({ tier, seed: `xrate-${tier}-${k}` })),
);

describe('rateX — soundness and determinism', () => {
  test('no step on any corpus board places a wrong digit or eliminates the true candidate', () => {
    for (const { tier, seed } of CORPUS_SEEDS) {
      const g = generateXPuzzle(tier, { seed });
      const { snaps, result } = traceX(g.puzzle);
      expectTraceSound(seed, g.solution, snaps);
      // A solved rating must land on exactly the generator's solution.
      if (result.ok) expect(result.grid.join('')).toBe(g.solution.join(''));
      // Rating never claims backtracking.
      expect(result.metrics.backtracking_used).toBe(false);
    }
  }, 300_000);

  test('rating the same X board twice yields the identical log and metrics', () => {
    for (const seed of ['xrate-det-0', 'xrate-det-1']) {
      const g = generateXPuzzle('ultimate', { seed });
      const a = rateX(g.puzzle, { checkUniqueness: false });
      const b = rateX(g.puzzle, { checkUniqueness: false });
      expect(a.tier).toBe(b.tier);
      expect(a.highestTechnique).toBe(b.highestTechnique);
      expect(a.log).toEqual(b.log);
      expect(a.metrics).toEqual(b.metrics);
    }
  }, 120_000);

  test('uniqueness is checked under X rules, and duplicate diagonal givens are invalid', () => {
    const empty = Array.from({ length: 81 }, () => 0);
    expect(rateX(empty).reason).toBe('not_unique');

    // Two 5s on the main diagonal, sharing no row, column or box: legal in
    // classic, a broken board in Sudoku X.
    const dup = Array.from({ length: 81 }, () => 0);
    dup[0] = 5; // r0c0
    dup[40] = 5; // r4c4, same "\" diagonal
    expect(rateX(dup).reason).toBe('invalid_givens');
    expect(rate(dup).reason).toBe('not_unique'); // classic sees nothing wrong with the pair itself

    // A generated X puzzle passes the X uniqueness precondition as-is.
    const g = generateXPuzzle('novice', { seed: 'xrate-unique-check' });
    expect(rateX(g.puzzle).ok).toBe(true);
  }, 120_000);
});

describe('rateX — the diagonals genuinely participate', () => {
  test('a hidden single that exists ONLY because of a diagonal', () => {
    // Pinned seeds whose traces contain a diagonal-unit hidden single. The
    // assertion re-derives the claim from the candidate state: exactly one
    // home on the named diagonal, two or more homes in the placed cell's row,
    // column AND box — so no classic unit justifies the placement.
    const pinned: ReadonlyArray<{ tier: Difficulty; seed: string }> = [
      { tier: 'expert', seed: 'xrate-expert-1' },
      { tier: 'expert', seed: 'xrate-expert-6' },
      { tier: 'fiendish', seed: 'xrate-fiendish-3' },
      { tier: 'ultimate', seed: 'xrate-ultimate-9' },
    ];
    let verified = 0;

    for (const { tier, seed } of pinned) {
      const g = generateXPuzzle(tier, { seed });
      const { snaps } = traceX(g.puzzle);

      for (let i = 0; i < snaps.length; i++) {
        const entry = snaps[i]!.step;
        if (entry.technique !== 'HIDDEN_SINGLE') continue;
        const m = /^(dmain|danti):0 d:(\d)$/.exec(entry.notes ?? '');
        if (!m) continue;

        const d = Number(m[2]);
        const diagonal = m[1] === 'dmain' ? MAIN_DIAGONAL_CELLS : ANTI_DIAGONAL_CELLS;
        const before = beforeStep(g.puzzle, snaps, i);
        const placed = diagonal.find((c) => before.values[c] === 0 && snaps[i]!.values[c] === d);
        expect(placed).toBeDefined();

        // One home on the diagonal — the step's justification, re-derived.
        expect(holders(before, diagonal, d)).toEqual([placed]);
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

  test('box->diagonal pointing: confined to the intersection, eliminated along the diagonal', () => {
    const pinned: ReadonlyArray<{ tier: Difficulty; seed: string }> = [
      { tier: 'expert', seed: 'xrate-expert-4' },
      { tier: 'fiendish', seed: 'xrate-fiendish-10' },
      { tier: 'fiendish', seed: 'xrate-fiendish-15' },
    ];
    let verified = 0;

    for (const { tier, seed } of pinned) {
      const g = generateXPuzzle(tier, { seed });
      const { snaps } = traceX(g.puzzle);

      for (let i = 0; i < snaps.length; i++) {
        const entry = snaps[i]!.step;
        if (entry.technique !== 'POINTING_PAIR_TRIPLE') continue;
        const m = /^box:(\d)->(dmain|danti):0 d:(\d)$/.exec(entry.notes ?? '');
        if (!m) continue;

        const b = Number(m[1]);
        const d = Number(m[3]);
        const diagonal = m[2] === 'dmain' ? MAIN_DIAGONAL_CELLS : ANTI_DIAGONAL_CELLS;
        const onDiagonal = m[2] === 'dmain' ? ON_MAIN_DIAGONAL : ON_ANTI_DIAGONAL;
        const before = beforeStep(g.puzzle, snaps, i);

        // Every home of d in the box sits on the diagonal (2 or 3 of them).
        const inBox = holders(before, BOX_CELLS[b]!, d);
        expect(inBox.length).toBeGreaterThanOrEqual(2);
        expect(inBox.length).toBeLessThanOrEqual(3);
        for (const c of inBox) expect(onDiagonal[c]).toBe(true);

        // The eliminations landed on the diagonal, outside the box.
        const removed = diagonal.filter(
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

  test('diagonal->box claiming: confined to one box, eliminated in the rest of that box', () => {
    const pinned: ReadonlyArray<{ tier: Difficulty; seed: string }> = [
      { tier: 'expert', seed: 'xrate-expert-9' },
      { tier: 'ultimate', seed: 'xrate-ultimate-0' },
    ];
    let verified = 0;

    for (const { tier, seed } of pinned) {
      const g = generateXPuzzle(tier, { seed });
      const { snaps } = traceX(g.puzzle);

      for (let i = 0; i < snaps.length; i++) {
        const entry = snaps[i]!.step;
        if (entry.technique !== 'CLAIMING_BOX_LINE') continue;
        const m = /^(dmain|danti):0->box:(\d) d:(\d)$/.exec(entry.notes ?? '');
        if (!m) continue;

        const b = Number(m[2]);
        const d = Number(m[3]);
        const diagonal = m[1] === 'dmain' ? MAIN_DIAGONAL_CELLS : ANTI_DIAGONAL_CELLS;
        const onDiagonal = m[1] === 'dmain' ? ON_MAIN_DIAGONAL : ON_ANTI_DIAGONAL;
        const before = beforeStep(g.puzzle, snaps, i);

        // Every home of d on the diagonal sits inside box b.
        const onDiag = holders(before, diagonal, d);
        expect(onDiag.length).toBeGreaterThanOrEqual(2);
        expect(onDiag.length).toBeLessThanOrEqual(3);
        for (const c of onDiag) expect(BOX_OF[c]).toBe(b);

        // The eliminations landed inside the box, off the diagonal.
        const removed = BOX_CELLS[b]!.filter(
          (c) =>
            before.values[c] === 0 &&
            (before.candidates[c]! & bit(d)) !== 0 &&
            (snaps[i]!.candidates[c]! & bit(d)) === 0,
        );
        expect(removed.length).toBe(entry.eliminations);
        expect(removed.length).toBeGreaterThan(0);
        for (const c of removed) expect(onDiagonal[c]).toBe(false);
        verified++;
      }
    }
    expect(verified).toBeGreaterThan(0);
  }, 300_000);
});

describe('rateX — subsets living on a diagonal alone', () => {
  test('a naked/hidden pair whose two cells share NOTHING but a diagonal', () => {
    // xrate-fiendish-12 log carries "NAKED_PAIR danti:0 cells:24,64" and
    // xrate-expert-20 carries "HIDDEN_PAIR dmain:0 cells:40,80" — in both, the
    // two cells sit in different rows, columns AND boxes, so no classic unit
    // could host the pair at all.
    const pinned: ReadonlyArray<{
      tier: Difficulty;
      seed: string;
      technique: 'NAKED_PAIR' | 'HIDDEN_PAIR';
    }> = [
      { tier: 'fiendish', seed: 'xrate-fiendish-12', technique: 'NAKED_PAIR' },
      { tier: 'expert', seed: 'xrate-expert-20', technique: 'HIDDEN_PAIR' },
    ];
    let diagonalOnly = 0;

    for (const { tier, seed, technique } of pinned) {
      const g = generateXPuzzle(tier, { seed });
      const { snaps } = traceX(g.puzzle);

      for (let i = 0; i < snaps.length; i++) {
        const entry = snaps[i]!.step;
        if (entry.technique !== technique) continue;
        const m = /^(dmain|danti):0 cells:(\d+),(\d+) d:(\d)(\d)$/.exec(entry.notes ?? '');
        if (!m) continue;

        const onDiagonal = m[1] === 'dmain' ? ON_MAIN_DIAGONAL : ON_ANTI_DIAGONAL;
        const a = Number(m[2]);
        const b = Number(m[3]);
        const pair = bit(Number(m[4])) | bit(Number(m[5]));
        const before = beforeStep(g.puzzle, snaps, i);

        expect(onDiagonal[a]).toBe(true);
        expect(onDiagonal[b]).toBe(true);

        if (technique === 'NAKED_PAIR') {
          // Both cells hold nothing outside the pair.
          expect(before.candidates[a]! & ~pair).toBe(0);
          expect(before.candidates[b]! & ~pair).toBe(0);
        } else {
          // On the diagonal, the pair digits live ONLY in these two cells.
          const diagonal = m[1] === 'dmain' ? MAIN_DIAGONAL_CELLS : ANTI_DIAGONAL_CELLS;
          for (const d of [Number(m[4]), Number(m[5])]) {
            expect(holders(before, diagonal, d).sort((x, y) => x - y)).toEqual(
              [a, b].sort((x, y) => x - y),
            );
          }
        }

        // The pinned pairs share no classic unit — the diagonal is the ONLY
        // house this subset lives in.
        if (
          ROW_OF[a] !== ROW_OF[b] &&
          COL_OF[a] !== COL_OF[b] &&
          BOX_OF[a] !== BOX_OF[b]
        ) {
          diagonalOnly++;
        }
      }
    }
    expect(diagonalOnly).toBeGreaterThan(0);
  }, 300_000);
});

describe('rateX — honesty restrictions', () => {
  test('unique rectangles never use a diagonal corner; fish notes stay row/col', () => {
    // xrate-ultimate-6 is pinned because its rating is known to contain a
    // UNIQUE_RECTANGLE step — without it this test could pass vacuously.
    const boards = [...CORPUS_SEEDS, { tier: 'ultimate' as Difficulty, seed: 'xrate-ultimate-6' }];
    let urSteps = 0;
    for (const { tier, seed } of boards) {
      const g = generateXPuzzle(tier, { seed });
      const r = rateX(g.puzzle, { checkUniqueness: false });
      for (const entry of r.log) {
        if (entry.technique === 'UNIQUE_RECTANGLE') {
          urSteps++;
          const m = /cells:([\d,]+)/.exec(entry.notes ?? '');
          expect(m).not.toBeNull();
          for (const c of String(m![1]).split(',').map(Number)) {
            expect(ON_MAIN_DIAGONAL[c] || ON_ANTI_DIAGONAL[c]).toBe(false);
          }
        }
        if (entry.technique === 'X_WING' || entry.technique === 'SWORDFISH') {
          expect(entry.notes).toMatch(/fish:(row|col)/);
        }
      }
    }
    expect(urSteps).toBeGreaterThan(0);
  }, 300_000);

  test('every note token parses as key:value (or unit->unit), diagonals included', () => {
    const token =
      /^(?:(?:row|col|box|dmain|danti):[0-8](?:->(?:row|col|box|dmain|danti):[0-8])?|cell:\d{1,2}|cells:[\d,]+|elims:[\d,]+|lines:[\d,]+|d:[1-9]+|rule:[a-z0-9]+|links:\d+|depth:\d+|nodes:\d+|fish:(?:row|col))$/;
    for (const { tier, seed } of CORPUS_SEEDS) {
      const g = generateXPuzzle(tier, { seed });
      const r = rateX(g.puzzle, { checkUniqueness: false });
      for (const entry of r.log) {
        if (entry.notes === undefined) continue;
        for (const t of entry.notes.split(' ')) expect(t).toMatch(token);
      }
    }
  }, 300_000);

  test('applySingleTechnique with the X variant refuses a board whose diagonals are broken', () => {
    const dup = Array.from({ length: 81 }, () => 0);
    dup[8] = 7; // r0c8
    dup[72] = 7; // r8c0, same "/" diagonal
    expect(applySingleTechnique('NAKED_SINGLE', dup, 'sudoku-x')).toBeNull();
    // The classic geometry sees no conflict (and finds no single on 2 clues).
    expect(applySingleTechnique('NAKED_SINGLE', dup)).toBeNull();
  });
});

describe('rateX — property (fast-check)', () => {
  const SEED_STRING = fc.string({ minLength: 1, maxLength: 16 });
  const TIER = fc.constantFrom(...DIFFICULTIES);

  test('every step on a random X puzzle is sound against its unique solution', () => {
    fc.assert(
      fc.property(SEED_STRING, TIER, (seed, tier) => {
        const g = generateXPuzzle(tier, { seed: `prop:${seed}` });
        const { snaps, result } = traceX(g.puzzle);
        expectTraceSound(`prop:${seed}`, g.solution, snaps);
        if (result.ok) expect(result.grid.join('')).toBe(g.solution.join(''));
      }),
      { seed: 20260806, numRuns: 10 },
    );
  }, 600_000);
});
