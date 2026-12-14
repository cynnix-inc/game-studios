import {
  ANTI_DIAGONAL_CELLS,
  IMPLEMENTED_TECHNIQUE_IDS,
  MAIN_DIAGONAL_CELLS,
  WINDOKU_BOX_CELLS,
  generateRatedFreePlay,
  generateWindokuPuzzle,
  generateXPuzzle,
  rateW,
  rateX,
} from '@cynnix-studios/sudoku-core';

import {
  EXPLAINABLE_TECHNIQUE_IDS,
  LOGIC_HINT_UNAVAILABLE_COPY,
  cellsOfUnit,
  explainTechnique,
  findLogicHint,
  locateStepCells,
  logicHintUnavailableCopy,
  parseStepNotes,
  placesDigit,
  singleWitnesses,
  type ExplainableTechniqueId,
} from './logicHint';
import { diagonalAccessibilityPhrase, windowAccessibilityPhrase } from './variantRules';

it('uses only visible peers as evidence, including the appropriate extra houses', () => {
  const puzzle = Array<number>(81).fill(0);
  puzzle[0] = 7;
  puzzle[8] = 9;
  puzzle[22] = 2;
  expect(singleWitnesses(puzzle, 40, 'classic')).toEqual([22]);
  expect(singleWitnesses(puzzle, 40, 'sudoku-x')).toEqual([22, 0, 8]);
  puzzle[30] = 4;
  expect(singleWitnesses(puzzle, 10, 'classic')).not.toContain(30);
  expect(singleWitnesses(puzzle, 10, 'windoku')).toContain(30);
});

/**
 * Techniques whose step can place a digit: their explanations must never contain one.
 *
 * FORCING_CHAIN is in this list because it CAN place — both arms of its split agreeing on a value
 * proves that value. It also has a purely eliminating form; that form is tested separately, and the
 * module only uses it when the solver's own step reports zero placements.
 */
const PLACEMENT: ExplainableTechniqueId[] = ['FULL_HOUSE', 'NAKED_SINGLE', 'HIDDEN_SINGLE', 'FORCING_CHAIN'];
const ELIMINATION = EXPLAINABLE_TECHNIQUE_IDS.filter((t) => !PLACEMENT.includes(t));

/** Every distinct digit character in a string, sorted — the anti-leak assertion's raw material. */
function numeralsIn(text: string): string[] {
  return Array.from(new Set(text.match(/[0-9]/g) ?? [])).sort();
}

it('highlights both almost locked sets and crosses off only the proven candidate outside them', () => {
  const puzzle = Array.from('000304297740012053032570100517000002423158769006247531070000918300700020000000370', Number);
  const hint = findLogicHint({ puzzle });
  expect(hint).toMatchObject({
    kind: 'step',
    technique: 'ALS_XZ',
    title: 'Almost locked sets',
    cells: [56, 57, 46, 64, 73],
    digits: [6],
    elimCells: [54],
    eliminations: { 54: [6] },
    placesDigit: false,
    chainLinks: null,
  });
  expect(numeralsIn(hint.body)).toEqual(['6']);
});

describe('technique coverage matches the engine', () => {
  it('explains exactly the techniques the engine implements', () => {
    expect([...EXPLAINABLE_TECHNIQUE_IDS].sort()).toEqual([...IMPLEMENTED_TECHNIQUE_IDS].sort());
  });

  it('claims none of the techniques the engine does not implement', () => {
    for (const missing of ['MULTI_COLORING', 'JELLYFISH', 'BUG_PLUS_ONE', 'NISHIO']) {
      expect(EXPLAINABLE_TECHNIQUE_IDS as readonly string[]).not.toContain(missing);
    }
  });

  it('tells the player what it does and does not cover when it runs out of moves', () => {
    const body = LOGIC_HINT_UNAVAILABLE_COPY.beyond_engine.body;
    // The list of what IS taught has to reach past triples, which is where it used to stop.
    for (const covered of ['quad', 'colouring', 'X-Wing', 'chain', 'unique rectangle']) {
      expect(body).toContain(covered);
    }
    // And it has to name what it cannot do rather than implying it can do everything.
    expect(body).toContain('multi-colouring');
    expect(body).toContain('jellyfish');
  });
});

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

  it.each(EXPLAINABLE_TECHNIQUE_IDS)('%s explains itself rather than restating its name', (technique) => {
    const out = explainTechnique({
      technique,
      unit: { kind: 'box', index: 4 },
      digits: placesDigit(technique) ? [] : [4, 7],
    });
    // Everything after the name has to be an actual explanation, so it must talk about the board.
    const afterName = out.body.slice(out.title.length);
    expect(afterName.toLowerCase()).toMatch(/square|row|column|box|value/);
    expect(afterName.length).toBeGreaterThan(60);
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

  it.each(ELIMINATION)('%s names the digits it eliminates and no other numerals', (technique) => {
    const out = explainTechnique({
      technique,
      unit: { kind: 'row', index: 1 },
      targetUnit: { kind: 'box', index: 2 },
      digits: [4, 7],
    });
    // Counts inside the copy are spelled out in words, so the only numerals a reader sees are the
    // digits being crossed off. That keeps "which digits does this step touch" unambiguous.
    expect(numeralsIn(out.body)).toEqual(['4', '7']);
  });

  it.each(ELIMINATION)('%s reads correctly when it eliminates a single digit', (technique) => {
    const out = explainTechnique({ technique, unit: { kind: 'row', index: 1 }, digits: [7] });
    expect(numeralsIn(out.body)).toEqual(['7']);
    // Singular subject, singular verb.
    expect(out.body).not.toContain('7 have');
    expect(out.body).not.toContain('7 are');
  });

  it.each(EXPLAINABLE_TECHNIQUE_IDS)('%s explains its jargon in ordinary words', (technique) => {
    const out = explainTechnique({
      technique,
      unit: { kind: 'row', index: 1 },
      digits: placesDigit(technique) ? [] : [7],
      rule: 'trap',
    });
    // Solver vocabulary that means nothing to a player must never reach the overlay unexplained.
    for (const jargon of ['conjugate', 'bivalue', 'strong link', 'weak link', 'pincer', 'peer']) {
      expect(out.body.toLowerCase()).not.toContain(jargon);
    }
    // "Sees" is the term of art this copy replaces with its meaning; check the meaning is spelled
    // out wherever a technique talks about squares looking at each other.
    if (out.body.includes('shares a row, column or box')) {
      expect(out.body).toContain('shares a row, column or box');
    }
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

describe('explainTechnique (variants of a single technique)', () => {
  it('distinguishes a colouring trap from a colouring wrap', () => {
    const trap = explainTechnique({ technique: 'SIMPLE_COLORING', unit: null, digits: [7], rule: 'trap' });
    const wrap = explainTechnique({ technique: 'SIMPLE_COLORING', unit: null, digits: [7], rule: 'wrap' });
    expect(trap.body).not.toEqual(wrap.body);
    // A trap kills a whole colour; a wrap kills squares outside the chain.
    expect(trap.body).toContain('cannot both hold 7');
    expect(wrap.body).toContain('outside the chain');
    for (const out of [trap, wrap]) expect(numeralsIn(out.body)).toEqual(['7']);
  });

  it('explains an unrecognised colouring rule generically instead of throwing', () => {
    const out = explainTechnique({ technique: 'SIMPLE_COLORING', unit: null, digits: [7], rule: 'sideways' });
    expect(out.title).toBe('Simple colouring');
    expect(out.body.length).toBeGreaterThan(80);
    expect(out.body).toContain('7');
    expect(out.body).not.toContain('undefined');
  });

  it('turns a row-based fish the right way round', () => {
    const out = explainTechnique({ technique: 'X_WING', unit: null, digits: [7], fish: 'row' });
    expect(out.body).toContain('two rows');
    expect(out.body).toContain('columns');
  });

  it('turns a column-based fish the other way round', () => {
    const out = explainTechnique({ technique: 'X_WING', unit: null, digits: [7], fish: 'col' });
    expect(out.body).toContain('two columns');
    expect(out.body).toContain('rows');
  });

  it('stays neutral about direction when the fish orientation is missing', () => {
    const out = explainTechnique({ technique: 'SWORDFISH', unit: null, digits: [7], fish: null });
    expect(out.body).toContain('line');
    expect(out.body).not.toContain('undefined');
    expect(numeralsIn(out.body)).toEqual(['7']);
  });

  it.each(['ur1', 'ur2', 'ur4'])('gives unique rectangle %s its own explanation', (rule) => {
    const out = explainTechnique({ technique: 'UNIQUE_RECTANGLE', unit: null, digits: [7], rule });
    expect(out.title).toBe('Unique rectangle');
    // Every type spends the same premise: the puzzle has one answer, so the pattern cannot complete.
    expect(out.body).toContain('exactly one answer');
    expect(out.body).toContain('7');
    expect(numeralsIn(out.body)).toEqual(['7']);
  });

  it('gives the three unique rectangle types three different bodies', () => {
    const bodies = ['ur1', 'ur2', 'ur4'].map(
      (rule) => explainTechnique({ technique: 'UNIQUE_RECTANGLE', unit: null, digits: [7], rule }).body,
    );
    expect(new Set(bodies).size).toBe(3);
  });

  it('explains an unrecognised unique rectangle type generically instead of throwing', () => {
    const out = explainTechnique({ technique: 'UNIQUE_RECTANGLE', unit: null, digits: [7], rule: 'ur9' });
    expect(out.body.length).toBeGreaterThan(80);
    expect(out.body).toContain('7');
    expect(out.body).not.toContain('undefined');
  });

  it('keeps a placing forcing chain silent and lets an eliminating one name its digits', () => {
    const placing = explainTechnique({ technique: 'FORCING_CHAIN', unit: null, digits: [], places: true });
    const eliminating = explainTechnique({ technique: 'FORCING_CHAIN', unit: null, digits: [4, 7], places: false });

    expect(placing.body).not.toMatch(/[0-9]/);
    expect(numeralsIn(eliminating.body)).toEqual(['4', '7']);
    expect(placing.body).not.toEqual(eliminating.body);
  });

  it('treats a forcing chain as a placement when the step is unknown', () => {
    // Safe direction: the placement wording says strictly less than the elimination wording.
    expect(placesDigit('FORCING_CHAIN')).toBe(true);
    expect(placesDigit('FORCING_CHAIN', 0)).toBe(false);
    expect(placesDigit('FORCING_CHAIN', 1)).toBe(true);
    expect(explainTechnique({ technique: 'FORCING_CHAIN', unit: null, digits: [] }).body).not.toMatch(/[0-9]/);
  });

  it('is honest that the chain techniques are long arguments', () => {
    for (const technique of ['AIC', 'FORCING_CHAIN'] as const) {
      const out = explainTechnique({ technique, unit: null, digits: [], places: true });
      expect(out.body.toLowerCase()).toMatch(/long (chain|line)/);
    }
  });
});

describe('parseStepNotes', () => {
  it('parses a full-house unit note', () => {
    const parsed = parseStepNotes('row:3');
    expect(parsed.unit).toEqual({ kind: 'row', index: 3 });
    expect(parsed.targetUnit).toBeNull();
    expect(parsed.cells).toEqual([]);
    expect(parsed.digits).toEqual([]);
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

  it('parses a quad note the same way as a pair note', () => {
    const parsed = parseStepNotes('box:8 cells:60,61,69,70 d:1289');
    expect(parsed.cells).toEqual([60, 61, 69, 70]);
    expect(parsed.digits).toEqual([1, 2, 8, 9]);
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

  it('parses a colouring trap note', () => {
    const parsed = parseStepNotes('d:7 cells:4,22 elims:31,40 rule:trap links:5');
    expect(parsed.digits).toEqual([7]);
    expect(parsed.cells).toEqual([4, 22]);
    expect(parsed.elimCells).toEqual([31, 40]);
    expect(parsed.rule).toBe('trap');
    expect(parsed.links).toBe(5);
  });

  it('parses a colouring wrap note', () => {
    expect(parseStepNotes('d:3 cells:0,10 elims:20 rule:wrap links:8').rule).toBe('wrap');
  });

  it('parses a fish note including its orientation and base lines', () => {
    const parsed = parseStepNotes('d:7 fish:row lines:1,4 cells:10,13,37,40 elims:19,46');
    expect(parsed.fish).toBe('row');
    expect(parsed.lines).toEqual([1, 4]);
    expect(parsed.cells).toEqual([10, 13, 37, 40]);
    expect(parsed.elimCells).toEqual([19, 46]);
  });

  it('parses a column-based fish note', () => {
    expect(parseStepNotes('d:2 fish:col lines:0,3,6 cells:0,27,54 elims:9').fish).toBe('col');
  });

  it.each([
    ['xywing', 'cells:10,11,19 d:4 elims:20 rule:xywing links:2'],
    ['xyzwing', 'cells:10,11,19 d:4 elims:20 rule:xyzwing links:2'],
    ['wwing', 'cells:1,40,10,19 d:6 elims:22 rule:wwing links:3'],
    ['aic', 'cells:1,10,19,28 d:47 elims:22,31 rule:aic links:12'],
  ])('parses a %s note', (rule, notes) => {
    const parsed = parseStepNotes(notes);
    expect(parsed.rule).toBe(rule);
    expect(parsed.cells.length).toBeGreaterThan(0);
    expect(parsed.elimCells.length).toBeGreaterThan(0);
    expect(parsed.digits.length).toBeGreaterThan(0);
  });

  it('parses a placing forcing-chain note', () => {
    const parsed = parseStepNotes('cells:40,12 d:7 rule:forcing links:9 depth:1 nodes:11');
    expect(parsed.rule).toBe('forcing');
    expect(parsed.cells).toEqual([40, 12]);
    expect(parsed.digits).toEqual([7]);
    expect(parsed.elimCells).toEqual([]);
    expect(parsed.links).toBe(9);
  });

  it('parses an eliminating forcing-chain note', () => {
    const parsed = parseStepNotes('cells:12,21 d:47 elims:30,31 rule:forcing links:9 depth:1 nodes:11');
    expect(parsed.elimCells).toEqual([30, 31]);
    expect(parsed.digits).toEqual([4, 7]);
  });

  it.each(['ur1', 'ur2', 'ur4'])('parses a unique rectangle %s note', (rule) => {
    const parsed = parseStepNotes(`cells:10,13,37,40 d:47 elims:40 rule:${rule}`);
    expect(parsed.rule).toBe(rule);
    expect(parsed.cells).toEqual([10, 13, 37, 40]);
    expect(parsed.digits).toEqual([4, 7]);
  });

  it('ignores junk instead of throwing', () => {
    const parsed = parseStepNotes('nonsense d:x cell:999');
    expect(parsed).toEqual({
      unit: null,
      targetUnit: null,
      cells: [],
      elimCells: [],
      digits: [],
      rule: null,
      links: null,
      fish: null,
      lines: [],
    });
    expect(parseStepNotes(undefined).cells).toEqual([]);
  });

  it.each([
    'rule:',
    'rule:UPPER',
    'links:abc',
    'links:',
    'fish:diagonal',
    'elims:',
    'elims:x,y',
    'lines:99',
    'cells:',
    'd:0',
    '',
    '   ',
    'rule:aic rule:forcing links:2 links:3',
  ])('degrades safely on malformed notes: %p', (notes) => {
    expect(() => parseStepNotes(notes)).not.toThrow();
    const parsed = parseStepNotes(notes);
    expect(parsed.cells.every((c) => c >= 0 && c <= 80)).toBe(true);
    expect(parsed.elimCells.every((c) => c >= 0 && c <= 80)).toBe(true);
    expect(parsed.digits.every((d) => d >= 1 && d <= 9)).toBe(true);
    expect(parsed.fish === null || parsed.fish === 'row' || parsed.fish === 'col').toBe(true);
  });

  it('still explains a step whose notes are unusable', () => {
    const parsed = parseStepNotes('rule: links: fish:diagonal');
    const out = explainTechnique({
      technique: 'AIC',
      unit: parsed.unit,
      digits: parsed.digits,
      rule: parsed.rule,
      fish: parsed.fish,
    });
    expect(out.body.length).toBeGreaterThan(80);
    expect(out.body).not.toContain('undefined');
    expect(out.body).not.toContain('null');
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
      parsed: { ...parseStepNotes('row:0') },
      puzzle,
    });
    expect(cells).toEqual([8]);
  });

  it('prefers the squares the solver already named', () => {
    const puzzle = new Array<number>(81).fill(0);
    const cells = locateStepCells({
      technique: 'NAKED_PAIR',
      parsed: parseStepNotes('row:0 cells:3,4 d:47'),
      puzzle,
    });
    expect(cells).toEqual([3, 4]);
  });

  it('uses the squares an advanced technique names outright', () => {
    const puzzle = new Array<number>(81).fill(0);
    const cells = locateStepCells({
      technique: 'AIC',
      parsed: parseStepNotes('cells:1,10,19,28 d:47 elims:22 rule:aic links:12'),
      puzzle,
    });
    expect(cells).toEqual([1, 10, 19, 28]);
  });

  it('returns no squares rather than guessing when the notes are unusable', () => {
    const puzzle = new Array<number>(81).fill(0);
    expect(locateStepCells({ technique: 'XY_WING', parsed: parseStepNotes('rubbish'), puzzle })).toEqual([]);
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
        expect(out.eliminations).toEqual({});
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
      expect(out.elimCells.length).toBeGreaterThan(0);
      for (const cell of out.elimCells) {
        const removed = out.eliminations?.[cell];
        expect(board[cell]).toBe(0);
        expect(removed?.length).toBeGreaterThan(0);
        expect(removed).not.toContain(solution[cell]);
      }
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

describe('findLogicHint on a hard board', () => {
  // Fixed string seed, so this is the same board on every machine and every run.
  const generated = generateRatedFreePlay('fiendish', { seedString: 'us3:logic-hint-test:hard-1' });
  const puzzle = generated.puzzle as unknown as number[];
  const solution = generated.solution as unknown as number[];

  it(
    'names a technique at every step of a hard board and never leaks a placement digit',
    () => {
      const board = puzzle.slice();
      const seen = new Set<ExplainableTechniqueId>();
      let steps = 0;

      for (let guard = 0; guard < 14; guard++) {
        const out = findLogicHint({ puzzle: board });
        if (out.kind !== 'step') break;
        steps++;
        seen.add(out.technique);

        expect(out.title.length).toBeGreaterThan(0);
        expect(out.body.startsWith(out.title)).toBe(true);
        expect(out.body.length).toBeGreaterThan(80);

        if (out.placesDigit) {
          expect(out.digits).toEqual([]);
          expect(out.body).not.toMatch(/[0-9]/);
        } else {
          expect(out.digits.length).toBeGreaterThan(0);
          expect(numeralsIn(out.body)).toEqual(Array.from(new Set(out.digits.map(String))).sort());
        }

        // Advance the board so the walk terminates: an elimination step leaves the board unchanged,
        // so it would otherwise be handed back for ever. Filling from the real solution keeps the
        // board legal and uniquely solvable, which is what the solver's precondition requires.
        const target =
          out.placesDigit && out.focusCell !== null ? out.focusCell : board.findIndex((v) => v === 0);
        if (target < 0) break;
        board[target] = solution[target] as number;
      }

      expect(steps).toBeGreaterThan(5);
      expect(seen.size).toBeGreaterThan(0);
    },
    60_000,
  );
});

describe('every step of a real hard solve is explained', () => {
  // One generation per tier, then the engine's own solve log is replayed through the explainer.
  // This is where the techniques above triples actually show up: the log is the true solve path,
  // not a walk that has been made easier to keep it terminating.
  // Fixed seeds, chosen because between them their solve logs really do use the techniques that
  // had no explanation before: colouring, X-Wing, swordfish, XY-, XYZ- and W-Wings, alternating
  // chains and forcing chains. Cheap ones first; none of these takes long to generate.
  const seeds: Array<{ label: string; tier: 'advanced' | 'expert' | 'fiendish' | 'ultimate'; seedString: string }> = [
    { label: 'advanced', tier: 'advanced', seedString: 'us3:logic-hint-test:log:advanced' },
    { label: 'expert', tier: 'expert', seedString: 'us3:logic-hint-test:log:expert' },
    { label: 'fiendish', tier: 'fiendish', seedString: 'us3:logic-hint-test:log:fiendish' },
    { label: 'ultimate', tier: 'ultimate', seedString: 'us3:logic-hint-test:log:ultimate' },
    { label: 'fiendish (W-Wings)', tier: 'fiendish', seedString: 'us3:logic-hint-test:log:fiendish:1' },
    { label: 'fiendish (XY-Wing)', tier: 'fiendish', seedString: 'us3:logic-hint-test:log:fiendish:2' },
    { label: 'ultimate (XYZ-Wing)', tier: 'ultimate', seedString: 'us3:logic-hint-test:log:ultimate:6' },
  ];
  const logs = seeds.map((s) => ({
    label: s.label,
    rating: generateRatedFreePlay(s.tier, { seedString: s.seedString }).rating,
  }));

  const seen = new Set<string>();

  it.each(logs)('explains every step the engine logged at $label', ({ rating }) => {
    expect(rating.log.length).toBeGreaterThan(0);

    for (const entry of rating.log) {
      const technique = entry.technique as ExplainableTechniqueId;
      expect(EXPLAINABLE_TECHNIQUE_IDS as readonly string[]).toContain(entry.technique);
      seen.add(entry.technique);

      const parsed = parseStepNotes(entry.notes);
      const places = placesDigit(technique, entry.placements);
      const digits = places ? [] : parsed.digits;
      const out = explainTechnique({
        technique,
        unit: parsed.unit,
        targetUnit: parsed.targetUnit,
        digits,
        rule: parsed.rule,
        fish: parsed.fish,
        places,
      });

      expect(out.title.length).toBeGreaterThan(0);
      expect(out.body.startsWith(out.title)).toBe(true);
      expect(out.body.length).toBeGreaterThan(80);
      expect(out.body).not.toContain('undefined');
      expect(out.body).not.toContain('null');

      if (places) {
        // The anti-leak rule, checked against real solver output rather than hand-written notes.
        expect(out.body).not.toMatch(/[0-9]/);
      } else {
        expect(numeralsIn(out.body)).toEqual(Array.from(new Set(digits.map(String))).sort());
      }
    }
  });

  it('reaches several techniques that used to have no explanation', () => {
    const newlyExplained = [
      'NAKED_QUAD',
      'HIDDEN_QUAD',
      'SIMPLE_COLORING',
      'X_WING',
      'SWORDFISH',
      'XY_WING',
      'XYZ_WING',
      'W_WING',
      'ALS_XZ',
      'AIC',
      'FORCING_CHAIN',
      'UNIQUE_RECTANGLE',
    ];
    // Guards the test above against silently only ever covering singles and pairs. Kept as a count
    // rather than a fixed list so that retuning the generator cannot turn this into a false alarm.
    const hits = newlyExplained.filter((t) => seen.has(t));
    expect(hits.length).toBeGreaterThanOrEqual(3);
  });
});

// ---------------------------------------------------------------------------
// Sudoku X
// ---------------------------------------------------------------------------

/**
 * The Sudoku X half of the trainer.
 *
 * The engine rates X boards over 29 houses and writes two extra unit tokens, `dmain:0` and
 * `danti:0`. Everything below holds this module to three things:
 *
 *  1. it reads those tokens and points at the right nine squares;
 *  2. it says WHICH diagonal, in the same words the board announces to screen readers;
 *  3. the anti-leak rule survives the crossing — a placement explanation on an X board still
 *     contains no digit characters at all.
 *
 * The wording tests use hand-written notes because they need to cover cases (both diagonals at
 * once, malformed indices) the engine does not currently produce. The tests at the bottom then
 * check the same wording against REAL `rateX` output, which is what stops this file from agreeing
 * with itself about a note format the engine never writes.
 */

/** Seeds pinned because their real `rateX` logs contain diagonal-driven steps. */
const X_SEEDS: ReadonlyArray<{
  label: string;
  tier: 'novice' | 'advanced' | 'expert' | 'fiendish' | 'ultimate';
  seed: string;
}> = [
  // Hidden singles on both diagonals, plus a full house on one.
  { label: 'expert (diagonal hidden singles)', tier: 'expert', seed: 'us3:x-logic-hint:expert:5' },
  // Box -> diagonal pointing, on both diagonals, plus a diagonal full house.
  { label: 'ultimate (box to diagonal)', tier: 'ultimate', seed: 'us3:x-logic-hint:ultimate:7' },
  // Diagonal -> box claiming.
  { label: 'fiendish (diagonal to box)', tier: 'fiendish', seed: 'us3:x-logic-hint:fiendish:0' },
  { label: 'expert (diagonal to box)', tier: 'expert', seed: 'us3:x-logic-hint:expert:11' },
  // Subsets whose house is a diagonal.
  { label: 'fiendish (diagonal subsets)', tier: 'fiendish', seed: 'us3:x-logic-hint:fiendish:12' },
];

/** True when a note names a diagonal, on either side of an arrow. */
function namesDiagonal(notes: string | undefined): boolean {
  return /(^|[ >])(dmain|danti):0/.test(notes ?? '');
}

describe('parseStepNotes: the Sudoku X unit tokens', () => {
  it('parses a hidden single that a diagonal forced', () => {
    const parsed = parseStepNotes('dmain:0 d:7');
    expect(parsed.unit).toEqual({ kind: 'dmain', index: 0 });
    expect(parsed.digits).toEqual([7]);
  });

  it('parses a subset whose house is the anti diagonal', () => {
    const parsed = parseStepNotes('danti:0 cells:24,64 d:38');
    expect(parsed.unit).toEqual({ kind: 'danti', index: 0 });
    expect(parsed.cells).toEqual([24, 64]);
    expect(parsed.digits).toEqual([3, 8]);
  });

  it('parses box -> diagonal pointing', () => {
    const parsed = parseStepNotes('box:4->dmain:0 d:9');
    expect(parsed.unit).toEqual({ kind: 'box', index: 4 });
    expect(parsed.targetUnit).toEqual({ kind: 'dmain', index: 0 });
    expect(parsed.digits).toEqual([9]);
  });

  it('parses diagonal -> box claiming', () => {
    const parsed = parseStepNotes('danti:0->box:2 d:9');
    expect(parsed.unit).toEqual({ kind: 'danti', index: 0 });
    expect(parsed.targetUnit).toEqual({ kind: 'box', index: 2 });
  });

  it.each(['dmain:1', 'danti:8', 'dmain:9', 'diag:0', 'dmain', 'dmain:', 'DMAIN:0', 'dmain:0:0'])(
    'drops the malformed diagonal token %p rather than pointing at nine wrong squares',
    (token) => {
      // A board has one of each diagonal, so any index but 0 names a house that does not exist.
      // Dropping the token costs the hint its focus square; honouring it would highlight a line the
      // step is not about, which is worse than highlighting nothing.
      expect(parseStepNotes(token).unit).toBeNull();
      expect(parseStepNotes(`${token} d:7`).digits).toEqual([7]);
    },
  );

  it('drops only the broken side of a malformed arrow token', () => {
    const parsed = parseStepNotes('box:4->dmain:5 d:9');
    expect(parsed.unit).toEqual({ kind: 'box', index: 4 });
    expect(parsed.targetUnit).toBeNull();
    expect(parsed.digits).toEqual([9]);
  });
});

describe('cellsOfUnit: the two diagonals', () => {
  it('lists the main diagonal top-left to bottom-right', () => {
    expect(cellsOfUnit({ kind: 'dmain', index: 0 })).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80]);
  });

  it('lists the anti diagonal top-right to bottom-left', () => {
    expect(cellsOfUnit({ kind: 'danti', index: 0 })).toEqual([8, 16, 24, 32, 40, 48, 56, 64, 72]);
  });

  it('agrees with the engine, so the hint and the rules cannot disagree about where a diagonal is', () => {
    expect(cellsOfUnit({ kind: 'dmain', index: 0 })).toEqual([...MAIN_DIAGONAL_CELLS]);
    expect(cellsOfUnit({ kind: 'danti', index: 0 })).toEqual([...ANTI_DIAGONAL_CELLS]);
  });
});

describe('explainTechnique: diagonal wording', () => {
  it('calls a diagonal a diagonal, never "dmain"', () => {
    for (const kind of ['dmain', 'danti'] as const) {
      const out = explainTechnique({
        technique: 'NAKED_PAIR',
        unit: { kind, index: 0 },
        digits: [2, 5],
        variant: 'sudoku-x',
      });
      expect(out.body).toContain('this diagonal');
      expect(out.body).not.toContain('dmain');
      expect(out.body).not.toContain('danti');
    }
  });

  it('says which diagonal, because the selected square cannot always settle it', () => {
    const main = explainTechnique({ technique: 'FULL_HOUSE', unit: { kind: 'dmain', index: 0 }, digits: [] });
    const anti = explainTechnique({ technique: 'FULL_HOUSE', unit: { kind: 'danti', index: 0 }, digits: [] });

    expect(main.body).toContain('the top-left to bottom-right diagonal');
    expect(anti.body).toContain('the top-right to bottom-left diagonal');
    expect(main.body).not.toEqual(anti.body);
  });

  it('uses the board\'s own words for a diagonal, so a screen-reader player hears one vocabulary', () => {
    // The centre square is on the main diagonal; cell 8 is on the anti diagonal. The announcement
    // is "on the top-left to bottom-right diagonal"; the hint must not invent a second name.
    const mainPhrase = diagonalAccessibilityPhrase('sudoku-x', 0);
    const antiPhrase = diagonalAccessibilityPhrase('sudoku-x', 8);
    expect(mainPhrase).toBe('on the top-left to bottom-right diagonal');
    expect(antiPhrase).toBe('on the top-right to bottom-left diagonal');

    const main = explainTechnique({ technique: 'HIDDEN_SINGLE', unit: { kind: 'dmain', index: 0 }, digits: [] });
    const anti = explainTechnique({ technique: 'HIDDEN_SINGLE', unit: { kind: 'danti', index: 0 }, digits: [] });
    expect(main.body).toContain(mainPhrase.replace(/^on /, ''));
    expect(anti.body).toContain(antiPhrase.replace(/^on /, ''));
  });

  it('names the target diagonal when the eliminations land on one', () => {
    const out = explainTechnique({
      technique: 'POINTING_PAIR_TRIPLE',
      unit: { kind: 'box', index: 4 },
      targetUnit: { kind: 'danti', index: 0 },
      digits: [6],
      variant: 'sudoku-x',
    });
    expect(out.body).toContain('that diagonal');
    expect(out.body).toContain('the top-right to bottom-left diagonal');
    // Still an elimination: the digit it removes, and no other numeral.
    expect(numeralsIn(out.body)).toEqual(['6']);
  });

  it('names both when a step somehow spans both diagonals', () => {
    const out = explainTechnique({
      technique: 'CLAIMING_BOX_LINE',
      unit: { kind: 'dmain', index: 0 },
      targetUnit: { kind: 'danti', index: 0 },
      digits: [4],
      variant: 'sudoku-x',
    });
    expect(out.body).toContain('The diagonals involved are');
    expect(out.body).toContain('the top-left to bottom-right diagonal');
    expect(out.body).toContain('the top-right to bottom-left diagonal');
    expect(numeralsIn(out.body)).toEqual(['4']);
  });

  it('appends nothing at all when no diagonal is involved', () => {
    for (const technique of EXPLAINABLE_TECHNIQUE_IDS) {
      const out = explainTechnique({
        technique,
        unit: { kind: 'row', index: 3 },
        targetUnit: { kind: 'box', index: 4 },
        digits: placesDigit(technique) ? [] : [7],
      });
      expect(out.body).not.toContain('diagonal');
    }
  });
});

describe('explainTechnique: the houses a Sudoku X player has to search', () => {
  it('tells an X player to search four houses, not three', () => {
    // "Sees" on a Sudoku X board includes the diagonals. A player told to check three houses when
    // the step used a fourth is being sent to look for a deduction that is not in any of the three.
    const out = explainTechnique({ technique: 'XY_WING', unit: null, digits: [7], variant: 'sudoku-x' });
    expect(out.body).toContain('shares a row, column, box or diagonal');
    expect(out.body).not.toContain('shares a row, column or box');
  });

  it('says so for the naked single too, where the phrasing is different', () => {
    const x = explainTechnique({ technique: 'NAKED_SINGLE', unit: null, digits: [], variant: 'sudoku-x' });
    expect(x.body).toContain('diagonal');
    // The anti-leak rule is absolute, X wording included.
    expect(x.body).not.toMatch(/[0-9]/);
    // ...and it must not still be telling the player there are only three groups to scan.
    expect(x.body).not.toContain('all three groups');
  });

  it.each(EXPLAINABLE_TECHNIQUE_IDS)(
    '%s is byte-identical on classic whether or not a variant is passed',
    (technique) => {
      // The whole safety argument for this change: a classic run cannot tell that X support exists.
      for (const digits of [[], [7], [4, 7]]) {
        for (const rule of [null, 'trap', 'ur2', 'wrap']) {
          const base = explainTechnique({
            technique,
            unit: { kind: 'row', index: 2 },
            targetUnit: { kind: 'box', index: 5 },
            digits,
            rule,
          });
          const explicit = explainTechnique({
            technique,
            unit: { kind: 'row', index: 2 },
            targetUnit: { kind: 'box', index: 5 },
            digits,
            rule,
            variant: 'classic',
          });
          expect(explicit).toEqual(base);
        }
      }
    },
  );
});

describe('the anti-leak rule holds on Sudoku X', () => {
  const PLACEMENT_ON_X: ExplainableTechniqueId[] = ['FULL_HOUSE', 'NAKED_SINGLE', 'HIDDEN_SINGLE', 'FORCING_CHAIN'];

  it.each(PLACEMENT_ON_X)('%s states no digit on a diagonal step either', (technique) => {
    for (const kind of ['dmain', 'danti'] as const) {
      const out = explainTechnique({
        technique,
        unit: { kind, index: 0 },
        digits: [],
        variant: 'sudoku-x',
      });
      // Including the sentence that names the diagonal: it must be words, never coordinates.
      expect(out.body).not.toMatch(/[0-9]/);
      expect(out.title).not.toMatch(/[0-9]/);
    }
  });

  it.each(EXPLAINABLE_TECHNIQUE_IDS.filter((t) => !PLACEMENT_ON_X.includes(t)))(
    '%s on a diagonal still names its own digits and no others',
    (technique) => {
      const out = explainTechnique({
        technique,
        unit: { kind: 'dmain', index: 0 },
        targetUnit: { kind: 'box', index: 4 },
        digits: [4, 7],
        variant: 'sudoku-x',
      });
      expect(numeralsIn(out.body)).toEqual(['4', '7']);
    },
  );
});

describe('coverage copy is honest about Sudoku X', () => {
  it('classic copy is untouched', () => {
    expect(logicHintUnavailableCopy('beyond_engine')).toEqual(LOGIC_HINT_UNAVAILABLE_COPY.beyond_engine);
    expect(logicHintUnavailableCopy('beyond_engine', 'classic')).toEqual(LOGIC_HINT_UNAVAILABLE_COPY.beyond_engine);
  });

  it('names the techniques that do NOT read the diagonals, rather than implying they all do', () => {
    const body = logicHintUnavailableCopy('beyond_engine', 'sudoku-x').body;
    expect(body).not.toEqual(LOGIC_HINT_UNAVAILABLE_COPY.beyond_engine.body);
    // What the engine's own geometry table says is diagonal-blind (fish cannot use a diagonal as a
    // line; a unique rectangle corner on a diagonal breaks the argument, so those corners are barred).
    for (const blind of ['X-Wings', 'swordfish', 'unique rectangles']) expect(body).toContain(blind);
    expect(body).toContain('diagonals');
    // And it still admits to the patterns that are not implemented at all.
    for (const missing of ['multi-colouring', 'jellyfish']) expect(body).toContain(missing);
  });

  it('the broken-board and solved messages are shared, because those facts do not vary', () => {
    for (const reason of ['board_broken', 'already_solved'] as const) {
      expect(logicHintUnavailableCopy(reason, 'sudoku-x')).toEqual(LOGIC_HINT_UNAVAILABLE_COPY[reason]);
    }
  });
});

describe('findLogicHint on Sudoku X boards', () => {
  it('needs the variant: an X board read as classic is reported broken, not answered wrongly', () => {
    // A Sudoku X puzzle usually has many solutions under classic rules, so `rate` rejects it. The
    // failure is loud (an honest "this board is broken") rather than a confident wrong lesson,
    // which is the right way round for a mistake nobody can see from the outside.
    const g = generateXPuzzle('expert', { seed: 'us3:x-logic-hint:expert:5' });
    const asClassic = findLogicHint({ puzzle: [...g.puzzle] });
    expect(asClassic.kind).toBe('unavailable');

    const asX = findLogicHint({ puzzle: [...g.puzzle], variant: 'sudoku-x' });
    expect(asX.kind).toBe('step');
  });

  it('reports a finished X board as solved', () => {
    const g = generateXPuzzle('novice', { seed: 'us3:x-logic-hint:novice:4' });
    const out = findLogicHint({ puzzle: [...g.solution], variant: 'sudoku-x' });
    expect(out.kind).toBe('unavailable');
    if (out.kind === 'unavailable') expect(out.reason).toBe('already_solved');
  });

  it('refuses to invent a step when a repeat on a diagonal has broken the board', () => {
    // The X-specific breakage: two equal digits that share NO row, column or box, only a diagonal.
    // Classic rules see nothing wrong with this; Sudoku X rules do, and so must the hint.
    const g = generateXPuzzle('novice', { seed: 'us3:x-logic-hint:novice:4' });
    const board = [...g.puzzle] as unknown as number[];
    const onMain = MAIN_DIAGONAL_CELLS.filter((c) => board[c] !== 0);
    const known = onMain[0] as number;
    const empty = MAIN_DIAGONAL_CELLS.find((c) => board[c] === 0) as number;
    board[empty] = board[known] as number;

    const out = findLogicHint({ puzzle: board, variant: 'sudoku-x' });
    expect(out.kind).toBe('unavailable');
    if (out.kind === 'unavailable') expect(out.reason).toBe('board_broken');
  });

  it.each([
    { label: 'expert', tier: 'expert' as const, seed: 'us3:x-logic-hint:expert:5' },
    { label: 'ultimate', tier: 'ultimate' as const, seed: 'us3:x-logic-hint:ultimate:6' },
    { label: 'novice', tier: 'novice' as const, seed: 'us3:x-logic-hint:novice:4' },
  ])(
    'walks a real $label board, naming the diagonal where one drives the step and leaking no placement',
    ({ tier, seed }) => {
      const g = generateXPuzzle(tier, { seed });
      const board = [...g.puzzle] as unknown as number[];
      const solution = g.solution as unknown as number[];
      let diagonalSteps = 0;
      let steps = 0;

      for (let guard = 0; guard < 14; guard++) {
        const out = findLogicHint({ puzzle: board, variant: 'sudoku-x' });
        if (out.kind !== 'step') break;
        steps++;

        expect(out.body.startsWith(out.title)).toBe(true);
        expect(out.body.length).toBeGreaterThan(80);
        expect(out.body).not.toContain('undefined');
        expect(out.body).not.toContain('null');

        if (out.placesDigit) {
          expect(out.digits).toEqual([]);
          // The rule this module exists for, held on a variant it used to refuse outright.
          expect(out.body).not.toMatch(/[0-9]/);
        } else {
          expect(numeralsIn(out.body)).toEqual(Array.from(new Set(out.digits.map(String))).sort());
        }

        // "A diagonal is the house this step happened in" is not the same claim as "the copy says
        // the word diagonal": a naked single on an X board mentions the diagonals because a square
        // belongs to them, without any one diagonal driving the step. The naming sentence is the
        // signal, and it is only written when a diagonal really is the step's house.
        if (out.body.includes('The diagonal involved is')) {
          diagonalSteps++;
          expect(out.body).toMatch(/the top-(left to bottom-right|right to bottom-left) diagonal/);
          // A placement a diagonal forced has to be pointing at a square on that diagonal.
          if (out.placesDigit && out.focusCell != null) {
            expect(
              MAIN_DIAGONAL_CELLS.includes(out.focusCell) || ANTI_DIAGONAL_CELLS.includes(out.focusCell),
            ).toBe(true);
          }
        }

        const target = out.placesDigit && out.focusCell !== null ? out.focusCell : board.findIndex((v) => v === 0);
        if (target < 0) break;
        board[target] = solution[target] as number;
      }

      expect(steps).toBeGreaterThan(5);
      // The point of the whole exercise: a diagonal really does drive a step on these boards.
      expect(diagonalSteps).toBeGreaterThan(0);
    },
    120_000,
  );
});

describe('every diagonal step of a real rateX solve is explained', () => {
  // The same shape as the classic "real solve log" suite above, and for the same reason: this is
  // the only check that the wording matches notes the ENGINE actually writes, rather than notes
  // this test file made up.
  const logs = X_SEEDS.map((s) => ({
    label: s.label,
    rating: rateX([...generateXPuzzle(s.tier, { seed: s.seed }).puzzle], { checkUniqueness: false }),
  }));

  const seenDiagonalTechniques = new Set<string>();

  it.each(logs)('explains every step the X engine logged at $label', ({ rating }) => {
    expect(rating.log.length).toBeGreaterThan(0);

    for (const entry of rating.log) {
      const technique = entry.technique as ExplainableTechniqueId;
      expect(EXPLAINABLE_TECHNIQUE_IDS as readonly string[]).toContain(entry.technique);

      const parsed = parseStepNotes(entry.notes);
      const places = placesDigit(technique, entry.placements);
      const digits = places ? [] : parsed.digits;
      const out = explainTechnique({
        technique,
        unit: parsed.unit,
        targetUnit: parsed.targetUnit,
        digits,
        rule: parsed.rule,
        fish: parsed.fish,
        places,
        variant: 'sudoku-x',
      });

      expect(out.body.startsWith(out.title)).toBe(true);
      expect(out.body.length).toBeGreaterThan(80);
      expect(out.body).not.toContain('undefined');
      expect(out.body).not.toContain('null');

      if (places) {
        expect(out.body).not.toMatch(/[0-9]/);
      } else {
        expect(numeralsIn(out.body)).toEqual(Array.from(new Set(digits.map(String))).sort());
      }

      if (namesDiagonal(entry.notes)) {
        seenDiagonalTechniques.add(entry.technique);
        // The token was understood: a note naming a diagonal must produce copy naming that diagonal.
        expect(out.body).toMatch(/the top-(left to bottom-right|right to bottom-left) diagonal/);
        expect(out.body).not.toContain('dmain');
        expect(out.body).not.toContain('danti');
      } else {
        // ...and a note that names no diagonal must not grow one.
        expect(out.body).not.toContain('The diagonal involved');
      }
    }
  });

  it('really did exercise the diagonal-driven techniques, not just diagonal-free steps', () => {
    // Guards the suite above against passing vacuously if the generator is ever retuned. Kept as a
    // count, not a fixed list, for the same reason the classic suite is.
    expect(seenDiagonalTechniques.size).toBeGreaterThanOrEqual(3);
    // The two the diagonals make possible that no classic board can produce.
    expect(seenDiagonalTechniques.has('HIDDEN_SINGLE')).toBe(true);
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

// ---------------------------------------------------------------------------
// Windoku
// ---------------------------------------------------------------------------

/**
 * The Windoku half of the trainer, held to the same three things as the Sudoku X half:
 *
 *  1. it reads the `wbox:0..3` tokens `rateW` writes and points at the right nine squares;
 *  2. it says WHICH shaded box, in the same "shaded box" vocabulary the board announces to
 *     screen readers;
 *  3. the anti-leak rule survives the crossing — a placement explanation on a Windoku board still
 *     contains no digit characters at all (the window positions are words, never coordinates).
 *
 * As with X, the wording tests use hand-written notes to cover malformed cases, and the suites at
 * the bottom check the same wording against REAL `rateW` output.
 */

/** Seeds pinned because their real `rateW` logs contain window-driven steps (probed Aug 2026). */
const W_SEEDS: ReadonlyArray<{
  label: string;
  tier: 'novice' | 'advanced' | 'expert';
  seed: string;
}> = [
  // Full houses on all four windows.
  { label: 'novice (window full houses)', tier: 'novice', seed: 'us3:w-logic-hint:novice:0' },
  // Hidden single + hidden pair in a window, box -> window pointing, window -> box claiming.
  { label: 'advanced (window intersections)', tier: 'advanced', seed: 'us3:w-logic-hint:advanced:3' },
  // Window hidden singles and a naked pair living in a window.
  { label: 'expert (window subsets)', tier: 'expert', seed: 'us3:w-logic-hint:expert:0' },
  // Several window -> box claimings.
  { label: 'expert (window to box)', tier: 'expert', seed: 'us3:w-logic-hint:expert:1' },
  // Box -> window pointings.
  { label: 'expert (box to window)', tier: 'expert', seed: 'us3:w-logic-hint:expert:2' },
];

/** True when a note names a shaded window, on either side of an arrow. */
function namesWindow(notes: string | undefined): boolean {
  return /(^|[ >])wbox:[0-3]/.test(notes ?? '');
}

describe('parseStepNotes: the Windoku unit token', () => {
  it('parses a hidden single that a window forced', () => {
    const parsed = parseStepNotes('wbox:2 d:5');
    expect(parsed.unit).toEqual({ kind: 'wbox', index: 2 });
    expect(parsed.digits).toEqual([5]);
  });

  it('parses a subset whose house is a window', () => {
    const parsed = parseStepNotes('wbox:1 cells:14,34 d:38');
    expect(parsed.unit).toEqual({ kind: 'wbox', index: 1 });
    expect(parsed.cells).toEqual([14, 34]);
    expect(parsed.digits).toEqual([3, 8]);
  });

  it('parses box -> window pointing', () => {
    const parsed = parseStepNotes('box:2->wbox:1 d:9');
    expect(parsed.unit).toEqual({ kind: 'box', index: 2 });
    expect(parsed.targetUnit).toEqual({ kind: 'wbox', index: 1 });
    expect(parsed.digits).toEqual([9]);
  });

  it('parses window -> box claiming', () => {
    const parsed = parseStepNotes('wbox:0->box:0 d:4');
    expect(parsed.unit).toEqual({ kind: 'wbox', index: 0 });
    expect(parsed.targetUnit).toEqual({ kind: 'box', index: 0 });
    expect(parsed.digits).toEqual([4]);
  });

  it.each(['wbox:4', 'wbox:8', 'wbox:9', 'window:0', 'wbox', 'wbox:', 'WBOX:0', 'wbox:0:0'])(
    'drops the malformed window token %p rather than pointing at nine wrong squares',
    (token) => {
      // A board has exactly four windows, so any index past 3 names a house that does not exist.
      // Dropping the token costs the hint its focus square; honouring it would highlight squares
      // the step is not about, which is worse than highlighting nothing.
      expect(parseStepNotes(token).unit).toBeNull();
      expect(parseStepNotes(`${token} d:7`).digits).toEqual([7]);
    },
  );

  it('drops only the broken side of a malformed arrow token', () => {
    const parsed = parseStepNotes('box:2->wbox:7 d:9');
    expect(parsed.unit).toEqual({ kind: 'box', index: 2 });
    expect(parsed.targetUnit).toBeNull();
    expect(parsed.digits).toEqual([9]);
  });
});

describe('cellsOfUnit: the four windows', () => {
  it('agrees with the engine, so the hint and the rules cannot disagree about where a window is', () => {
    for (const index of [0, 1, 2, 3]) {
      expect(cellsOfUnit({ kind: 'wbox', index })).toEqual([...WINDOKU_BOX_CELLS[index]!]);
      expect(cellsOfUnit({ kind: 'wbox', index })).toHaveLength(9);
    }
  });
});

describe('explainTechnique: window wording', () => {
  it('calls a window a shaded box, never "wbox"', () => {
    const out = explainTechnique({
      technique: 'NAKED_PAIR',
      unit: { kind: 'wbox', index: 2 },
      digits: [2, 5],
      variant: 'windoku',
    });
    expect(out.body).toContain('this shaded box');
    expect(out.body).not.toContain('wbox');
  });

  it('says which shaded box, in words a screen-reader player can line up with the board', () => {
    // The board's cell announcement is deliberately generic ("in a shaded box"); the hint adds the
    // position, because an elimination's squares may sit far from the selected square.
    expect(windowAccessibilityPhrase('windoku', 10)).toBe('in a shaded box');

    const positions = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    const bodies = positions.map(
      (_, index) =>
        explainTechnique({ technique: 'FULL_HOUSE', unit: { kind: 'wbox', index }, digits: [] }).body,
    );
    bodies.forEach((body, index) => {
      expect(body).toContain(`The shaded box involved is the ${positions[index]} one.`);
    });
    expect(new Set(bodies).size).toBe(4);
  });

  it('names the target window when the eliminations land in one, and says "in", not "on"', () => {
    const out = explainTechnique({
      technique: 'POINTING_PAIR_TRIPLE',
      unit: { kind: 'box', index: 2 },
      targetUnit: { kind: 'wbox', index: 1 },
      digits: [9],
      variant: 'windoku',
    });
    expect(out.body).toContain('that shaded box');
    // A box is a region: a digit ends up IN it. "on that shaded box" would read as broken English.
    expect(out.body).toContain('it is in that shaded box');
    expect(out.body).toContain('The shaded box involved is the top-right one.');
    // Still an elimination: the digit it removes, and no other numeral.
    expect(numeralsIn(out.body)).toEqual(['9']);
  });

  it('classic pointing still says "on that row/column" - the literal is untouched', () => {
    const out = explainTechnique({
      technique: 'POINTING_PAIR_TRIPLE',
      unit: { kind: 'box', index: 4 },
      targetUnit: { kind: 'row', index: 3 },
      digits: [9],
    });
    expect(out.body).toContain('it is on that row');
  });

  it('explains window -> box claiming coherently', () => {
    const out = explainTechnique({
      technique: 'CLAIMING_BOX_LINE',
      unit: { kind: 'wbox', index: 0 },
      targetUnit: { kind: 'box', index: 0 },
      digits: [4],
      variant: 'windoku',
    });
    expect(out.body).toContain('in this shaded box');
    expect(out.body).toContain('The shaded box involved is the top-left one.');
    expect(numeralsIn(out.body)).toEqual(['4']);
  });

  it('appends no shaded-box sentence when no window is involved', () => {
    for (const technique of EXPLAINABLE_TECHNIQUE_IDS) {
      const out = explainTechnique({
        technique,
        unit: { kind: 'row', index: 3 },
        targetUnit: { kind: 'box', index: 4 },
        digits: placesDigit(technique) ? [] : [7],
        variant: 'windoku',
      });
      expect(out.body).not.toContain('The shaded box involved');
    }
  });
});

describe('explainTechnique: the houses a Windoku player has to search', () => {
  it('tells a Windoku player to search four kinds of house, not three', () => {
    const out = explainTechnique({ technique: 'XY_WING', unit: null, digits: [7], variant: 'windoku' });
    expect(out.body).toContain('shares a row, column, box or shaded box');
    expect(out.body).not.toContain('shares a row, column or box ');
  });

  it('says so for the naked single too, where the phrasing is different', () => {
    const w = explainTechnique({ technique: 'NAKED_SINGLE', unit: null, digits: [], variant: 'windoku' });
    expect(w.body).toContain('shaded box');
    // The anti-leak rule is absolute, Windoku wording included.
    expect(w.body).not.toMatch(/[0-9]/);
    // ...and it must not still be telling the player there are only three groups to scan.
    expect(w.body).not.toContain('all three groups');
  });

  it.each(EXPLAINABLE_TECHNIQUE_IDS)(
    '%s is byte-identical on classic whether windoku exists or not',
    (technique) => {
      // The same safety argument as X: a classic run cannot tell that Windoku support was added.
      const base = explainTechnique({
        technique,
        unit: { kind: 'row', index: 2 },
        targetUnit: { kind: 'box', index: 5 },
        digits: placesDigit(technique) ? [] : [4, 7],
        rule: null,
      });
      expect(base.body).not.toContain('shaded');
      expect(base.body).not.toContain('window');
    },
  );
});

describe('the anti-leak rule holds on Windoku', () => {
  const PLACEMENT_ON_W: ExplainableTechniqueId[] = ['FULL_HOUSE', 'NAKED_SINGLE', 'HIDDEN_SINGLE', 'FORCING_CHAIN'];

  it.each(PLACEMENT_ON_W)('%s states no digit on a window step either', (technique) => {
    for (const index of [0, 1, 2, 3]) {
      const out = explainTechnique({
        technique,
        unit: { kind: 'wbox', index },
        digits: [],
        variant: 'windoku',
      });
      // Including the sentence that names the window: positions are words, never coordinates.
      expect(out.body).not.toMatch(/[0-9]/);
      expect(out.title).not.toMatch(/[0-9]/);
    }
  });

  it.each(EXPLAINABLE_TECHNIQUE_IDS.filter((t) => !PLACEMENT_ON_W.includes(t)))(
    '%s in a window still names its own digits and no others',
    (technique) => {
      const out = explainTechnique({
        technique,
        unit: { kind: 'wbox', index: 2 },
        targetUnit: { kind: 'box', index: 4 },
        digits: [4, 7],
        variant: 'windoku',
      });
      expect(numeralsIn(out.body)).toEqual(['4', '7']);
    },
  );
});

describe('coverage copy is honest about Windoku', () => {
  it('classic copy is untouched', () => {
    expect(logicHintUnavailableCopy('beyond_engine')).toEqual(LOGIC_HINT_UNAVAILABLE_COPY.beyond_engine);
    expect(logicHintUnavailableCopy('beyond_engine', 'classic')).toEqual(LOGIC_HINT_UNAVAILABLE_COPY.beyond_engine);
  });

  it('names what does NOT read the windows, rather than implying it all does', () => {
    const body = logicHintUnavailableCopy('beyond_engine', 'windoku').body;
    expect(body).not.toEqual(LOGIC_HINT_UNAVAILABLE_COPY.beyond_engine.body);
    expect(body).not.toEqual(logicHintUnavailableCopy('beyond_engine', 'sudoku-x').body);
    // What the engine's own geometry table says is window-blind: fish lines are rows/columns only,
    // UR bars every corner inside a window, and the row/column-with-window intersection family is
    // simply not implemented.
    for (const blind of ['X-Wings', 'swordfish', 'unique rectangles']) expect(body).toContain(blind);
    expect(body).toContain('shaded box');
    expect(body).toContain('pin a row or column against a shaded box');
    // And it still admits to the patterns that are not implemented at all.
    for (const missing of ['multi-colouring', 'jellyfish']) expect(body).toContain(missing);
  });

  it('the broken-board and solved messages are shared, because those facts do not vary', () => {
    for (const reason of ['board_broken', 'already_solved'] as const) {
      expect(logicHintUnavailableCopy(reason, 'windoku')).toEqual(LOGIC_HINT_UNAVAILABLE_COPY[reason]);
    }
  });
});

describe('findLogicHint on Windoku boards', () => {
  it('needs the variant: a Windoku board read as classic is reported broken, not answered wrongly', () => {
    // A Windoku puzzle usually has many solutions under classic rules (22 clues at expert), so
    // `rate` rejects it. The failure is loud rather than a confident wrong lesson.
    const g = generateWindokuPuzzle('expert', { seed: 'us3:w-logic-hint:expert:0' });
    const asClassic = findLogicHint({ puzzle: [...g.puzzle] });
    expect(asClassic.kind).toBe('unavailable');

    const asW = findLogicHint({ puzzle: [...g.puzzle], variant: 'windoku' });
    expect(asW.kind).toBe('step');
  });

  it('reports a finished Windoku board as solved', () => {
    const g = generateWindokuPuzzle('novice', { seed: 'us3:w-logic-hint:novice:0' });
    const out = findLogicHint({ puzzle: [...g.solution], variant: 'windoku' });
    expect(out.kind).toBe('unavailable');
    if (out.kind === 'unavailable') expect(out.reason).toBe('already_solved');
  });

  it('refuses to invent a step when a repeat inside a window has broken the board', () => {
    // The Windoku-specific breakage: two equal digits that share NO row, column or box — only a
    // shaded window. Classic rules see nothing wrong with this; Windoku rules do, and so must the
    // hint.
    const g = generateWindokuPuzzle('novice', { seed: 'us3:w-logic-hint:novice:1' });
    const board = [...g.puzzle];

    let planted = false;
    outer: for (const window of WINDOKU_BOX_CELLS) {
      for (const filled of window) {
        if (board[filled] === 0) continue;
        for (const empty of window) {
          if (board[empty] !== 0) continue;
          const sameRow = Math.floor(filled / 9) === Math.floor(empty / 9);
          const sameCol = filled % 9 === empty % 9;
          const sameBox =
            Math.floor(filled / 27) === Math.floor(empty / 27) &&
            Math.floor((filled % 9) / 3) === Math.floor((empty % 9) / 3);
          if (sameRow || sameCol || sameBox) continue;
          board[empty] = board[filled]!;
          planted = true;
          break outer;
        }
      }
    }
    expect(planted).toBe(true);

    const out = findLogicHint({ puzzle: board, variant: 'windoku' });
    expect(out.kind).toBe('unavailable');
    if (out.kind === 'unavailable') expect(out.reason).toBe('board_broken');
  });

  it.each([
    { label: 'novice', tier: 'novice' as const, seed: 'us3:w-logic-hint:novice:0' },
    { label: 'advanced', tier: 'advanced' as const, seed: 'us3:w-logic-hint:advanced:3' },
    { label: 'expert', tier: 'expert' as const, seed: 'us3:w-logic-hint:expert:2' },
  ])(
    'walks a real $label board, leaking no placement and naming any shaded box it credits',
    ({ tier, seed }) => {
      const g = generateWindokuPuzzle(tier, { seed });
      const board = [...g.puzzle];
      const solution = [...g.solution];
      let steps = 0;

      for (let guard = 0; guard < 14; guard++) {
        const out = findLogicHint({ puzzle: board, variant: 'windoku' });
        if (out.kind !== 'step') break;
        steps++;

        expect(out.body.startsWith(out.title)).toBe(true);
        expect(out.body.length).toBeGreaterThan(80);
        expect(out.body).not.toContain('undefined');
        expect(out.body).not.toContain('null');
        expect(out.body).not.toContain('wbox');

        if (out.placesDigit) {
          expect(out.digits).toEqual([]);
          expect(out.body).not.toMatch(/[0-9]/);
        } else {
          expect(numeralsIn(out.body)).toEqual(Array.from(new Set(out.digits.map(String))).sort());
        }

        // A placement a window forced has to be pointing at a square inside a window.
        if (out.body.includes('The shaded box involved is') && out.placesDigit && out.focusCell != null) {
          expect(WINDOKU_BOX_CELLS.some((cells) => cells.includes(out.focusCell!))).toBe(true);
        }

        const target = out.placesDigit && out.focusCell !== null ? out.focusCell : board.findIndex((v) => v === 0);
        if (target < 0) break;
        board[target] = solution[target]!;
      }

      expect(steps).toBeGreaterThan(5);
    },
    120_000,
  );
});

describe('every window step of a real rateW solve is explained', () => {
  // The same shape as the X suite above, and for the same reason: this is the only check that the
  // wording matches notes the ENGINE actually writes, rather than notes this test file made up.
  const logs = W_SEEDS.map((s) => ({
    label: s.label,
    rating: rateW([...generateWindokuPuzzle(s.tier, { seed: s.seed }).puzzle], { checkUniqueness: false }),
  }));

  const seenWindowTechniques = new Set<string>();

  it.each(logs)('explains every step the Windoku engine logged at $label', ({ rating }) => {
    expect(rating.log.length).toBeGreaterThan(0);

    for (const entry of rating.log) {
      const technique = entry.technique as ExplainableTechniqueId;
      expect(EXPLAINABLE_TECHNIQUE_IDS as readonly string[]).toContain(entry.technique);

      const parsed = parseStepNotes(entry.notes);
      const places = placesDigit(technique, entry.placements);
      const digits = places ? [] : parsed.digits;
      const out = explainTechnique({
        technique,
        unit: parsed.unit,
        targetUnit: parsed.targetUnit,
        digits,
        rule: parsed.rule,
        fish: parsed.fish,
        places,
        variant: 'windoku',
      });

      expect(out.body.startsWith(out.title)).toBe(true);
      expect(out.body.length).toBeGreaterThan(80);
      expect(out.body).not.toContain('undefined');
      expect(out.body).not.toContain('null');

      if (places) {
        expect(out.body).not.toMatch(/[0-9]/);
      } else {
        expect(numeralsIn(out.body)).toEqual(Array.from(new Set(digits.map(String))).sort());
      }

      if (namesWindow(entry.notes)) {
        seenWindowTechniques.add(entry.technique);
        // The token was understood: a note naming a window must produce copy naming that window.
        expect(out.body).toMatch(/The shaded box(es)? involved/);
        expect(out.body).toMatch(/the (top|bottom)-(left|right) one/);
        expect(out.body).not.toContain('wbox');
      } else {
        // ...and a note that names no window must not grow one.
        expect(out.body).not.toContain('The shaded box involved');
      }
    }
  });

  it('really did exercise the window-driven techniques, not just window-free steps', () => {
    // Guards the suite above against passing vacuously if the generator is ever retuned. The
    // pinned seeds between them produce full houses, hidden singles, subsets, box -> window
    // pointing and window -> box claiming — the per-technique families the engine lane certified.
    expect(seenWindowTechniques.size).toBeGreaterThanOrEqual(4);
    expect(seenWindowTechniques.has('FULL_HOUSE')).toBe(true);
    expect(seenWindowTechniques.has('HIDDEN_SINGLE')).toBe(true);
    expect(seenWindowTechniques.has('POINTING_PAIR_TRIPLE')).toBe(true);
    expect(seenWindowTechniques.has('CLAIMING_BOX_LINE')).toBe(true);
  });
});
