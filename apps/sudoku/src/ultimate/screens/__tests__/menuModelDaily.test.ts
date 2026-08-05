jest.mock('../../../services/backendConfig', () => ({
  isSupabaseConfigured: jest.fn(() => false),
}));

import { dailyCardStatus, shouldClearStoreRunStatsFlag } from '../menuModel';

const TODAY = '2026-08-05';
const YESTERDAY = '2026-08-04';

describe('dailyCardStatus (Daily card action on the menu)', () => {
  it('offers Play when there is no save', () => {
    expect(dailyCardStatus({ todayKey: TODAY, completedToday: false, saved: null })).toBe('play');
  });

  it('offers Resume for a paused daily from today', () => {
    expect(
      dailyCardStatus({
        todayKey: TODAY,
        completedToday: false,
        saved: { mode: 'daily', dailyDateKey: TODAY, runStatus: 'paused' },
      }),
    ).toBe('resume');
  });

  it('offers Play (not Resume) after today’s daily was failed (F23)', () => {
    expect(
      dailyCardStatus({
        todayKey: TODAY,
        completedToday: false,
        saved: { mode: 'daily', dailyDateKey: TODAY, runStatus: 'failed' },
      }),
    ).toBe('play');
  });

  it('shows Completed once today is in the completion index', () => {
    expect(
      dailyCardStatus({
        todayKey: TODAY,
        completedToday: true,
        saved: { mode: 'daily', dailyDateKey: TODAY, runStatus: 'paused' },
      }),
    ).toBe('completed');
  });

  it('ignores a daily save from another day', () => {
    expect(
      dailyCardStatus({
        todayKey: TODAY,
        completedToday: false,
        saved: { mode: 'daily', dailyDateKey: YESTERDAY, runStatus: 'paused' },
      }),
    ).toBe('play');
  });

  it('ignores a free-play save', () => {
    expect(
      dailyCardStatus({
        todayKey: TODAY,
        completedToday: false,
        saved: { mode: 'free', runStatus: 'paused' },
      }),
    ).toBe('play');
  });
});

describe('shouldClearStoreRunStatsFlag (abandon double-count guard)', () => {
  it('clears the flag when the store still holds the same abandoned run (F15)', () => {
    expect(
      shouldClearStoreRunStatsFlag({
        savedRunId: 'run-1',
        storeRunId: 'run-1',
        storeStatsStartedCounted: true,
        storeRunStatus: 'paused',
      }),
    ).toBe(true);
  });

  it('leaves an unrelated run in the store alone', () => {
    expect(
      shouldClearStoreRunStatsFlag({
        savedRunId: 'run-1',
        storeRunId: 'run-2',
        storeStatsStartedCounted: true,
        storeRunStatus: 'paused',
      }),
    ).toBe(false);
  });

  it('does nothing when the store never counted the run as started', () => {
    expect(
      shouldClearStoreRunStatsFlag({
        savedRunId: 'run-1',
        storeRunId: 'run-1',
        storeStatsStartedCounted: false,
        storeRunStatus: 'paused',
      }),
    ).toBe(false);
  });

  it('does nothing for a terminal run (the store never re-records it)', () => {
    for (const storeRunStatus of ['completed', 'failed'] as const) {
      expect(
        shouldClearStoreRunStatsFlag({
          savedRunId: 'run-1',
          storeRunId: 'run-1',
          storeStatsStartedCounted: true,
          storeRunStatus,
        }),
      ).toBe(false);
    }
  });

  it('treats a legacy save with no run id as the current run', () => {
    expect(
      shouldClearStoreRunStatsFlag({
        savedRunId: undefined,
        storeRunId: 'run-9',
        storeStatsStartedCounted: true,
        storeRunStatus: 'running',
      }),
    ).toBe(true);
  });
});
