import { buildCellAccessibilityLabel, resolveCellNotes } from './gridCellDisplay';

describe('resolveCellNotes (F8)', () => {
  it('shows the paid-for hint candidates even when the cell already has manual notes', () => {
    const manualNotes = new Set([1]);
    const hintCandidates = new Set([4, 7]);
    expect(resolveCellNotes({ manualNotes, hintCandidates })).toBe(hintCandidates);
  });

  it('falls back to manual notes when there is no hint', () => {
    const manualNotes = new Set([1]);
    expect(resolveCellNotes({ manualNotes, hintCandidates: null })).toBe(manualNotes);
  });

  it('falls back to auto candidates when the cell has no notes', () => {
    const autoNotes = new Set([2, 3]);
    expect(resolveCellNotes({ manualNotes: new Set(), autoNotes })).toBe(autoNotes);
  });

  it('ignores an empty hint set', () => {
    const manualNotes = new Set([5]);
    expect(resolveCellNotes({ manualNotes, hintCandidates: new Set() })).toBe(manualNotes);
  });
});

describe('buildCellAccessibilityLabel (F7)', () => {
  it('announces the digit of a given', () => {
    expect(buildCellAccessibilityLabel({ index: 22, value: 7, given: true, selected: false })).toBe(
      'Cell row 3, column 5, contains 7, given',
    );
  });

  it('distinguishes a player entry from a given', () => {
    expect(buildCellAccessibilityLabel({ index: 0, value: 4, given: false, selected: false })).toBe(
      'Cell row 1, column 1, contains 4, entered',
    );
  });

  it('announces an empty cell', () => {
    expect(buildCellAccessibilityLabel({ index: 80, value: 0, given: false, selected: false })).toBe('Cell row 9, column 9, empty');
  });

  it('announces notes in ascending order', () => {
    expect(buildCellAccessibilityLabel({ index: 10, value: 0, given: false, selected: false, notes: new Set([5, 1, 3]) })).toBe(
      'Cell row 2, column 2, empty, notes 1, 3, 5',
    );
  });

  it('announces conflict and selection', () => {
    expect(buildCellAccessibilityLabel({ index: 4, value: 9, given: false, selected: true, hasConflict: true })).toBe(
      'Cell row 1, column 5, contains 9, entered, conflict, selected',
    );
  });
});
