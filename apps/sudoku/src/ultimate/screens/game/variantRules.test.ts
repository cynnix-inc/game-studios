import {
  X_DIFFICULTIES,
  countXSolutionsUpTo2,
  generateXPuzzle,
  givensForXDifficulty,
  isXSolved,
  type Difficulty,
} from '@cynnix-studios/sudoku-core';

import {
  candidatesForVariantCell,
  conflictCellsForVariant,
  diagonalAccessibilityPhrase,
  diagonalForCell,
  exactCluesForVariantDifficulty,
  generateSudokuXPuzzle,
  isVariantSolved,
  logicHintUnsupportedForVariant,
  normalizePlayVariant,
  subVariantIdForVariant,
  supportsLogicHint,
} from './variantRules';

/**
 * A textbook classic solution grid: every row, column and 3x3 box holds 1-9 exactly once.
 *
 * It is deliberately NOT Sudoku X valid — its main diagonal repeats a digit — which makes it the
 * exact board that would falsely win if win detection ignored the diagonals.
 */
function classicSolutionGrid(): number[] {
  const out: number[] = [];
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      out.push(((r * 3 + Math.floor(r / 3) + c) % 9) + 1);
    }
  }
  return out;
}

const MAIN_DIAGONAL = [0, 10, 20, 30, 40, 50, 60, 70, 80];
const ANTI_DIAGONAL = [8, 16, 24, 32, 40, 48, 56, 64, 72];

describe('normalizePlayVariant', () => {
  it('recognises the variants this build can actually play', () => {
    expect(normalizePlayVariant('sudoku-x')).toBe('sudoku-x');
    expect(normalizePlayVariant('classic')).toBe('classic');
  });

  it('collapses anything unrecognised to classic', () => {
    // A save from before variants existed, a corrupted one, and a variant that is still
    // `comingSoon` must all restore as a normal game rather than as a variant whose rules
    // nothing in this build can enforce.
    expect(normalizePlayVariant(undefined)).toBe('classic');
    expect(normalizePlayVariant(null)).toBe('classic');
    expect(normalizePlayVariant('')).toBe('classic');
    expect(normalizePlayVariant('killer')).toBe('classic');
    expect(normalizePlayVariant('sudoku-x-single-diagonal')).toBe('classic');
    expect(normalizePlayVariant('SUDOKU-X')).toBe('classic');
  });

  it('buckets stats under the rule actually in play', () => {
    expect(subVariantIdForVariant('sudoku-x')).toBe('sudoku-x:double-diagonal');
    expect(subVariantIdForVariant('classic')).toBe('classic:9x9');
  });
});

describe('win detection is variant aware', () => {
  it('classic: a completed classic grid wins even though it breaks a diagonal', () => {
    const grid = classicSolutionGrid();
    // Guard the premise of the next test: this grid really does repeat on the main diagonal.
    const diagonalDigits = MAIN_DIAGONAL.map((i) => grid[i]!);
    expect(new Set(diagonalDigits).size).toBeLessThan(9);

    expect(isVariantSolved({ variant: 'classic', puzzle: grid, solution: grid })).toBe(true);
  });

  it('sudoku-x: the same completed grid does NOT win, because a diagonal repeats', () => {
    const grid = classicSolutionGrid();
    expect(isVariantSolved({ variant: 'sudoku-x', puzzle: grid, solution: grid })).toBe(false);
  });

  it('sudoku-x: a genuinely diagonal-valid full board wins', () => {
    const generated = generateXPuzzle('skilled', { seed: 'win-detection' });
    expect(isVariantSolved({ variant: 'sudoku-x', puzzle: generated.solution, solution: generated.solution })).toBe(true);
  });

  it('neither variant wins on an unfinished board', () => {
    const grid = classicSolutionGrid();
    const withHole = grid.slice();
    withHole[40] = 0;
    expect(isVariantSolved({ variant: 'classic', puzzle: withHole, solution: grid })).toBe(false);
    expect(isVariantSolved({ variant: 'sudoku-x', puzzle: withHole, solution: withHole })).toBe(false);
  });

  it('classic: a full board that disagrees with the solution does not win', () => {
    const grid = classicSolutionGrid();
    const wrong = grid.slice();
    wrong[0] = wrong[0] === 9 ? 8 : wrong[0]! + 1;
    expect(isVariantSolved({ variant: 'classic', puzzle: wrong, solution: grid })).toBe(false);
  });
});

describe('conflict detection is variant aware', () => {
  it('classic: flags a row clash and ignores a diagonal clash', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    grid[0] = 5;
    grid[4] = 5; // same row

    const classic = conflictCellsForVariant('classic', grid);
    expect(classic.has(0)).toBe(true);
    expect(classic.has(4)).toBe(true);

    const diagonalOnly = Array.from({ length: 81 }, () => 0);
    diagonalOnly[0] = 7;
    diagonalOnly[80] = 7; // opposite corners: same main diagonal, different row/col/box
    expect(conflictCellsForVariant('classic', diagonalOnly).size).toBe(0);
  });

  it('sudoku-x: flags a main-diagonal clash exactly like a row clash', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    grid[0] = 7;
    grid[80] = 7;

    const conflicts = conflictCellsForVariant('sudoku-x', grid);
    expect(conflicts.has(0)).toBe(true);
    expect(conflicts.has(80)).toBe(true);
  });

  it('sudoku-x: flags an anti-diagonal clash', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    grid[8] = 3;
    grid[72] = 3;

    const conflicts = conflictCellsForVariant('sudoku-x', grid);
    expect(conflicts.has(8)).toBe(true);
    expect(conflicts.has(72)).toBe(true);
  });

  it('sudoku-x: still flags every classic clash', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    grid[1] = 4;
    grid[7] = 4; // same row, neither on a diagonal

    const conflicts = conflictCellsForVariant('sudoku-x', grid);
    expect(conflicts.has(1)).toBe(true);
    expect(conflicts.has(7)).toBe(true);
  });

  it('sudoku-x conflicts are a superset of classic conflicts on the same board', () => {
    const generated = generateXPuzzle('novice', { seed: 'superset' });
    const board = generated.puzzle.slice() as number[];
    // Force two clashes: one classic (row), one diagonal-only.
    const emptyInRow0 = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((i) => board[i] === 0);
    if (emptyInRow0.length >= 2) {
      board[emptyInRow0[0]!] = 6;
      board[emptyInRow0[1]!] = 6;
    }

    const classic = conflictCellsForVariant('classic', board);
    const x = conflictCellsForVariant('sudoku-x', board);
    for (const cell of classic) expect(x.has(cell)).toBe(true);
  });
});

describe('candidates are variant aware', () => {
  it('sudoku-x excludes digits already on the cell diagonal; classic does not', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    // Cell 80 and cell 0 share only the main diagonal (opposite corners).
    grid[0] = 7;

    expect(candidatesForVariantCell('classic', grid, 80)).toContain(7);
    expect(candidatesForVariantCell('sudoku-x', grid, 80)).not.toContain(7);
  });

  it('sudoku-x candidates never include a digit that would immediately conflict', () => {
    const generated = generateXPuzzle('expert', { seed: 'candidates' });
    const board = generated.puzzle as unknown as number[];
    for (let cell = 0; cell < 81; cell++) {
      if (board[cell] !== 0) continue;
      for (const digit of candidatesForVariantCell('sudoku-x', board, cell)) {
        const trial = board.slice();
        trial[cell] = digit;
        expect(conflictCellsForVariant('sudoku-x', trial).has(cell)).toBe(false);
      }
    }
  });

  it('the real solution digit is always among the sudoku-x candidates', () => {
    const generated = generateXPuzzle('advanced', { seed: 'candidates-solution' });
    const board = generated.puzzle as unknown as number[];
    for (let cell = 0; cell < 81; cell++) {
      if (board[cell] !== 0) continue;
      expect(candidatesForVariantCell('sudoku-x', board, cell)).toContain(generated.solution[cell]);
    }
  });
});

describe('difficulty to clue mapping', () => {
  it('sudoku-x uses its own ladder, not the classic clue counts', () => {
    expect(exactCluesForVariantDifficulty('sudoku-x', 'novice')).toBe(34);
    expect(exactCluesForVariantDifficulty('sudoku-x', 'skilled')).toBe(30);
    expect(exactCluesForVariantDifficulty('sudoku-x', 'advanced')).toBe(27);
    expect(exactCluesForVariantDifficulty('sudoku-x', 'expert')).toBe(24);
    expect(exactCluesForVariantDifficulty('sudoku-x', 'fiendish')).toBe(22);
    expect(exactCluesForVariantDifficulty('sudoku-x', 'ultimate')).toBe(20);
  });

  it('the ladder is strictly decreasing across the locked tier names', () => {
    const order: Difficulty[] = ['novice', 'skilled', 'advanced', 'expert', 'fiendish', 'ultimate'];
    const clues = order.map((d) => exactCluesForVariantDifficulty('sudoku-x', d)!);
    for (let i = 1; i < clues.length; i++) expect(clues[i]!).toBeLessThan(clues[i - 1]!);
  });

  it('classic keeps its existing range copy (no exact number claimed)', () => {
    for (const d of X_DIFFICULTIES) expect(exactCluesForVariantDifficulty('classic', d)).toBeNull();
  });
});

describe('sudoku-x generation', () => {
  it('produces a diagonal puzzle with exactly one solution at the tier clue count', () => {
    for (const difficulty of X_DIFFICULTIES) {
      const built = generateSudokuXPuzzle(difficulty, `gen-${difficulty}`);

      expect(built.puzzle).toHaveLength(81);
      expect(built.solution).toHaveLength(81);
      expect(built.givensMask).toHaveLength(81);

      // The mask must describe the board the player sees, or givens become editable.
      expect(built.givensMask).toEqual(built.puzzle.map((v) => v !== 0));

      // The clue count is the variant's own target, not a classic one.
      const givens = built.puzzle.filter((v) => v !== 0).length;
      expect(givens).toBe(givensForXDifficulty(difficulty));

      // The solution really is diagonal-valid, and the puzzle really is unique.
      expect(isXSolved(built.solution)).toBe(true);
      expect(countXSolutionsUpTo2(built.puzzle)).toBe(1);

      // Every given agrees with the solution.
      built.puzzle.forEach((v, i) => {
        if (v !== 0) expect(v).toBe(built.solution[i]);
      });
    }
  });

  it('every tier hits its clue target across several seeds', () => {
    // The UI prints the exact clue number on the difficulty card, so this has to be reliable
    // rather than best-effort. If this ever fails, the card must show a range instead.
    for (const difficulty of X_DIFFICULTIES) {
      for (const seed of ['a', 'b', 'c']) {
        const generated = generateXPuzzle(difficulty, { seed: `${seed}-${difficulty}` });
        expect(generated.metClueTarget).toBe(true);
        expect(generated.givens).toBe(givensForXDifficulty(difficulty));
      }
    }
  });

  it('is deterministic for a given seed and independent across seeds', () => {
    const a1 = generateSudokuXPuzzle('skilled', 'seed-one');
    const a2 = generateSudokuXPuzzle('skilled', 'seed-one');
    const b = generateSudokuXPuzzle('skilled', 'seed-two');

    expect(a1.puzzle).toEqual(a2.puzzle);
    expect(a1.solution).toEqual(a2.solution);
    expect(b.puzzle).not.toEqual(a1.puzzle);
  });

  it('returns copies, so mutating the board cannot corrupt the stored solution', () => {
    const built = generateSudokuXPuzzle('novice', 'copies');
    const solutionBefore = [...built.solution];
    built.puzzle[0] = 9;
    expect(built.solution).toEqual(solutionBefore);
  });
});

describe('diagonal geometry and its screen-reader announcements', () => {
  it('marks exactly the two diagonals, and only for sudoku-x', () => {
    for (let i = 0; i < 81; i++) {
      expect(diagonalForCell('classic', i)).toBe('none');
    }

    for (const i of MAIN_DIAGONAL) {
      expect(diagonalForCell('sudoku-x', i)).toBe(i === 40 ? 'both' : 'main');
    }
    for (const i of ANTI_DIAGONAL) {
      expect(diagonalForCell('sudoku-x', i)).toBe(i === 40 ? 'both' : 'anti');
    }

    const onADiagonal = new Set([...MAIN_DIAGONAL, ...ANTI_DIAGONAL]);
    for (let i = 0; i < 81; i++) {
      if (onADiagonal.has(i)) continue;
      expect(diagonalForCell('sudoku-x', i)).toBe('none');
    }
  });

  it('the centre cell is the one square on both diagonals', () => {
    const both = Array.from({ length: 81 }, (_, i) => i).filter((i) => diagonalForCell('sudoku-x', i) === 'both');
    expect(both).toEqual([40]);
  });

  it('announces diagonal membership, which a screen-reader player cannot otherwise perceive', () => {
    expect(diagonalAccessibilityPhrase('sudoku-x', 0)).toBe('on the top-left to bottom-right diagonal');
    expect(diagonalAccessibilityPhrase('sudoku-x', 8)).toBe('on the top-right to bottom-left diagonal');
    expect(diagonalAccessibilityPhrase('sudoku-x', 40)).toBe('on both diagonals');
    expect(diagonalAccessibilityPhrase('sudoku-x', 1)).toBe('');
    // Classic announces nothing extra, so its labels are unchanged.
    expect(diagonalAccessibilityPhrase('classic', 0)).toBe('');
  });

  it('tolerates an out-of-range index rather than throwing at render time', () => {
    expect(diagonalForCell('sudoku-x', -1)).toBe('none');
    expect(diagonalForCell('sudoku-x', 81)).toBe('none');
  });
});

describe('logic hint availability', () => {
  it('is offered for classic and refused for sudoku-x', () => {
    expect(supportsLogicHint('classic')).toBe(true);
    expect(supportsLogicHint('sudoku-x')).toBe(false);
  });

  it('the refusal is an honest "unavailable", so nothing is charged for it', () => {
    const outcome = logicHintUnsupportedForVariant();
    expect(outcome.kind).toBe('unavailable');
    expect(outcome.reason).toBe('beyond_engine');
    expect(outcome.body).toContain('Nothing was charged');
  });
});
