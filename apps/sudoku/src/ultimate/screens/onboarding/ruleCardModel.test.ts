import { FLAGS_ALL_SEEN, FLAGS_NONE_SEEN } from './onboardingFlagsModel';
import { ruleCardContent, ruleCardFlagKey, ruleCardVariantFor, seenMapFromFlags } from './ruleCardModel';

describe('ruleCardVariantFor: which play variants carry a rule card', () => {
  it('sudoku-x and windoku do; classic does not', () => {
    expect(ruleCardVariantFor('sudoku-x')).toBe('sudoku-x');
    expect(ruleCardVariantFor('windoku')).toBe('windoku');
    expect(ruleCardVariantFor('classic')).toBeNull();
  });
});

describe('ruleCardFlagKey: each card retires its own persisted flag', () => {
  it('maps to the two dedicated flags', () => {
    expect(ruleCardFlagKey('sudoku-x')).toBe('ruleCardSudokuXSeen');
    expect(ruleCardFlagKey('windoku')).toBe('ruleCardWindokuSeen');
  });
});

describe('seenMapFromFlags', () => {
  it('fresh flags → neither card seen', () => {
    expect(seenMapFromFlags(FLAGS_NONE_SEEN)).toEqual({ 'sudoku-x': false, windoku: false });
  });

  it('all-seen flags → both cards seen', () => {
    expect(seenMapFromFlags(FLAGS_ALL_SEEN)).toEqual({ 'sudoku-x': true, windoku: true });
  });

  it('per-variant flags stay independent', () => {
    expect(seenMapFromFlags({ ...FLAGS_NONE_SEEN, ruleCardSudokuXSeen: true })).toEqual({
      'sudoku-x': true,
      windoku: false,
    });
  });
});

describe('ruleCardContent: copy is pinned', () => {
  it('Sudoku X card states normal rules plus the diagonal rule', () => {
    expect(ruleCardContent('sudoku-x')).toEqual({
      title: 'Sudoku X: the diagonals count',
      body: 'Normal Sudoku rules apply — plus: Both marked diagonals must also each contain 1–9.',
      dismissLabel: 'Dismiss Sudoku X rules',
    });
  });

  it('Windoku card states normal rules plus the shaded-box rule', () => {
    expect(ruleCardContent('windoku')).toEqual({
      title: 'Windoku: the shaded boxes count',
      body: 'Normal Sudoku rules apply — plus: The four shaded 3×3 boxes must also each contain 1–9.',
      dismissLabel: 'Dismiss Windoku rules',
    });
  });

  it('dismiss labels are unique (they are accessibility identities)', () => {
    expect(ruleCardContent('sudoku-x').dismissLabel).not.toBe(ruleCardContent('windoku').dismissLabel);
  });
});
