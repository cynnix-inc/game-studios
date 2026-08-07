import {
  WBOX_OF,
  WINDOKU_BOX_CELLS,
  WINDOKU_DIFFICULTIES,
  X_DIFFICULTIES,
  countWindokuSolutionsUpTo2,
  countXSolutionsUpTo2,
  generateWindokuPuzzle,
  generateXPuzzle,
  givensForWindokuDifficulty,
  givensForXDifficulty,
  isWindokuSolved,
  isXSolved,
  type Difficulty,
} from '@cynnix-studios/sudoku-core';

import {
  CLASSIC_RULE_LINE,
  candidatesForVariantCell,
  conflictCellsForVariant,
  diagonalAccessibilityPhrase,
  diagonalForCell,
  exactCluesForVariantDifficulty,
  extraRuleLine,
  generateEvenOddPuzzleForPlay,
  generateSudokuXPuzzle,
  generateWindokuPuzzleForPlay,
  cageAccessibilityPhrase,
  cageEdgeFlags,
  cageSumLabelForCell,
  isEvenCell,
  isVariantSolved,
  normalizePlayVariant,
  parityAccessibilityPhrase,
  parityMarksFor,
  shouldTintWindow,
  subVariantIdForVariant,
  windowAccessibilityPhrase,
  windowBoxForCell,
  windowEdgeFlags,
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
    expect(normalizePlayVariant('windoku')).toBe('windoku');
    expect(normalizePlayVariant('classic')).toBe('classic');
  });

  it('collapses anything unrecognised to classic', () => {
    // A save from before variants existed, a corrupted one, and a variant that is still
    // `comingSoon` must all restore as a normal game rather than as a variant whose rules
    // nothing in this build can enforce.
    expect(normalizePlayVariant(undefined)).toBe('classic');
    expect(normalizePlayVariant(null)).toBe('classic');
    expect(normalizePlayVariant('')).toBe('classic');
    expect(normalizePlayVariant('jigsaw')).toBe('classic');
    expect(normalizePlayVariant('sudoku-x-single-diagonal')).toBe('classic');
    expect(normalizePlayVariant('SUDOKU-X')).toBe('classic');
    expect(normalizePlayVariant('WINDOKU')).toBe('classic');
    expect(normalizePlayVariant('windoku-diagonal')).toBe('classic');
  });

  it('buckets stats under the rule actually in play', () => {
    expect(subVariantIdForVariant('sudoku-x')).toBe('sudoku-x:double-diagonal');
    expect(subVariantIdForVariant('windoku')).toBe('windoku:four-windows');
    expect(subVariantIdForVariant('classic')).toBe('classic:9x9');
  });

  // The ranked daily leaderboard guard in GameScreen is literally `variant !== 'classic'`. This
  // pins the fact that guard covers Windoku: normalising a windoku save/run can never say classic.
  it('windoku is not classic, so every classic-only guard excludes it', () => {
    expect(normalizePlayVariant('windoku')).not.toBe('classic');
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

// ---------------------------------------------------------------------------
// Windoku
// ---------------------------------------------------------------------------

// Two cells that share ONLY a shaded window: different rows (1 vs 3), different columns (3 vs 1),
// different 3x3 boxes (1 vs 3), no diagonal — but both inside window 0 (rows 1-3, cols 1-3).
const WINDOW_ONLY_PAIR = [12, 28] as const;

describe('windoku win detection', () => {
  it('classic: a completed classic grid wins even though it breaks a shaded window', () => {
    const grid = classicSolutionGrid();
    // Guard the premise: this classic solution really does repeat a digit inside window 0.
    const windowDigits = WINDOKU_BOX_CELLS[0]!.map((i) => grid[i]!);
    expect(new Set(windowDigits).size).toBeLessThan(9);

    expect(isVariantSolved({ variant: 'classic', puzzle: grid, solution: grid })).toBe(true);
  });

  it('windoku: the same completed grid does NOT win, because a window repeats', () => {
    const grid = classicSolutionGrid();
    expect(isVariantSolved({ variant: 'windoku', puzzle: grid, solution: grid })).toBe(false);
  });

  it('windoku: a genuinely window-valid full board wins', () => {
    const generated = generateWindokuPuzzle('skilled', { seed: 'win-detection' });
    expect(isVariantSolved({ variant: 'windoku', puzzle: generated.solution, solution: generated.solution })).toBe(
      true,
    );
  });

  it('windoku does not win on an unfinished board', () => {
    const generated = generateWindokuPuzzle('novice', { seed: 'win-detection-hole' });
    const withHole = [...generated.solution];
    withHole[40] = 0;
    expect(isVariantSolved({ variant: 'windoku', puzzle: withHole, solution: generated.solution })).toBe(false);
  });
});

describe('windoku conflict detection', () => {
  it('flags a window-only clash exactly like a row clash', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    const [a, b] = WINDOW_ONLY_PAIR;
    grid[a] = 7;
    grid[b] = 7;

    // The premise: classic sees nothing wrong with this pair.
    expect(conflictCellsForVariant('classic', grid).size).toBe(0);

    const conflicts = conflictCellsForVariant('windoku', grid);
    expect(conflicts.has(a)).toBe(true);
    expect(conflicts.has(b)).toBe(true);
  });

  it('still flags every classic clash', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    grid[36] = 4;
    grid[44] = 4; // same row (row 4), neither cell inside any window column overlap issue

    const conflicts = conflictCellsForVariant('windoku', grid);
    expect(conflicts.has(36)).toBe(true);
    expect(conflicts.has(44)).toBe(true);
  });

  it('windoku conflicts are a superset of classic conflicts on the same board', () => {
    const generated = generateWindokuPuzzle('novice', { seed: 'superset' });
    const board = [...generated.puzzle];
    const emptyInRow0 = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((i) => board[i] === 0);
    if (emptyInRow0.length >= 2) {
      board[emptyInRow0[0]!] = 6;
      board[emptyInRow0[1]!] = 6;
    }

    const classic = conflictCellsForVariant('classic', board);
    const w = conflictCellsForVariant('windoku', board);
    for (const cell of classic) expect(w.has(cell)).toBe(true);
  });
});

describe('windoku candidates', () => {
  it('excludes digits already in the cell window; classic does not', () => {
    const grid = Array.from({ length: 81 }, () => 0);
    const [a, b] = WINDOW_ONLY_PAIR;
    grid[a] = 7;

    expect(candidatesForVariantCell('classic', grid, b)).toContain(7);
    expect(candidatesForVariantCell('windoku', grid, b)).not.toContain(7);
  });

  it('windoku candidates never include a digit that would immediately conflict', () => {
    const generated = generateWindokuPuzzle('expert', { seed: 'candidates' });
    const board = [...generated.puzzle] as number[];
    for (let cell = 0; cell < 81; cell++) {
      if (board[cell] !== 0) continue;
      for (const digit of candidatesForVariantCell('windoku', board, cell)) {
        const trial = board.slice();
        trial[cell] = digit;
        expect(conflictCellsForVariant('windoku', trial).has(cell)).toBe(false);
      }
    }
  });

  it('the real solution digit is always among the windoku candidates', () => {
    const generated = generateWindokuPuzzle('advanced', { seed: 'candidates-solution' });
    const board = [...generated.puzzle];
    for (let cell = 0; cell < 81; cell++) {
      if (board[cell] !== 0) continue;
      expect(candidatesForVariantCell('windoku', board, cell)).toContain(generated.solution[cell]);
    }
  });
});

describe('windoku difficulty to clue mapping', () => {
  it('windoku uses its own ladder — lower than both classic and Sudoku X', () => {
    expect(exactCluesForVariantDifficulty('windoku', 'novice')).toBe(32);
    expect(exactCluesForVariantDifficulty('windoku', 'skilled')).toBe(28);
    expect(exactCluesForVariantDifficulty('windoku', 'advanced')).toBe(25);
    expect(exactCluesForVariantDifficulty('windoku', 'expert')).toBe(22);
    expect(exactCluesForVariantDifficulty('windoku', 'fiendish')).toBe(20);
    expect(exactCluesForVariantDifficulty('windoku', 'ultimate')).toBe(17);
  });

  it('the ladder is strictly decreasing, and strictly below the Sudoku X ladder tier for tier', () => {
    const order: Difficulty[] = ['novice', 'skilled', 'advanced', 'expert', 'fiendish', 'ultimate'];
    const clues = order.map((d) => exactCluesForVariantDifficulty('windoku', d)!);
    for (let i = 1; i < clues.length; i++) expect(clues[i]!).toBeLessThan(clues[i - 1]!);
    // Four extra boxes constrain harder than two diagonals, so every tier digs deeper.
    for (const d of order) {
      expect(exactCluesForVariantDifficulty('windoku', d)!).toBeLessThan(
        exactCluesForVariantDifficulty('sudoku-x', d)!,
      );
    }
  });
});

describe('windoku generation', () => {
  it('produces a window puzzle with exactly one solution at the tier clue count', () => {
    for (const difficulty of WINDOKU_DIFFICULTIES) {
      const built = generateWindokuPuzzleForPlay(difficulty, `gen-${difficulty}`);

      expect(built.puzzle).toHaveLength(81);
      expect(built.solution).toHaveLength(81);
      expect(built.givensMask).toHaveLength(81);

      // The mask must describe the board the player sees, or givens become editable.
      expect(built.givensMask).toEqual(built.puzzle.map((v) => v !== 0));

      // The clue count is the variant's own target, not a classic or Sudoku X one.
      const givens = built.puzzle.filter((v) => v !== 0).length;
      expect(givens).toBe(givensForWindokuDifficulty(difficulty));

      // The solution really is window-valid, and the puzzle really is unique under windoku rules.
      expect(isWindokuSolved(built.solution)).toBe(true);
      expect(countWindokuSolutionsUpTo2(built.puzzle)).toBe(1);

      // Every given agrees with the solution.
      built.puzzle.forEach((v, i) => {
        if (v !== 0) expect(v).toBe(built.solution[i]);
      });
    }
  });

  it('every tier hits its clue target across several seeds', () => {
    // The UI prints the exact clue number on the difficulty card, so this has to be reliable
    // rather than best-effort. If this ever fails, the card must show a range instead. (Measured
    // in the engine lane: every tier met its target on the first dig attempt in every run.)
    for (const difficulty of WINDOKU_DIFFICULTIES) {
      for (const seed of ['a', 'b', 'c']) {
        const generated = generateWindokuPuzzle(difficulty, { seed: `${seed}-${difficulty}` });
        expect(generated.metClueTarget).toBe(true);
        expect(generated.givens).toBe(givensForWindokuDifficulty(difficulty));
      }
    }
  });

  it('is deterministic for a given seed and independent across seeds', () => {
    const a1 = generateWindokuPuzzleForPlay('skilled', 'seed-one');
    const a2 = generateWindokuPuzzleForPlay('skilled', 'seed-one');
    const b = generateWindokuPuzzleForPlay('skilled', 'seed-two');

    expect(a1.puzzle).toEqual(a2.puzzle);
    expect(a1.solution).toEqual(a2.solution);
    expect(b.puzzle).not.toEqual(a1.puzzle);
  });

  it('returns copies, so mutating the board cannot corrupt the stored solution', () => {
    const built = generateWindokuPuzzleForPlay('novice', 'copies');
    const solutionBefore = [...built.solution];
    built.puzzle[0] = 9;
    expect(built.solution).toEqual(solutionBefore);
  });
});

describe('window geometry and its screen-reader announcements', () => {
  it('marks exactly the four engine windows, and only for windoku', () => {
    for (let i = 0; i < 81; i++) {
      expect(windowBoxForCell('classic', i)).toBe(-1);
      expect(windowBoxForCell('sudoku-x', i)).toBe(-1);
      // The board and the rules must agree cell for cell about where the windows are.
      expect(windowBoxForCell('windoku', i)).toBe(WBOX_OF[i]);
    }

    for (let w = 0; w < 4; w++) {
      for (const i of WINDOKU_BOX_CELLS[w]!) {
        expect(windowBoxForCell('windoku', i)).toBe(w);
      }
    }

    const inAnyWindow = new Set(WINDOKU_BOX_CELLS.flat());
    expect(inAnyWindow.size).toBe(36);
    for (let i = 0; i < 81; i++) {
      if (inAnyWindow.has(i)) continue;
      expect(windowBoxForCell('windoku', i)).toBe(-1);
    }
  });

  it('announces window membership, which a screen-reader player cannot otherwise perceive', () => {
    expect(windowAccessibilityPhrase('windoku', 10)).toBe('in a shaded box'); // window 0
    expect(windowAccessibilityPhrase('windoku', 70)).toBe('in a shaded box'); // window 3
    expect(windowAccessibilityPhrase('windoku', 0)).toBe(''); // a corner, outside every window
    expect(windowAccessibilityPhrase('windoku', 40)).toBe(''); // the centre, outside every window
    // Classic and Sudoku X announce nothing extra, so their labels are unchanged.
    expect(windowAccessibilityPhrase('classic', 10)).toBe('');
    expect(windowAccessibilityPhrase('sudoku-x', 10)).toBe('');
  });

  it('tolerates an out-of-range index rather than throwing at render time', () => {
    expect(windowBoxForCell('windoku', -1)).toBe(-1);
    expect(windowBoxForCell('windoku', 81)).toBe(-1);
  });

  it('the shade is suppressed on any state-showing cell and absent off-window', () => {
    expect(shouldTintWindow(0, false)).toBe(true);
    expect(shouldTintWindow(3, false)).toBe(true);
    expect(shouldTintWindow(0, true)).toBe(false);
    expect(shouldTintWindow(-1, false)).toBe(false);
  });
});

describe('windowEdgeFlags: the perimeter outline that survives highlight sweeps', () => {
  it('null off-window and on every non-Windoku board', () => {
    expect(windowEdgeFlags('windoku', 0)).toBeNull(); // r0c0 is outside all four windows
    expect(windowEdgeFlags('classic', 10)).toBeNull();
    expect(windowEdgeFlags('sudoku-x', 10)).toBeNull();
  });

  it('corners carry two sides, edge cells one, the centre none (window 0 pinned)', () => {
    // Window 0 spans rows 1-3 × cols 1-3 (0-indexed).
    expect(windowEdgeFlags('windoku', 10)).toEqual({ top: true, right: false, bottom: false, left: true }); // r1c1
    expect(windowEdgeFlags('windoku', 11)).toEqual({ top: true, right: false, bottom: false, left: false }); // r1c2
    expect(windowEdgeFlags('windoku', 20)).toEqual({ top: false, right: false, bottom: false, left: false }); // r2c2 centre
    expect(windowEdgeFlags('windoku', 30)).toEqual({ top: false, right: true, bottom: true, left: false }); // r3c3
  });

  it('every window contributes exactly 12 perimeter sides (4 windows × 4 sides × 3 cells)', () => {
    let sides = 0;
    for (let i = 0; i < 81; i++) {
      const flags = windowEdgeFlags('windoku', i);
      if (!flags) continue;
      sides += Number(flags.top) + Number(flags.right) + Number(flags.bottom) + Number(flags.left);
    }
    expect(sides).toBe(48);
  });

  it('a side is a perimeter side exactly when the neighbour is in no window (derived from WBOX_OF)', () => {
    for (let i = 0; i < 81; i++) {
      const flags = windowEdgeFlags('windoku', i);
      const own = windowBoxForCell('windoku', i);
      if (own < 0) {
        expect(flags).toBeNull();
        continue;
      }
      const r = Math.floor(i / 9);
      const c = i % 9;
      const neighbour = (nr: number, nc: number) =>
        nr >= 0 && nr <= 8 && nc >= 0 && nc <= 8 ? windowBoxForCell('windoku', nr * 9 + nc) : -1;
      expect(flags).toEqual({
        top: neighbour(r - 1, c) !== own,
        right: neighbour(r, c + 1) !== own,
        bottom: neighbour(r + 1, c) !== own,
        left: neighbour(r, c - 1) !== own,
      });
    }
  });
});

// The Logic hint used to be refused on Sudoku X by `supportsLogicHint` /
// `logicHintUnsupportedForVariant`, both of which lived here. The engine's `rateX` made the refusal
// wrong, so the helpers were deleted rather than left permanently answering "yes", and the tests
// that pinned the refusal went with them. What replaced them is real behaviour, covered where it
// now lives: `logicHint.test.ts` walks generated Sudoku X boards, and the store tests check that an
// X logic hint charges exactly what a classic one charges.

describe('player-facing rule copy (shared by setup screen, in-game menu and first-play rule card)', () => {
  it('classic line is pinned', () => {
    expect(CLASSIC_RULE_LINE).toBe('Fill every row, column, and 3×3 box with 1–9 — no repeats.');
  });

  it('each variant states its extra rule; classic has none', () => {
    expect(extraRuleLine('sudoku-x')).toBe('Both marked diagonals must also each contain 1–9.');
    expect(extraRuleLine('windoku')).toBe('The four shaded 3×3 boxes must also each contain 1–9.');
    expect(extraRuleLine('classic')).toBeNull();
  });
});

describe('Even/Odd: the app-side rule wiring', () => {
  const generated = generateEvenOddPuzzleForPlay('novice', 'app-eo');
  const marks = parityMarksFor('even-odd', generated.solution)!;

  it('is a playable variant, normalised from its id, with its own stats bucket', () => {
    expect(normalizePlayVariant('even-odd')).toBe('even-odd');
    expect(subVariantIdForVariant('even-odd')).toBe('even-odd:parity');
    expect(subVariantIdForVariant('even-odd')).not.toBe(subVariantIdForVariant('classic'));
  });

  it('derives marks from the solution — exactly the even cells, and 36 of them', () => {
    expect(marks).toHaveLength(81);
    for (let i = 0; i < 81; i++) expect(marks[i]).toBe(generated.solution[i]! % 2 === 0);
    expect(marks.filter(Boolean)).toHaveLength(36);
  });

  it('returns no marks for the other variants, so a caller cannot mark a classic board', () => {
    expect(parityMarksFor('classic', generated.solution)).toBeNull();
    expect(parityMarksFor('windoku', generated.solution)).toBeNull();
    expect(parityMarksFor('sudoku-x', generated.solution)).toBeNull();
  });

  it('generates a real puzzle at the measured clue count', () => {
    expect(generated.puzzle.filter((v) => v !== 0)).toHaveLength(26);
    expect(exactCluesForVariantDifficulty('even-odd', 'novice')).toBe(26);
    // The lowest ladder in the game, at every tier.
    for (const d of ['novice', 'skilled', 'advanced', 'expert', 'fiendish', 'ultimate'] as const) {
      expect(exactCluesForVariantDifficulty('even-odd', d)!).toBeLessThan(
        exactCluesForVariantDifficulty('windoku', d)!,
      );
    }
  });

  it('wins only when the parity is right, not merely when the digits fit', () => {
    expect(isVariantSolved({ variant: 'even-odd', puzzle: generated.solution, solution: generated.solution })).toBe(
      true,
    );
    const hole = generated.solution.slice();
    hole[0] = 0;
    expect(isVariantSolved({ variant: 'even-odd', puzzle: hole, solution: generated.solution })).toBe(false);
  });

  it('marks a wrong-parity entry as a conflict even with no clashing peer', () => {
    // An otherwise empty board: nothing to clash with, so only the parity rule can fire.
    const board = Array.from({ length: 81 }, () => 0);
    board[0] = marks[0] ? 1 : 2;
    const conflicts = conflictCellsForVariant('even-odd', board, { parityMarks: marks });
    expect(conflicts.has(0)).toBe(true);
    // Classic would see nothing wrong at all — this is the variant's own rule doing the work.
    expect(conflictCellsForVariant('classic', board).has(0)).toBe(false);
  });

  it('never offers a candidate of the wrong parity', () => {
    const board = generated.puzzle.slice();
    for (let i = 0; i < 81; i++) {
      if (board[i] !== 0) continue;
      for (const d of candidatesForVariantCell('even-odd', board, i, { parityMarks: marks })) {
        expect(d % 2 === 0).toBe(marks[i]);
      }
    }
  });

  it('without marks it under-reports rather than inventing conflicts', () => {
    // The safe direction: marking a correct cell red would be a lie, so a caller that cannot
    // supply marks gets the classic answer.
    const board = Array.from({ length: 81 }, () => 0);
    board[0] = marks[0] ? 1 : 2;
    expect(conflictCellsForVariant('even-odd', board).has(0)).toBe(false);
  });

  it('states both halves of the rule to the player', () => {
    const line = extraRuleLine('even-odd');
    expect(line).toBe(
      'Circled cells hold an even digit (2, 4, 6, 8); every other cell holds an odd one (1, 3, 5, 7, 9).',
    );
  });

  it('marks and announces parity per cell, both states', () => {
    const evenCell = marks.findIndex((m) => m);
    const oddCell = marks.findIndex((m) => !m);
    expect(isEvenCell('even-odd', marks, evenCell)).toBe(true);
    expect(isEvenCell('even-odd', marks, oddCell)).toBe(false);
    // Both are real constraints, so silence on either would be wrong.
    expect(parityAccessibilityPhrase('even-odd', marks, evenCell)).toBe('even digits only');
    expect(parityAccessibilityPhrase('even-odd', marks, oddCell)).toBe('odd digits only');
    // Off-variant, nothing is marked or announced.
    expect(isEvenCell('classic', marks, evenCell)).toBe(false);
    expect(parityAccessibilityPhrase('classic', marks, evenCell)).toBe('');
  });
});

describe('Killer: the app-side rule wiring', () => {
  // A hand-built two-cell cage board, so the assertions do not depend on pack contents.
  const cages = [
    { cells: [0, 1], sum: 5 },
    { cells: [2, 11], sum: 10 },
  ];
  const cageOf = Array.from({ length: 81 }, (_, i) =>
    i === 0 || i === 1 ? 0 : i === 2 || i === 11 ? 1 : -1,
  );

  it('is a playable variant with its own stats bucket', () => {
    expect(normalizePlayVariant('killer')).toBe('killer');
    expect(subVariantIdForVariant('killer')).toBe('killer:cages');
    expect(normalizePlayVariant('killer')).not.toBe('classic');
  });

  it('states both halves of the rule — the sum AND the no-repeat', () => {
    const line = extraRuleLine('killer');
    expect(line).toBe(
      'Each dotted cage adds up to the small number in its corner, and no digit repeats inside a cage.',
    );
  });

  it('advertises no clue count, because a Killer board has no given digits', () => {
    for (const d of ['novice', 'expert', 'ultimate'] as const) {
      expect(exactCluesForVariantDifficulty('killer', d)).toBeNull();
    }
  });

  it('draws a cage border exactly where the neighbour is a different cage', () => {
    // Cell 0 sits at the top-left: board edges above and left, cage-mate to the right.
    expect(cageEdgeFlags('killer', cageOf, 0)).toEqual({
      top: true,
      right: false,
      bottom: true,
      left: true,
    });
    // Cell 1 is the other half of that cage: open to the left, closed elsewhere.
    expect(cageEdgeFlags('killer', cageOf, 1)).toEqual({
      top: true,
      right: true,
      bottom: true,
      left: false,
    });
    // A vertical cage (2 above 11) is open downward from 2 and upward from 11.
    expect(cageEdgeFlags('killer', cageOf, 2)!.bottom).toBe(false);
    expect(cageEdgeFlags('killer', cageOf, 11)!.top).toBe(false);
  });

  it('never draws cages on another variant', () => {
    expect(cageEdgeFlags('classic', cageOf, 0)).toBeNull();
    expect(cageEdgeFlags('windoku', cageOf, 0)).toBeNull();
    expect(cageSumLabelForCell('classic', cages, cageOf, 0)).toBeNull();
  });

  it('prints each cage total once, in its top-left cell', () => {
    expect(cageSumLabelForCell('killer', cages, cageOf, 0)).toBe(5);
    expect(cageSumLabelForCell('killer', cages, cageOf, 1)).toBeNull();
    expect(cageSumLabelForCell('killer', cages, cageOf, 2)).toBe(10);
    expect(cageSumLabelForCell('killer', cages, cageOf, 11)).toBeNull();
    // Exactly one label per cage, wherever the cage was seeded.
    const labelled = Array.from({ length: 81 }, (_, i) =>
      cageSumLabelForCell('killer', cages, cageOf, i),
    ).filter((v) => v != null);
    expect(labelled).toHaveLength(cages.length);
  });

  it('announces the cage to screen readers — it is invisible without it', () => {
    expect(cageAccessibilityPhrase('killer', cages, cageOf, 0)).toBe('in a cage of 2 totalling 5');
    expect(cageAccessibilityPhrase('classic', cages, cageOf, 0)).toBe('');
  });

  it('flags a broken cage total, which classic cannot see at all', () => {
    const board = Array.from({ length: 81 }, () => 0);
    board[0] = 9; // the cage needs 5 across two cells: 9 makes it unreachable
    const conflicts = conflictCellsForVariant('killer', board, { cages, cageOf });
    expect(conflicts.has(0)).toBe(true);
    expect(conflictCellsForVariant('classic', board).has(0)).toBe(false);
  });

  it('candidates respect the cage arithmetic', () => {
    const board = Array.from({ length: 81 }, () => 0);
    // 5 across two cells is {1,4} or {2,3} — never 5 or more.
    expect(candidatesForVariantCell('killer', board, 0, { cages, cageOf })).toEqual([1, 2, 3, 4]);
    board[1] = 2;
    expect(candidatesForVariantCell('killer', board, 0, { cages, cageOf })).toEqual([3]);
  });

  it('without cages it falls back to classic rather than inventing a rule break', () => {
    const board = Array.from({ length: 81 }, () => 0);
    board[0] = 9;
    expect(conflictCellsForVariant('killer', board).has(0)).toBe(false);
  });
});
