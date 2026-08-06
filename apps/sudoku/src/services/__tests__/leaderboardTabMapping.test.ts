import { viewNameForTab } from '../leaderboard';

describe('leaderboard tab -> server view mapping', () => {
  test('Score tab reads the score-ranked view', () => {
    expect(viewNameForTab('score')).toBe('daily_leaderboard_score_v1');
  });

  test('Raw Time tab reads the raw-time-ranked view', () => {
    expect(viewNameForTab('raw_time')).toBe('daily_leaderboard_raw_time_v1');
  });
});
