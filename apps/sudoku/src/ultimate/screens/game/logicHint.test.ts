import { generateRatedFreePlay } from '@cynnix-studios/sudoku-core';

import {
  EXPLAINABLE_TECHNIQUE_IDS,
  cellsOfUnit,
  explainTechnique,
  findLogicHint,
  locateStepCells,
  parseStepNotes,
  placesDigit,
  type ExplainableTechniqueId,
} from './logicHint';

/** Techniques whose step places a digit: their explanations must never contain one. */
const PLACEMENT: ExplainableTechniqueId[] = ['FULL_HOUSE', 'NAKED_SINGLE', 'HIDDEN_SINGLE'];
const ELIMINATION = EXPLAINABLE_TECHNIQUE_IDS.filter((t) => !PLACEMENT.includes(t));

describe('explainTechnique (technique -> plain English)', () => {
  it.each(EXPLAINABLE_TECHNIQUE_IDS)('%s produces a named, non-empty explanation', (technique) => {
    const out = explainTechnique({
      technique,
      unit: { kind: 'box', index: 4 },
      targetUnit: { kind: 'row', index: 3 },
      digits: placesDigit(technique) ? [] : [4, 7],
    });

    expect(out.title.length).toBeGreaterThan(0);
    // The body must name the technique the title names, then explain it.
    expect(out.body.startsWith(out.title)).toBe(true);
    // One sentence naming it plus at least one explaining it.
    expect(out.body.length).toBeGreaterThan(80);
    expect(out.body).toContain('—');
  });

  it.each(PLACEMENT)('%s never states a digit (it would give the placement away)', (technique) => {
    for (const kind of ['row', 'col', 'box'] as const) {
      const out = explainTechnique({ technique, unit: { kind, index: 0 }, digits: [] });
      // Hard rule: a placement explanation contains no digit characters at all, so it cannot
      // possibly name the value that belongs in the highlighted square.
      expect(out.body).not.toMatch(/[0-9]/);
      expect(out.title).not.toMatch(/[0-9]/);
    }
  });

  it.each(PLACEMENT)('%s explains the reasoning rather than the answer', (technique) => {
    const out = explainTechnique({ technique, unit: { kind: 'row', index: 2 }, digits: [] });
    expect(out.body.toLowerCase()).toMatch(/square/);
  });

  it.each(ELIMINATION)('%s names the digits it reasons about', (technique) => {
    const out = explainTechnique({
      technique,
      unit: { kind: 'row', index: 1 },
      targetUnit: { kind: 'box', index: 2 },
      digits: [4, 7],
    });
    expect(out.body).toContain('4');
    expect(out.body).toContain('7');
    // An elimination step removes candidates; it must not read as "put this here".
    expect(out.body.toLowerCase()).toMatch(/cross|only|nothing but/);
  });

  it('describes columns as "column", not "col"', () => {
    const out = explainTechnique({ technique: 'NAKED_PAIR', unit: { kind: 'col', index: 0 }, digits: [2, 5] });
    expect(out.body).toContain('this column');
    expect(out.body).not.toContain('col:');
  });

  it('reads sensibly when the unit could not be recovered', () => {
    const out = explainTechnique({ technique: 'NAKED_PAIR', unit: null, digits: [2, 5] });
    expect(out.body.length).toBeGreaterThan(80);
    expect(out.body).not.toContain('null');
    expect(out.body).not.toContain('undefined');
  });
});

describe('parseStepNotes', () => {
  it('parses a full-house unit note', () => {
    expect(parseStepNotes('row:3')).toEqual({ unit: { kind: 'row', index: 3 }, targetUnit: null, cells: [], digits: [] });
  });

  it('parses a naked-single cell note', () => {
    expect(parseStepNotes('cell:41').cells).toEqual([41]);
  });

  it('parses a hidden-single unit + digit note', () => {
    const parsed = parseStepNotes('box:2 d:7');
    expect(parsed.unit).toEqual({ kind: 'box', index: 2 });
    expect(parsed.digits).toEqual([7]);
  });

  it('parses a subset note with cells and digits', () => {
    const parsed = parseStepNotes('row:3 cells:1,5 d:47');
    expect(parsed.unit).toEqual({ kind: 'row', index: 3 });
    expect(parsed.cells).toEqual([1, 5]);
    expect(parsed.digits).toEqual([4, 7]);
  });

  it('parses a pointing note as source unit -> target unit', () => {
    const parsed = parseStepNotes('box:4->row:3 d:9');
    expect(parsed.unit).toEqual({ kind: 'box', index: 4 });
    expect(parsed.targetUnit).toEqual({ kind: 'row', index: 3 });
    expect(parsed.digits).toEqual([9]);
  });

  it('parses a claiming note as source line -> target box', () => {
    const parsed = parseStepNotes('row:3->box:4 d:9');
    expect(parsed.unit).toEqual({ kind: 'row', index: 3 });
    expect(parsed.targetUnit).toEqual({ kind: 'box', index: 4 });
  });

  it('ignores junk instead of throwing', () => {
    expect(parseStepNotes('nonsense d:x cell:999')).toEqual({ unit: null, targetUnit: null, cells: [], digits: [] });
    expect(parseStepNotes(undefined).cells).toEqual([]);
  });
});

describe('cellsOfUnit', () => {
  it('lists a row left to right', () => {
    expect(cellsOfUnit({ kind: 'row', index: 1 })).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17]);
  });

  it('lists a column top to bottom', () => {
    expect(cellsOfUnit({ kind: 'col', index: 2 })).toEqual([2, 11, 20, 29, 38, 47, 56, 65, 74]);
  });

  it('lists a box row-major', () => {
    expect(cellsOfUnit({ kind: 'box', index: 4 })).toEqual([30, 31, 32, 39, 40, 41, 48, 49, 50]);
  });
});

describe('locateStepCells', () => {
  it('finds the one empty square of a full house from its unit alone', () => {
    const puzzle = new Array<number>(81).fill(0);
    // Fill row 0 except the last square.
    for (let c = 0; c < 8; c++) puzzle[c] = c + 1;
    const cells = locateStepCells({
      technique: 'FULL_HOUSE',
      parsed: { unit: { kind: 'row', index: 0 }, targetUnit: null, cells: [], digits: [] },
      puzzle,
    });
    expect(cells).toEqual([8]);
  });

  it('prefers the squares the solver already named', () => {
    const puzzle = new Array<number>(81).fill(0);
    const cells = locateStepCells({
      technique: 'NAKED_PAIR',
      parsed: { unit: { kind: 'row', index: 0 }, targetUnit: null, cells: [3, 4], digits: [4, 7] },
      puzzle,
    });
    expect(cells).toEqual([3, 4]);
  });
});

describe('findLogicHint (next step from the live board)', () => {
  // Deterministic string seed: an honestly-rated Skilled puzzle is guaranteed by the generator to
  // need at least one Skilled signature technique (naked/hidden pair, pointing, box-line), so the
  // walk below exercises both placement and elimination explanations.
  const generated = generateRatedFreePlay('skilled', { seedString: 'us3:logic-hint-test:1' });
  const puzzle = generated.puzzle as unknown as number[];
  const solution = generated.solution as unknown as number[];

  it('reports an already-finished board honestly', () => {
    const out = findLogicHint({ puzzle: solution });
    expect(out.kind).toBe('unavailable');
    if (out.kind === 'unavailable') expect(out.reason).toBe('already_solved');
  });

  it('refuses to invent a step when an entry duplicates a peer', () => {
    const board = puzzle.slice();
    const empty = board.findIndex((v, i) => v === 0 && i % 9 !== 0);
    const rowStart = Math.floor(empty / 9) * 9;
    const duplicate = board.slice(rowStart, rowStart + 9).find((v) => v !== 0);
    board[empty] = duplicate ?? 1;

    const out = findLogicHint({ puzzle: board });
    expect(out.kind).toBe('unavailable');
    if (out.kind === 'unavailable') {
      expect(out.reason).toBe('board_broken');
      expect(out.body.length).toBeGreaterThan(20);
    }
  });

  it('refuses to invent a step when a wrong entry made the board unsolvable', () => {
    const board = puzzle.slice();
    const empty = board.findIndex((v) => v === 0);
    // A digit that is wrong for this square but does not duplicate any peer is the nasty case:
    // the board still looks legal, yet nothing can finish it.
    const wrong = findNonConflictingWrongDigit(board, solution, empty);
    expect(wrong).not.toBeNull();
    board[empty] = wrong as number;

    const out = findLogicHint({ puzzle: board });
    expect(out.kind).toBe('unavailable');
    if (out.kind === 'unavailable') expect(out.reason).toBe('board_broken');
  });

  it('walks the real solve path, naming a technique at every step and never leaking a placement', () => {
    const board = puzzle.slice();
    const seen = new Set<ExplainableTechniqueId>();
    let placements = 0;
    let eliminationStep: ExplainableTechniqueId | null = null;

    for (let guard = 0; guard < 200; guard++) {
      const out = findLogicHint({ puzzle: board });
      if (out.kind !== 'step') break;
      seen.add(out.technique);

      expect(out.title.length).toBeGreaterThan(0);
      expect(out.body.length).toBeGreaterThan(80);

      if (out.placesDigit) {
        // The engine's digits never escape a placement step.
        expect(out.digits).toEqual([]);
        expect(out.body).not.toMatch(/[0-9]/);
        expect(out.focusCell).not.toBeNull();
        const cell = out.focusCell as number;
        expect(board[cell]).toBe(0);
        board[cell] = solution[cell] as number;
        placements++;
        continue;
      }

      // An elimination step changes candidates, not the board, so the walk would loop here.
      eliminationStep = out.technique;
      expect(out.digits.length).toBeGreaterThanOrEqual(2);
      expect(out.cells.length).toBeGreaterThan(0);
      for (const d of out.digits) expect(out.body).toContain(String(d));
      break;
    }

    expect(placements).toBeGreaterThan(0);
    expect(seen.size).toBeGreaterThan(0);
    // A Skilled puzzle needs a Skilled signature technique, so the walk must reach one.
    expect(eliminationStep).not.toBeNull();
  });
});

/** A digit that is wrong for `cell` yet conflicts with none of its peers. */
function findNonConflictingWrongDigit(
  board: readonly number[],
  solution: readonly number[],
  cell: number,
): number | null {
  const row = Math.floor(cell / 9);
  const col = cell % 9;
  const boxRow = Math.floor(row / 3) * 3;
  const boxCol = Math.floor(col / 3) * 3;

  const used = new Set<number>();
  for (let i = 0; i < 9; i++) {
    used.add(board[row * 9 + i] ?? 0);
    used.add(board[i * 9 + col] ?? 0);
  }
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) used.add(board[(boxRow + r) * 9 + boxCol + c] ?? 0);
  }

  for (let d = 1; d <= 9; d++) {
    if (used.has(d)) continue;
    if (d === solution[cell]) continue;
    return d;
  }
  return null;
}
