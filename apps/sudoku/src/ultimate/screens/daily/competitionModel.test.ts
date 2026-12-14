import { getArchiveDateKeys } from '../../../services/dailyCalendarModel';
import type { DailyLeaderboardRow } from '../../../services/leaderboard';
import { formatRunTime, latestDayInMonth, nextDailyCountdown, penaltyLabel, runDetails, visibleStandings } from './competitionModel';

describe('selected daily challenge', () => {
  it('treats the selected month as the source of the playable date including partial months', () => {
    const available = getArchiveDateKeys('2026-08-03');
    expect(latestDayInMonth({ month: 8, year: 2026 }, available)).toBe('2026-08-03');
    expect(latestDayInMonth({ month: 7, year: 2026 }, available)).toBe('2026-07-31');
    expect(latestDayInMonth({ month: 6, year: 2026 }, available)).toBeUndefined();
  });

  it('counts down to the next UTC daily even just before the date changes', () => {
    expect(nextDailyCountdown(Date.parse('2026-07-31T23:59:59.500Z'))).toBe('1m');
    expect(nextDailyCountdown(Date.parse('2026-08-01T00:00:00.000Z'))).toBe('24h 0m');
    expect(nextDailyCountdown(Date.parse('2026-08-01T14:08:30.100Z'))).toBe('9h 52m');
  });

  it('uses the saved penalty, including different hint costs, without rounding up', () => {
    expect(formatRunTime(61_990)).toBe('01:01');
    expect(penaltyLabel(61_990, 136_990)).toBe('+01:15');
    expect(penaltyLabel(61_990, 61_990)).toBe('+00:00');
    expect(runDetails(1, 0)).toBe('1 mistake · 0 hints');
    expect(runDetails(0, 1)).toBe('0 mistakes · 1 hint');
  });

  it('distinguishes missing and invalid legacy fields from legitimate zeroes', () => {
    expect(formatRunTime(0)).toBe('00:00');
    expect(formatRunTime(undefined)).toBe('—');
    expect(formatRunTime(NaN)).toBe('—');
    expect(penaltyLabel(undefined, 29_000)).toBe('—');
    expect(penaltyLabel(70_000, 50_000)).toBe('—');
    expect(runDetails(undefined, -1)).toBe('');
    expect(runDetails(undefined, 1)).toBe('1 hint');
  });
});

function player(id: string, rank: number): DailyLeaderboardRow {
  return {
    utc_date: '2026-07-31', player_id: id, display_name: 'Same name', rank,
    score_ms: 120_000, raw_time_ms: 60_000, mistakes_count: 2, hints_used_count: 0,
    created_at: '2026-07-31T12:00:00Z',
  };
}

describe('ranked players', () => {
  const rows = [player('a', 1), player('b', 1), player('c', 3)];

  it('keeps the server ordering and ties and pins the player only when outside the visible rows', () => {
    const viewer = { id: 'c', row: player('c', 5) };
    expect(visibleStandings(rows, 2, viewer)).toEqual({ visible: rows.slice(0, 2), pinned: rows[2] });
    expect(visibleStandings(rows, 3, viewer)).toEqual({ visible: rows, pinned: null });
  });

  it('retains a verified rank beyond the top 100 without relying on the display name', () => {
    const row = player('me', 123);
    expect(visibleStandings(rows, 25, { id: 'me', row }).pinned).toBe(row);
    expect(visibleStandings(rows, 25, { id: 'another-id', row }).pinned).toBeNull();
    expect(visibleStandings(rows, 25, null).pinned).toBeNull();
  });
});
