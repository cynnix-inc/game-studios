import { MISTAKE_DISPLAY_DEFAULT, MISTAKE_DISPLAY_VALUES } from '../../../services/settingsModel';
import { buildCellAccessibilityLabel } from './gridCellDisplay';
import { mistakeDisplayGating, solutionWrongCells } from './mistakeDisplayGating';
import { flashForMistake, wrongEntryFlashCell, type WrongEntryFlash } from './wrongEntryFlash';

// A fixed solution: row i is a shifted 1..9 so every row/column/box is valid.
const solution = Array.from({ length: 81 }, (_, i) => {
  const r = Math.floor(i / 9);
  const c = i % 9;
  return ((r * 3 + Math.floor(r / 3) + c) % 9) + 1;
});

function emptyGrid(): number[] {
  return Array.from({ length: 81 }, () => 0);
}

function noGivens(): boolean[] {
  return Array.from({ length: 81 }, () => false);
}

describe('mistakeDisplayGating: what each mode may show', () => {
  it("covers every persisted value (the settings model and this gate can't drift apart)", () => {
    for (const mode of MISTAKE_DISPLAY_VALUES) {
      expect(mistakeDisplayGating(mode)).toBeDefined();
    }
  });

  it("'collision' (the default) is exactly today's shipped behaviour: conflicts on, flash on, no solution marking", () => {
    expect(mistakeDisplayGating('collision')).toEqual({
      showConflicts: true,
      flashEnabled: true,
      markSolutionWrong: false,
    });
    // Belt and braces: the default the settings model hands out lands on that same behaviour.
    expect(mistakeDisplayGating(MISTAKE_DISPLAY_DEFAULT)).toEqual(mistakeDisplayGating('collision'));
  });

  it("'finished' shows no ambient wrongness UI at all", () => {
    expect(mistakeDisplayGating('finished')).toEqual({
      showConflicts: false,
      flashEnabled: false,
      markSolutionWrong: false,
    });
  });

  it("'full' adds persistent solution marking and EXPLICITLY retires the flash (persistent supersedes transient)", () => {
    expect(mistakeDisplayGating('full')).toEqual({
      showConflicts: true,
      flashEnabled: false,
      markSolutionWrong: true,
    });
  });
});

describe('solutionWrongCells: the persistent wrong set for full mode', () => {
  it('returns null unless the gating asks for solution marking', () => {
    const puzzle = emptyGrid();
    puzzle[5] = solution[5] === 9 ? 1 : 9; // a wrong entry that would otherwise be reported
    for (const mode of ['finished', 'collision'] as const) {
      expect(
        solutionWrongCells({ gating: mistakeDisplayGating(mode), puzzle, solution, givensMask: noGivens() }),
      ).toBeNull();
    }
  });

  it('collects exactly the non-given entries that differ from the solution', () => {
    const gating = mistakeDisplayGating('full');
    const puzzle = emptyGrid();
    const givens = noGivens();
    puzzle[0] = solution[0]!; // correct entry: not in the set
    puzzle[1] = solution[1] === 9 ? 1 : 9; // wrong entry: in the set
    puzzle[2] = solution[2] === 9 ? 1 : 9; // wrong but a GIVEN: never in the set
    givens[2] = true;
    // cell 3 left empty: not in the set
    const wrong = solutionWrongCells({ gating, puzzle, solution, givensMask: givens });
    expect(wrong).not.toBeNull();
    expect(Array.from(wrong!).sort((a, b) => a - b)).toEqual([1]);
  });

  it('an empty board yields an empty set (not null) in full mode', () => {
    const wrong = solutionWrongCells({
      gating: mistakeDisplayGating('full'),
      puzzle: emptyGrid(),
      solution,
      givensMask: noGivens(),
    });
    expect(wrong).not.toBeNull();
    expect(wrong!.size).toBe(0);
  });
});

/**
 * The full display matrix, composed the way GameScreen composes it: a cell shows the error
 * treatment iff (showConflicts && it is a rule conflict) OR (flashEnabled && the flash paints it)
 * OR (it is in the solution-wrong set). This mirrors SudokuGrid's hasConflict union exactly.
 */
describe('mode gating matrix: what a player sees per mode', () => {
  // The board scenario: cell 10 holds a rule-conflict entry (visible duplicate), cell 20 holds a
  // wrong-but-consistent entry (differs from the solution, breaks no visible rule), cell 30 holds
  // a correct entry.
  const conflictCell = 10;
  const wrongConsistentCell = 20;
  const correctCell = 30;

  const puzzle = emptyGrid();
  puzzle[conflictCell] = solution[conflictCell] === 9 ? 1 : 9;
  puzzle[conflictCell + 1] = puzzle[conflictCell]!; // duplicate in the same row → rule conflict
  puzzle[wrongConsistentCell] = solution[wrongConsistentCell] === 9 ? 1 : 9;
  puzzle[correctCell] = solution[correctCell]!;
  const givens = noGivens();

  // What the conflict detector would report for this board (the store keeps computing this in
  // every mode; only the DISPLAY is gated).
  const ruleConflicts = new Set<number>([conflictCell, conflictCell + 1]);

  function showsError(args: { mode: 'finished' | 'collision' | 'full'; cell: number; flash: WrongEntryFlash | null }): boolean {
    const gating = mistakeDisplayGating(args.mode);
    const flashCell = gating.flashEnabled
      ? wrongEntryFlashCell({ flash: args.flash, puzzle, solution, givensMask: givens })
      : null;
    const wrongSet = solutionWrongCells({ gating, puzzle, solution, givensMask: givens });
    return (gating.showConflicts && ruleConflicts.has(args.cell)) || flashCell === args.cell || !!wrongSet?.has(args.cell);
  }

  const liveFlash = flashForMistake(wrongConsistentCell, 0); // during the ~1.5s window

  it("'collision': conflict marked; wrong-but-consistent only during the flash; correct never", () => {
    expect(showsError({ mode: 'collision', cell: conflictCell, flash: null })).toBe(true);
    expect(showsError({ mode: 'collision', cell: wrongConsistentCell, flash: null })).toBe(false); // before
    expect(showsError({ mode: 'collision', cell: wrongConsistentCell, flash: liveFlash })).toBe(true); // during
    // After: the store retires the flash on expiry (clearWrongEntryFlash), so the frame is flash-less again.
    expect(showsError({ mode: 'collision', cell: wrongConsistentCell, flash: null })).toBe(false);
    expect(showsError({ mode: 'collision', cell: correctCell, flash: null })).toBe(false);
  });

  it("'finished': nothing is ever marked — not the conflict, not the flash window", () => {
    expect(showsError({ mode: 'finished', cell: conflictCell, flash: null })).toBe(false);
    expect(showsError({ mode: 'finished', cell: wrongConsistentCell, flash: liveFlash })).toBe(false);
    expect(showsError({ mode: 'finished', cell: correctCell, flash: null })).toBe(false);
  });

  it("'full': conflict AND wrong-but-consistent marked persistently (before, during and after the flash window); correct never", () => {
    expect(showsError({ mode: 'full', cell: conflictCell, flash: null })).toBe(true);
    expect(showsError({ mode: 'full', cell: wrongConsistentCell, flash: null })).toBe(true); // before/after
    expect(showsError({ mode: 'full', cell: wrongConsistentCell, flash: liveFlash })).toBe(true); // during
    expect(showsError({ mode: 'full', cell: correctCell, flash: null })).toBe(false);
  });

  describe('accessibility labels match what sighted players see, per mode', () => {
    function labelFor(mode: 'finished' | 'collision' | 'full', cell: number, flash: WrongEntryFlash | null): string {
      return buildCellAccessibilityLabel({
        index: cell,
        value: puzzle[cell] ?? 0,
        given: false,
        selected: false,
        hasConflict: showsError({ mode, cell, flash }),
      });
    }

    it("'finished': no conflict phrase anywhere, even on a rule-conflict cell", () => {
      expect(labelFor('finished', conflictCell, null)).not.toContain('conflict');
      expect(labelFor('finished', wrongConsistentCell, liveFlash)).not.toContain('conflict');
    });

    it("'collision': conflict phrase on the rule-conflict cell and on the flashing cell only", () => {
      expect(labelFor('collision', conflictCell, null)).toContain('conflict');
      expect(labelFor('collision', wrongConsistentCell, liveFlash)).toContain('conflict');
      expect(labelFor('collision', wrongConsistentCell, null)).not.toContain('conflict');
      expect(labelFor('collision', correctCell, null)).not.toContain('conflict');
    });

    it("'full': conflict phrase on every persistently marked cell, never on a correct one", () => {
      expect(labelFor('full', conflictCell, null)).toContain('conflict');
      expect(labelFor('full', wrongConsistentCell, null)).toContain('conflict');
      expect(labelFor('full', correctCell, null)).not.toContain('conflict');
    });
  });
});
