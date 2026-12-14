import {
  cageOfCell,
  cageSumsFromSolution,
  candidatesForCell,
  evenOddCandidatesForCell,
  generateEvenOddPuzzle,
  marksFromSolution,
  solveKillerWithSingles,
  solveEvenOddWithSingles,
} from '@cynnix-studios/sudoku-core';

import { findLogicHint, placesDigit, type LogicHintOutcome } from './logicHint';

const solution = Array.from({ length: 81 }, (_, i) => (Math.floor(i / 9) * 3 + Math.floor(i / 27) + i % 9) % 9 + 1);
const blank = solution.map(() => 0);
const marks = marksFromSolution(solution);
const rows = Array.from({ length: 9 }, (_, r) => Array.from({ length: 9 }, (_, c) => r * 9 + c));
const triples = rows.flatMap((row) => [row.slice(0, 3), row.slice(3, 6), row.slice(6)]);
const cages = cageSumsFromSolution(triples, solution);

function expectPlacement(hint: LogicHintOutcome, puzzle: readonly number[]) {
  if (hint.kind !== 'step' || hint.focusCell === null) throw new Error('Expected a focused coaching step');
  expect(hint).toMatchObject({ placesDigit: true, digits: [], elimCells: [], chainLinks: null });
  expect(placesDigit(hint.technique)).toBe(true);
  expect(hint.cells).toContain(hint.focusCell);
  expect(puzzle[hint.focusCell]).toBe(0);
  expect(hint.prompt).toMatch(/\?$/);
  expect(hint.prompt + hint.title + hint.body).not.toMatch(/\d/);
  return hint;
}

describe('Even/Odd coaching', () => {
  it('uses the visible parity mark to narrow multiple classic candidates to one', () => {
    const board = generateEvenOddPuzzle('novice', { seed: 'coach-0' });
    const hint = expectPlacement(findLogicHint({
      ...board, variant: 'even-odd', ctx: { parityMarks: board.marks },
    }), board.puzzle);
    const cell = hint.focusCell!;
    expect(hint.technique).toBe('NAKED_SINGLE');
    expect(candidatesForCell(board.puzzle, cell).length).toBeGreaterThan(1);
    expect(evenOddCandidatesForCell(board.puzzle, board.marks, cell)).toEqual([board.solution[cell]]);
    expect(hint.prompt).toContain(board.marks[cell] ? 'even' : 'odd');
    expect(hint.body).toContain('circle');
  });

  it('asks for a hidden single only in the house that forced it', () => {
    const board = generateEvenOddPuzzle('ultimate', { seed: 'coach-1' });
    const forced = solveEvenOddWithSingles(board.puzzle, board.marks).steps[0]!;
    const hint = expectPlacement(findLogicHint({
      ...board, variant: 'even-odd', ctx: { parityMarks: board.marks },
    }), board.puzzle);
    expect(hint).toMatchObject({ technique: 'HIDDEN_SINGLE', focusCell: forced.cell });
    expect(hint.prompt).toContain(forced.unit!.kind === 'col' ? 'column' : forced.unit!.kind);
    expect(hint.body).toMatch(/circled/);
  });
});

describe('Killer coaching', () => {
  it.each([
    { technique: 'NAKED_SINGLE', entries: [0, 28] },
    { technique: 'HIDDEN_SINGLE', entries: [3, 31] },
  ])('uses the first forced $technique when no direct subtraction applies', ({ technique, entries }) => {
    const puzzle = solution.map((digit, cell) => entries.includes(cell) ? digit : 0);
    const first = solveKillerWithSingles(puzzle, cages, cageOfCell(cages)).steps[0]!;
    const hint = expectPlacement(findLogicHint({ puzzle, solution, variant: 'killer', ctx: { cages } }), puzzle);
    expect(hint).toMatchObject({ technique, focusCell: first.cell });
    expect(first.value).toBe(solution[first.cell]);
    expect(hint.body).toMatch(/cage/i);
  });

  it('focuses the last empty square in its cage without doing the arithmetic for the player', () => {
    const puzzle = [...blank];
    puzzle[0] = solution[0]!;
    puzzle[2] = solution[2]!;
    const hint = expectPlacement(findLogicHint({ puzzle, solution, variant: 'killer', ctx: { cages } }), puzzle);
    expect(hint).toMatchObject({ technique: 'CAGE_REMAINDER', focusCell: 1, cells: [0, 1, 2] });
    expect(hint.body).toContain('Subtract');
  });

  it('counts whole cages once and subtracts filled squares in a crossing cage', () => {
    const groups = [
      [0, 1, 2], [3, 4, 5, 6], [7, 16, 15], [8, 17],
      [9, 10, 11], [12, 13, 14], ...triples.slice(6),
    ];
    const layout = cageSumsFromSolution(groups, solution);
    const puzzle = [...blank];
    puzzle[7] = solution[7]!;
    const hint = expectPlacement(findLogicHint({
      puzzle, solution, variant: 'killer', ctx: { cages: layout, cageOf: cageOfCell(layout) },
    }), puzzle);
    expect(hint).toMatchObject({ technique: 'RULE_OF_45', focusCell: 8, cells: rows[0] });
    expect(hint.body).toMatch(/outside/);
    expect(45 - layout[0]!.sum - layout[1]!.sum - puzzle[7]!).toBe(solution[8]);
  });

  it('teaches a fixed combination as an elimination without assigning its digits', () => {
    const hint = findLogicHint({ puzzle: blank, solution, variant: 'killer', ctx: { cages } });
    expect(placesDigit('CAGE_COMBINATION')).toBe(false);
    expect(hint).toMatchObject({
      kind: 'step', technique: 'CAGE_COMBINATION', placesDigit: false,
      cells: [0, 1, 2], digits: [1, 2, 3], elimCells: [0, 1, 2],
      eliminations: { 0: [4, 5, 6, 7, 8, 9], 1: [4, 5, 6, 7, 8, 9], 2: [4, 5, 6, 7, 8, 9] },
    });
  });
});

describe.each(['even-odd', 'killer'] as const)('%s free refusals', (variant) => {
  const ctx = variant === 'even-odd' ? { parityMarks: marks } : { cages };
  const request = { variant, puzzle: blank, solution, ctx };

  it('requires the variant clues and a saved solution', () => {
    expect(findLogicHint({ ...request, ctx: {} })).toMatchObject({ kind: 'unavailable', reason: 'variant_unrated' });
    expect(findLogicHint({ variant, puzzle: blank, ctx })).toMatchObject({ kind: 'unavailable', reason: 'variant_unrated' });
  });

  it('never borrows an answer from the saved solution when no step is known', () => {
    // Every three-square cage totals fifteen, with several possible combinations.
    const witness = solution.map((digit) => [1, 5, 9, 2, 6, 7, 3, 4, 8][digit - 1]!);
    const clues = { parityMarks: marksFromSolution(witness), cages: cageSumsFromSolution(triples, witness) };
    expect(findLogicHint({ ...request, solution: witness, ctx: clues })).toMatchObject({
      kind: 'unavailable', reason: 'beyond_engine',
    });
  });

  it('refuses inconsistent entries, corrupt clues and finished puzzles', () => {
    const inconsistent = variant === 'even-odd'
      ? { parityMarks: marks.map((mark) => !mark) }
      : { cages, cageOf: Array(81).fill(0) };
    const puzzle = [...blank];
    puzzle[0] = 3;
    expect(findLogicHint({ ...request, puzzle })).toMatchObject({ kind: 'unavailable', reason: 'board_broken' });
    expect(findLogicHint({ ...request, ctx: inconsistent })).toMatchObject({ kind: 'unavailable', reason: 'board_broken' });
    expect(findLogicHint({ ...request, puzzle: solution })).toMatchObject({ kind: 'unavailable', reason: 'already_solved' });
  });
});
