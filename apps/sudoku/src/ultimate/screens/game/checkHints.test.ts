import {
  canCheckSelectedCell,
  checkSelectedCellOutcome,
  checkWholeBoardOutcome,
  countIncorrectEntries,
  numberInWords,
} from './checkHints';

function emptyGrid(): number[] {
  return Array.from({ length: 81 }, () => 0);
}

function solvedGrid(): number[] {
  // Any fixed classic-shaped fill works: these tests compare puzzle vs solution cell-by-cell.
  const out: number[] = [];
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) out.push(((r * 3 + Math.floor(r / 3) + c) % 9) + 1);
  }
  return out;
}

function noGivens(): boolean[] {
  return Array.from({ length: 81 }, () => false);
}

describe('numberInWords: counts are spelled out so check copy can stay digit-free', () => {
  it('covers the whole board range', () => {
    expect(numberInWords(0)).toBe('zero');
    expect(numberInWords(1)).toBe('one');
    expect(numberInWords(9)).toBe('nine');
    expect(numberInWords(10)).toBe('ten');
    expect(numberInWords(13)).toBe('thirteen');
    expect(numberInWords(20)).toBe('twenty');
    expect(numberInWords(21)).toBe('twenty-one');
    expect(numberInWords(45)).toBe('forty-five');
    expect(numberInWords(64)).toBe('sixty-four');
    expect(numberInWords(81)).toBe('eighty-one');
  });

  it('never emits a numeral, even for junk input', () => {
    for (const n of [-3, 0, 1, 17, 64, 81, 99, 1000, Number.NaN, 2.7]) {
      expect(numberInWords(n)).not.toMatch(/\d/);
    }
  });
});

describe('canCheckSelectedCell: only a player entry can be checked', () => {
  const solution = solvedGrid();

  it('rejects no selection, an empty square and a given; accepts a filled non-given', () => {
    const puzzle = emptyGrid();
    puzzle[5] = 3;
    puzzle[7] = solution[7]!;
    const givens = noGivens();
    givens[7] = true;

    expect(canCheckSelectedCell({ selectedIndex: null, puzzle, givensMask: givens })).toBe(false);
    expect(canCheckSelectedCell({ selectedIndex: 0, puzzle, givensMask: givens })).toBe(false); // empty
    expect(canCheckSelectedCell({ selectedIndex: 7, puzzle, givensMask: givens })).toBe(false); // given
    expect(canCheckSelectedCell({ selectedIndex: 5, puzzle, givensMask: givens })).toBe(true);
  });

  it('rejects out-of-range selections', () => {
    expect(canCheckSelectedCell({ selectedIndex: -1, puzzle: emptyGrid(), givensMask: noGivens() })).toBe(false);
    expect(canCheckSelectedCell({ selectedIndex: 81, puzzle: emptyGrid(), givensMask: noGivens() })).toBe(false);
  });
});

describe('checkSelectedCellOutcome: correct/incorrect only, never a value', () => {
  const solution = solvedGrid();

  it('answers correct for a matching entry and incorrect for a mismatch', () => {
    const puzzle = emptyGrid();
    puzzle[0] = solution[0]!;
    puzzle[1] = solution[1] === 9 ? 1 : 9;

    const right = checkSelectedCellOutcome({ cell: 0, puzzle, solution });
    expect(right.kind).toBe('checked');
    expect(right.correct).toBe(true);

    const wrong = checkSelectedCellOutcome({ cell: 1, puzzle, solution });
    expect(wrong.correct).toBe(false);
  });

  it('leaks no digit in either answer (the reveal hint costs four times as much)', () => {
    const puzzle = emptyGrid();
    puzzle[0] = solution[0]!;
    puzzle[1] = solution[1] === 9 ? 1 : 9;
    for (const cell of [0, 1]) {
      const res = checkSelectedCellOutcome({ cell, puzzle, solution });
      expect(res.title + res.body).not.toMatch(/\d/);
    }
  });
});

describe('countIncorrectEntries: player entries only', () => {
  const solution = solvedGrid();

  it('ignores givens and empty squares, counts wrong entries', () => {
    const puzzle = emptyGrid();
    const givens = noGivens();

    // A given that "differs" from the solution must not count: it is the puzzle's, not the player's.
    puzzle[3] = solution[3] === 5 ? 6 : 5;
    givens[3] = true;
    // One right entry, two wrong ones.
    puzzle[10] = solution[10]!;
    puzzle[11] = solution[11] === 9 ? 1 : 9;
    puzzle[12] = solution[12] === 9 ? 1 : 9;

    const res = countIncorrectEntries({ puzzle, solution, givensMask: givens });
    expect(res.entryCount).toBe(3);
    expect(res.incorrectCount).toBe(2);
  });
});

describe('checkWholeBoardOutcome: a count, never locations, never numerals', () => {
  const solution = solvedGrid();

  it('with no entries there is nothing to check (callers charge nothing)', () => {
    const res = checkWholeBoardOutcome({ puzzle: emptyGrid(), solution, givensMask: noGivens() });
    expect(res.kind).toBe('nothing_to_check');
    expect(res.title + res.body).not.toMatch(/\d/);
  });

  it('a clean board answers zero wrong entries (charged: that IS the information sold)', () => {
    const puzzle = emptyGrid();
    puzzle[0] = solution[0]!;
    puzzle[1] = solution[1]!;
    const res = checkWholeBoardOutcome({ puzzle, solution, givensMask: noGivens() });
    expect(res.kind).toBe('counted');
    if (res.kind !== 'counted') throw new Error('expected counted');
    expect(res.incorrectCount).toBe(0);
    expect(res.title + res.body).not.toMatch(/\d/);
  });

  it('one wrong entry reads in the singular', () => {
    const puzzle = emptyGrid();
    puzzle[0] = solution[0] === 9 ? 1 : 9;
    const res = checkWholeBoardOutcome({ puzzle, solution, givensMask: noGivens() });
    if (res.kind !== 'counted') throw new Error('expected counted');
    expect(res.incorrectCount).toBe(1);
    expect(res.title).toBe('One wrong entry');
    expect(res.body).toContain('Exactly one');
    expect(res.title + res.body).not.toMatch(/\d/);
  });

  it('several wrong entries are counted in words, and no square is named', () => {
    const puzzle = emptyGrid();
    for (const cell of [0, 1, 2]) puzzle[cell] = solution[cell] === 9 ? 1 : 9;
    const res = checkWholeBoardOutcome({ puzzle, solution, givensMask: noGivens() });
    if (res.kind !== 'counted') throw new Error('expected counted');
    expect(res.incorrectCount).toBe(3);
    expect(res.title).toBe('Three wrong entries');
    expect(res.body).toContain('three');
    expect(res.body).toContain('does not say which');
    expect(res.title + res.body).not.toMatch(/\d/);
  });
});
