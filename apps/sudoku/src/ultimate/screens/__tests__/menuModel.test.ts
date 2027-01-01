import type { PlayerProfile } from '@cynnix-studios/game-foundation';

jest.mock('../../../services/backendConfig', () => ({
  isSupabaseConfigured: jest.fn(),
}));

import { isSupabaseConfigured } from '../../../services/backendConfig';
import {
  boardProgress, dailyButtonContent, dailyDateLabel, freePlayPreview, shouldShowSignInButton, spokenCountdown, variantHomeTitle,
} from '../menuModel';

it('shows the actual box around a player entry and counts progress over the whole board', () => {
  const puzzle = Array<string>(81).fill('.');
  puzzle[1] = '9';
  puzzle[33] = '1';
  puzzle[43] = '5';
  puzzle[53] = '2';
  const mask = puzzle.map((_, index) => index === 1 || index === 33);
  const preview = freePlayPreview(puzzle.join(''), mask);
  expect(preview?.cells.map((cell) => cell.digit)).toEqual([1, 0, 0, 0, 5, 0, 0, 0, 2]);
  expect(preview?.cells[0]?.given).toBe(true);
  expect(preview?.cells[4]?.given).toBe(false);
  expect(preview).toMatchObject({ filled: 2, blankCount: 79 });
});

it('shows no invented entries on a blank board and omits malformed previews', () => {
  const mask = Array<boolean>(81).fill(false);
  expect(freePlayPreview('.'.repeat(81), mask)?.cells).toEqual(Array(9).fill({ digit: 0, given: false }));
  expect(freePlayPreview('corrupt', mask)).toBeNull();
  expect(freePlayPreview('.'.repeat(81), [])).toBeNull();
});

it('counts only player entries toward progress, including on boards with no clues', () => {
  const mask = Array.from({ length: 81 }, (_, i) => i < 40);
  const puzzle = mask.map(given => given ? 1 : 0);
  expect(boardProgress(puzzle, mask)).toEqual({ filled: 0, blankCount: 41, percent: 0 });
  puzzle.fill(1, 40, 43);
  expect(boardProgress(puzzle, mask)).toEqual({ filled: 3, blankCount: 41, percent: 7 });
  expect(boardProgress(puzzle.fill(1), mask.fill(false))).toEqual({ filled: 81, blankCount: 81, percent: 100 });
});

const mockIsConfigured = isSupabaseConfigured as jest.MockedFunction<typeof isSupabaseConfigured>;

const guestProfile: PlayerProfile = { mode: 'guest', guestId: 'g-1', displayName: 'Guest' };
const supabaseProfile: PlayerProfile = { mode: 'supabase', userId: 'u-1', email: 'a@b.c', displayName: 'A' };

describe('shouldShowSignInButton (menu sign-in CTA)', () => {
  test('hidden when Supabase is not configured (guests just play)', () => {
    mockIsConfigured.mockReturnValue(false);
    expect(shouldShowSignInButton(null)).toBe(false);
    expect(shouldShowSignInButton(guestProfile)).toBe(false);
  });

  test('shown for signed-out players when Supabase is configured', () => {
    mockIsConfigured.mockReturnValue(true);
    expect(shouldShowSignInButton(null)).toBe(true);
    expect(shouldShowSignInButton(guestProfile)).toBe(true);
  });

  test('hidden for signed-in players regardless of configuration', () => {
    mockIsConfigured.mockReturnValue(true);
    expect(shouldShowSignInButton(supabaseProfile)).toBe(false);
  });
});

describe('Home wording', () => {
  it('names a saved game the way the setup screen does', () => {
    expect(variantHomeTitle('classic')).toBe('Classic Sudoku');
    expect(variantHomeTitle('killer')).toBe('Killer Sudoku');
    expect(variantHomeTitle('even-odd')).toBe('Even/Odd Sudoku');
    expect(variantHomeTitle('sudoku-x')).toBe('Sudoku X');
    expect(variantHomeTitle('windoku')).toBe('Windoku');
    expect(variantHomeTitle(undefined)).toBe('Classic Sudoku');
  });

  it('writes the Daily date short for the eye and long for the ear', () => {
    expect(dailyDateLabel('2026-12-14')).toBe('Dec 14');
    expect(dailyDateLabel('2026-01-05', true)).toBe('January 5');
    expect(dailyDateLabel('nonsense')).toBe('');
  });

  it('speaks the countdown in words', () => {
    expect(spokenCountdown('9h 12m')).toBe('9 hours 12 minutes');
    expect(spokenCountdown('1h 0m')).toBe('1 hour 0 minutes');
    expect(spokenCountdown('45m')).toBe('45 minutes');
  });

  it('keeps the date, level and countdown together on the Daily button', () => {
    expect(dailyButtonContent({ status: 'play', pending: false, dateKey: '2026-12-14', difficulty: 'novice', countdown: '9h 12m' }))
      .toEqual({
        title: 'Daily Challenge',
        detail: 'Novice · Next puzzle in 9h 12m',
        date: 'Dec 14',
        spoken: 'Daily Challenge, Novice, next puzzle in 9 hours 12 minutes, December 14',
      });
    expect(dailyButtonContent({ status: 'completed', pending: false, dateKey: '2026-12-14', difficulty: 'expert', streak: 2, countdown: '1m' }))
      .toMatchObject({ title: 'Daily solved', detail: 'Expert · 2-day streak · Next puzzle in 1m' });
    expect(dailyButtonContent({ status: 'resume', pending: false, dateKey: '2026-12-14', countdown: '5m' }).title).toBe('Resume Daily');
    expect(dailyButtonContent({ status: 'play', pending: true, dateKey: '2026-12-14', countdown: '5m' }).title).toBe('Opening…');
  });

  it('counts "12 of 50" over the squares that were empty at the start', () => {
    // 31 clues, 12 entries by the player: 50 squares were empty at the start.
    const puzzle = Array<string>(81).fill('.');
    const mask = Array<boolean>(81).fill(false);
    for (let i = 0; i < 31; i++) { puzzle[i] = '1'; mask[i] = true; }
    for (let i = 31; i < 43; i++) puzzle[i] = '2';
    expect(freePlayPreview(puzzle.join(''), mask)).toMatchObject({ filled: 12, blankCount: 50 });
  });
});
