import { resultSummary } from './resultSummary';

const cleanWin = { isComplete: true, mistakes: 0, hintsUsedCount: 0, zenModeEnabled: false, timeLabel: '00:55' };

it('shows one accomplishment and a concise summary of the actual run', () => {
  expect(resultSummary(cleanWin)).toEqual({
    headline: 'Flawless!',
    mistakes: 'No mistakes.',
    hints: 'No hints.',
    time: '0:55',
  });
  expect(resultSummary({ ...cleanWin, hintsUsedCount: 1 })).toMatchObject({ headline: 'Flawless!', hints: '1 hint.' });
  expect(resultSummary({ ...cleanWin, mistakes: 1 })).toMatchObject({ headline: 'No Help Needed!', mistakes: '1 mistake.' });
  expect(resultSummary({ ...cleanWin, mistakes: 2, hintsUsedCount: 3, timeLabel: '102:03' })).toEqual({
    headline: 'Puzzle Complete!',
    mistakes: '2 mistakes.',
    hints: '3 hints.',
    time: '102:03',
  });
});

it('never celebrates a failed run and leaves the clock out of Zen', () => {
  expect(resultSummary({ ...cleanWin, isComplete: false, mistakes: 3 }).headline).toBe('Game Over');
  expect(resultSummary({ ...cleanWin, zenModeEnabled: true }).time).toBeNull();
});
