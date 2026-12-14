import {
  readChallengeDay,
  SHARE_GRID_BLOCKS,
  buildDailyShareText,
  buildShareGridLines,
  buildShareSummaryLine,
  type DailyShareInput,
} from './dailyShareText';

/** Mask where the first `givensPerBox` squares of every 3x3 box were given. */
function maskWithGivensPerBox(givensPerBox: number): boolean[] {
  const mask = new Array<boolean>(81).fill(false);
  for (let box = 0; box < 9; box++) {
    const baseRow = Math.floor(box / 3) * 3;
    const baseCol = (box % 3) * 3;
    let placed = 0;
    for (let r = 0; r < 3 && placed < givensPerBox; r++) {
      for (let c = 0; c < 3 && placed < givensPerBox; c++) {
        mask[(baseRow + r) * 9 + baseCol + c] = true;
        placed++;
      }
    }
  }
  return mask;
}

const BASE: DailyShareInput = {
  dateKey: '2026-08-05',
  difficultyLabel: 'Skilled',
  elapsedMs: 7 * 60_000 + 42_000,
  mistakes: 0,
  hintsUsed: 0,
  givensMask: maskWithGivensPerBox(4),
};

describe('buildDailyShareText', () => {
  it('produces the same block for the same run', () => {
    expect(buildDailyShareText(BASE)).toBe(buildDailyShareText({ ...BASE }));
  });

  it('reads as a spoiler-free result block', () => {
    expect(buildDailyShareText(BASE)).toBe(
      ['Ultimate Sudoku — Daily 2026-08-05', 'Skilled · 07:42 · no mistakes · no hints', '🟨🟨🟨', '🟨🟨🟨', '🟨🟨🟨', 'https://sudoku.cynnix.com/?daily=2026-08-05'].join('\n'),
    );
  });

  it('ends with the site URL', () => {
    expect(buildDailyShareText(BASE).endsWith('https://sudoku.cynnix.com/?daily=2026-08-05')).toBe(true);
  });

  it('never leaks a digit through the picture', () => {
    // The picture is the only part derived from the board. Whatever the puzzle was, those three
    // lines contain nothing but blocks.
    for (const givens of [0, 1, 3, 4, 6, 7, 9]) {
      const lines = buildShareGridLines(maskWithGivensPerBox(givens));
      expect(lines).toHaveLength(3);
      for (const line of lines) {
        expect(Array.from(line)).toHaveLength(3);
        for (const block of Array.from(line)) expect(SHARE_GRID_BLOCKS).toContain(block);
        expect(line).not.toMatch(/[0-9]/);
      }
    }
  });

  it('cannot be handed the solution at all', () => {
    // Guard against a future signature change: the only board input is the mask.
    const keys = Object.keys(BASE).sort();
    expect(keys).toEqual(['dateKey', 'difficultyLabel', 'elapsedMs', 'givensMask', 'hintsUsed', 'mistakes']);
  });

  it('shades a box by how much of it the player filled in', () => {
    // 9 givens in a box = the player filled none of it.
    expect(buildShareGridLines(maskWithGivensPerBox(9))[0]).toBe('⬜⬜⬜');
    // 4 givens = 5 squares filled by the player.
    expect(buildShareGridLines(maskWithGivensPerBox(4))[0]).toBe('🟨🟨🟨');
    // No givens at all = the whole box was the player's work.
    expect(buildShareGridLines(maskWithGivensPerBox(0))[0]).toBe('🟧🟧🟧');
  });

  it('omits the picture rather than guessing when the mask is not a full board', () => {
    expect(buildShareGridLines([true, false])).toEqual([]);
    const text = buildDailyShareText({ ...BASE, givensMask: [true, false] });
    expect(text).toBe(['Ultimate Sudoku — Daily 2026-08-05', 'Skilled · 07:42 · no mistakes · no hints', 'https://sudoku.cynnix.com/?daily=2026-08-05'].join('\n'));
  });
});

describe('buildShareSummaryLine', () => {
  it('counts a single mistake and hint in the singular', () => {
    expect(buildShareSummaryLine({ difficultyLabel: 'Novice', elapsedMs: 61_000, mistakes: 1, hintsUsed: 1 })).toBe(
      'Novice · 01:01 · 1 mistake · 1 hint',
    );
  });

  it('says "no mistakes" rather than 0', () => {
    expect(buildShareSummaryLine({ difficultyLabel: 'Ultimate', elapsedMs: 0, mistakes: 0, hintsUsed: 3 })).toBe(
      'Ultimate · 00:00 · no mistakes · 3 hints',
    );
  });

  it('keeps counting past an hour instead of wrapping', () => {
    expect(buildShareSummaryLine({ difficultyLabel: 'Expert', elapsedMs: 65 * 60_000 + 5_000, mistakes: 2, hintsUsed: 0 })).toBe(
      'Expert · 65:05 · 2 mistakes · no hints',
    );
  });

  it('never reports negative time', () => {
    expect(buildShareSummaryLine({ difficultyLabel: 'Novice', elapsedMs: -5_000, mistakes: 0, hintsUsed: 0 })).toContain('00:00');
  });
});

describe('Daily links', () => {
  it('selects the shared puzzle, including archive and current boundary dates', () => {
    for (const day of ['2026-07-06', '2026-11-08', '2026-12-10']) {
      expect(readChallengeDay('?daily=' + day, '2026-12-10')).toBe(day);
    }
  });

  it.each(['', '2026-07-05', '2026-12-11', '2026-11-31', '2026-10-00', '2026-8-1', '2026-11-01x'])(
    'ignores invalid or unavailable dates (%s)', (day) => {
      expect(readChallengeDay('?daily=' + day, '2026-12-10')).toBeNull();
    },
  );
});

it('labels a replay and distinguishes the adjusted score from raw time without suggesting a rank', () => {
  const text = buildDailyShareText({ ...BASE, replay: true, scoreMs: BASE.elapsedMs + 30_000, hintsUsed: 1 });
  expect(text).toContain('Daily 2026-08-05 · Replay');
  expect(text).toContain('Skilled · 07:42 · no mistakes · 1 hint');
  expect(text).toContain('Score 08:12');
  expect(text).not.toMatch(/rank/i);
});
