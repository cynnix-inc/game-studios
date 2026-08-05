import { computeDailyStreak, isSameDayCompletion, utcDateKeyFromMs } from './streakModel';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Completion recorded during its own UTC day (a real "played it today" entry). */
function sameDay(dateKey: string, hourUtc = 12): { completedAtMs: number } {
  return { completedAtMs: Date.parse(`${dateKey}T${String(hourUtc).padStart(2, '0')}:00:00.000Z`) };
}

/** Completion recorded on a later day (an archive replay). */
function archive(dateKey: string, playedOnKey: string): { completedAtMs: number } {
  void dateKey;
  return { completedAtMs: Date.parse(`${playedOnKey}T09:00:00.000Z`) };
}

describe('computeDailyStreak', () => {
  it('counts today as soon as today is completed (F19)', () => {
    const todayKey = '2026-08-05';
    expect(
      computeDailyStreak({
        todayKey,
        byDateKey: { [todayKey]: sameDay(todayKey) },
      }),
    ).toBe(1);
  });

  it('is 0 for a brand-new player with no completions', () => {
    expect(computeDailyStreak({ todayKey: '2026-08-05', byDateKey: {} })).toBe(0);
  });

  it('counts today plus the preceding consecutive days', () => {
    expect(
      computeDailyStreak({
        todayKey: '2026-08-05',
        byDateKey: {
          '2026-08-05': sameDay('2026-08-05'),
          '2026-08-04': sameDay('2026-08-04'),
          '2026-08-03': sameDay('2026-08-03'),
        },
      }),
    ).toBe(3);
  });

  it('does not break when today has not been played yet', () => {
    expect(
      computeDailyStreak({
        todayKey: '2026-08-05',
        byDateKey: {
          '2026-08-04': sameDay('2026-08-04'),
          '2026-08-03': sameDay('2026-08-03'),
        },
      }),
    ).toBe(2);
  });

  it('stops at the first missed day', () => {
    expect(
      computeDailyStreak({
        todayKey: '2026-08-05',
        byDateKey: {
          '2026-08-05': sameDay('2026-08-05'),
          // 2026-08-04 missed
          '2026-08-03': sameDay('2026-08-03'),
          '2026-08-02': sameDay('2026-08-02'),
        },
      }),
    ).toBe(1);
  });

  it('ignores archive completions, matching the on-screen promise (F21)', () => {
    // On Aug 5 the player back-fills Aug 4 and Aug 3 from the calendar.
    expect(
      computeDailyStreak({
        todayKey: '2026-08-05',
        byDateKey: {
          '2026-08-04': archive('2026-08-04', '2026-08-05'),
          '2026-08-03': archive('2026-08-03', '2026-08-05'),
        },
      }),
    ).toBe(0);
  });

  it('does not let an archive replay bridge a gap in real completions', () => {
    expect(
      computeDailyStreak({
        todayKey: '2026-08-05',
        byDateKey: {
          '2026-08-05': sameDay('2026-08-05'),
          '2026-08-04': archive('2026-08-04', '2026-08-05'),
          '2026-08-03': sameDay('2026-08-03'),
        },
      }),
    ).toBe(1);
  });

  it('walks across a month boundary', () => {
    expect(
      computeDailyStreak({
        todayKey: '2026-08-01',
        byDateKey: {
          '2026-08-01': sameDay('2026-08-01', 0),
          '2026-07-31': sameDay('2026-07-31', 23),
          '2026-07-30': sameDay('2026-07-30'),
        },
      }),
    ).toBe(3);
  });

  it('walks across a year boundary', () => {
    expect(
      computeDailyStreak({
        todayKey: '2027-01-01',
        byDateKey: {
          '2027-01-01': sameDay('2027-01-01'),
          '2026-12-31': sameDay('2026-12-31'),
        },
      }),
    ).toBe(2);
  });

  it('ignores entries with no usable timestamp', () => {
    expect(
      computeDailyStreak({
        todayKey: '2026-08-05',
        byDateKey: {
          '2026-08-05': {} as { completedAtMs?: number },
          '2026-08-04': { completedAtMs: Number.NaN },
        },
      }),
    ).toBe(0);
  });

  it('returns 0 for an unusable today key instead of looping', () => {
    expect(computeDailyStreak({ todayKey: 'not-a-date', byDateKey: {} })).toBe(0);
  });
});

describe('isSameDayCompletion', () => {
  it('accepts a completion at either edge of its UTC day', () => {
    expect(isSameDayCompletion('2026-08-05', { completedAtMs: Date.parse('2026-08-05T00:00:00.000Z') })).toBe(true);
    expect(isSameDayCompletion('2026-08-05', { completedAtMs: Date.parse('2026-08-05T23:59:59.999Z') })).toBe(true);
  });

  it('rejects a completion one millisecond into the next UTC day', () => {
    const nextDayStart = Date.parse('2026-08-05T00:00:00.000Z') + DAY_MS;
    expect(isSameDayCompletion('2026-08-05', { completedAtMs: nextDayStart })).toBe(false);
  });

  it('rejects missing entries', () => {
    expect(isSameDayCompletion('2026-08-05', undefined)).toBe(false);
    expect(isSameDayCompletion('2026-08-05', null)).toBe(false);
  });
});

describe('utcDateKeyFromMs', () => {
  it('formats as YYYY-MM-DD in UTC', () => {
    expect(utcDateKeyFromMs(Date.parse('2026-08-05T18:30:00.000Z'))).toBe('2026-08-05');
  });
});
