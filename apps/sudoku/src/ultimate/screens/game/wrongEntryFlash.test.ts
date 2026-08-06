import { WRONG_ENTRY_FLASH_MS, flashForMistake, isFlashExpired, wrongEntryFlashCell } from './wrongEntryFlash';

function emptyGrid(): number[] {
  return Array.from({ length: 81 }, () => 0);
}

function noGivens(): boolean[] {
  return Array.from({ length: 81 }, () => false);
}

describe('flashForMistake', () => {
  it('stamps the offending cell and retires WRONG_ENTRY_FLASH_MS later', () => {
    const flash = flashForMistake(40, 10_000);
    expect(flash.cell).toBe(40);
    expect(flash.untilMs).toBe(10_000 + WRONG_ENTRY_FLASH_MS);
  });
});

describe('isFlashExpired: the stale-timer guard', () => {
  it('no flash counts as expired', () => {
    expect(isFlashExpired(null, 0)).toBe(true);
  });

  it('holds until its own expiry, then releases', () => {
    const flash = flashForMistake(3, 10_000);
    expect(isFlashExpired(flash, flash.untilMs - 1)).toBe(false);
    expect(isFlashExpired(flash, flash.untilMs)).toBe(true);
  });

  it('an EARLIER flash expiry never releases a newer flash (stale timers are harmless)', () => {
    const older = flashForMistake(3, 10_000);
    const newer = flashForMistake(9, 10_800);
    // The older flash's timer fires with the older expiry as "now": the newer flash stays.
    expect(isFlashExpired(newer, older.untilMs)).toBe(false);
  });
});

describe('wrongEntryFlashCell: the red only shows while the wrong entry is still there', () => {
  const solution = Array.from({ length: 81 }, (_, i) => (i % 9) + 1);

  function wrongPuzzleAt(cell: number): number[] {
    const puzzle = emptyGrid();
    puzzle[cell] = solution[cell] === 9 ? 1 : 9;
    return puzzle;
  }

  it('paints the flashed cell while it still holds a wrong entry', () => {
    const flash = flashForMistake(12, 0);
    expect(wrongEntryFlashCell({ flash, puzzle: wrongPuzzleAt(12), solution, givensMask: noGivens() })).toBe(12);
  });

  it('paints nothing without a flash', () => {
    expect(wrongEntryFlashCell({ flash: null, puzzle: wrongPuzzleAt(12), solution, givensMask: noGivens() })).toBeNull();
  });

  it('stops the moment the entry is cleared (undo/clear)', () => {
    const flash = flashForMistake(12, 0);
    expect(wrongEntryFlashCell({ flash, puzzle: emptyGrid(), solution, givensMask: noGivens() })).toBeNull();
  });

  it('stops the moment the entry is corrected', () => {
    const flash = flashForMistake(12, 0);
    const puzzle = emptyGrid();
    puzzle[12] = solution[12]!;
    expect(wrongEntryFlashCell({ flash, puzzle, solution, givensMask: noGivens() })).toBeNull();
  });

  it('never paints a given, even from inconsistent state', () => {
    const flash = flashForMistake(12, 0);
    const givens = noGivens();
    givens[12] = true;
    expect(wrongEntryFlashCell({ flash, puzzle: wrongPuzzleAt(12), solution, givensMask: givens })).toBeNull();
  });
});
