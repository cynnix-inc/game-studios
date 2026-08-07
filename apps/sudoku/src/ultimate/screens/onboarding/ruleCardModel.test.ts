import { FLAGS_ALL_SEEN, FLAGS_NONE_SEEN } from './onboardingFlagsModel';
import { ruleCardContent, ruleCardFlagKey, ruleCardVariantFor, seenMapFromFlags } from './ruleCardModel';

describe('ruleCardVariantFor: which play variants carry a rule card', () => {
  it('every variant with an extra rule does; classic does not', () => {
    expect(ruleCardVariantFor('sudoku-x')).toBe('sudoku-x');
    expect(ruleCardVariantFor('windoku')).toBe('windoku');
    expect(ruleCardVariantFor('even-odd')).toBe('even-odd');
    expect(ruleCardVariantFor('killer')).toBe('killer');
    expect(ruleCardVariantFor('classic')).toBeNull();
  });
});

describe('ruleCardFlagKey: each card retires its own persisted flag', () => {
  it('maps to the dedicated flags', () => {
    expect(ruleCardFlagKey('sudoku-x')).toBe('ruleCardSudokuXSeen');
    expect(ruleCardFlagKey('windoku')).toBe('ruleCardWindokuSeen');
    expect(ruleCardFlagKey('even-odd')).toBe('ruleCardEvenOddSeen');
    expect(ruleCardFlagKey('killer')).toBe('ruleCardKillerSeen');
  });

  it('no two variants share a flag — one dismissal must never retire another card', () => {
    const keys = (['sudoku-x', 'windoku', 'even-odd', 'killer'] as const).map(ruleCardFlagKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('seenMapFromFlags', () => {
  it('fresh flags → no card seen', () => {
    expect(seenMapFromFlags(FLAGS_NONE_SEEN)).toEqual({
      'sudoku-x': false,
      windoku: false,
      'even-odd': false,
      killer: false,
    });
  });

  it('all-seen flags → every card seen', () => {
    expect(seenMapFromFlags(FLAGS_ALL_SEEN)).toEqual({
      'sudoku-x': true,
      windoku: true,
      'even-odd': true,
      killer: true,
    });
  });

  it('per-variant flags stay independent', () => {
    expect(seenMapFromFlags({ ...FLAGS_NONE_SEEN, ruleCardSudokuXSeen: true })).toEqual({
      'sudoku-x': true,
      windoku: false,
      'even-odd': false,
      killer: false,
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

  it('Even/Odd card states both halves of the rule, not just the circles', () => {
    const c = ruleCardContent('even-odd');
    expect(c.title).toBe('Even/Odd: circles are even');
    expect(c.body).toBe(
      'Normal Sudoku rules apply — plus: Circled cells hold an even digit (2, 4, 6, 8); every other cell holds an odd one (1, 3, 5, 7, 9).',
    );
    expect(c.dismissLabel).toBe('Dismiss Even/Odd rules');
  });

  it('dismiss labels are unique (they are accessibility identities)', () => {
    const labels = (['sudoku-x', 'windoku', 'even-odd', 'killer'] as const).map((v) => ruleCardContent(v).dismissLabel);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
