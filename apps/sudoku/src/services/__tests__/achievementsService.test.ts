const readMock = jest.fn();
const writeMock = jest.fn();

jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({
    local: {
      read: readMock,
      write: writeMock,
      clear: jest.fn(),
    },
    cloud: {
      pull: jest.fn(),
      push: jest.fn(),
    },
  }),
}));

const loadLocalStatsMock = jest.fn();
jest.mock('../stats', () => ({
  loadLocalStats: (...args: unknown[]) => loadLocalStatsMock(...args),
}));

const readDailyCompletionIndexMock = jest.fn();
jest.mock('../dailyCompletion', () => ({
  readDailyCompletionIndex: (...args: unknown[]) => readDailyCompletionIndexMock(...args),
}));

import { readAchievementsState, refreshAchievements } from '../achievements';
import { emptyProgress } from '../progressionModel';
import { hasUnsavedProgress } from '../progression';
import type { SudokuStatsV3 } from '../statsModel';

const NOW_MS = Date.UTC(2026, 7, 10, 15);

function emptyStats(): SudokuStatsV3 {
  return { schemaVersion: 3, kind: 'sudoku_stats', updatedAtMs: 0, updatedByDeviceId: 'device-a', devices: {} };
}

function noHistory() {
  loadLocalStatsMock.mockResolvedValue(emptyStats());
  readDailyCompletionIndexMock.mockResolvedValue({ v: 1, byDateKey: {} });
}

describe('readAchievementsState — fail-soft reads', () => {
  test('unreadable slot degrades to empty', async () => {
    readMock.mockRejectedValue(new Error('storage broken'));
    expect(await readAchievementsState()).toEqual({ v: 1, unlocked: {} });
  });

  test('corrupt slot degrades to empty', async () => {
    readMock.mockResolvedValue({ data: { v: 999, junk: true } });
    expect(await readAchievementsState()).toEqual({ v: 1, unlocked: {} });
  });

  test('valid slot round-trips', async () => {
    readMock.mockImplementation(async (_gameKey: string, slot: string) => slot === 'achievements_v1'
      ? { data: { v: 1, unlocked: { first_win: { unlockedAtMs: 123 } } } } : null);
    expect(await readAchievementsState()).toEqual({ v: 1, unlocked: { first_win: { unlockedAtMs: 123 } } });
  });
});

describe('refreshAchievements — lazy evaluation + persistence', () => {
  beforeEach(() => {
    writeMock.mockResolvedValue({ ok: true });
  });
  test('derives retroactive unlocks from history, persists them, and reports them as new', async () => {
    readMock.mockResolvedValue(null); // nothing persisted yet
    loadLocalStatsMock.mockResolvedValue(emptyStats());
    const t = Date.parse('2026-08-01T12:00:00.000Z');
    readDailyCompletionIndexMock.mockResolvedValue({ v: 1, byDateKey: { '2026-08-01': { completedAtMs: t } } });

    const res = await refreshAchievements({ nowMs: NOW_MS });

    expect(res.newlyUnlocked).toEqual(
      expect.arrayContaining([
        { id: 'first_win', unlockedAtMs: t },
        { id: 'first_daily', unlockedAtMs: t },
        { id: 'classic_win', unlockedAtMs: t },
      ]),
    );
    expect(res.newlyUnlocked).toHaveLength(3);
    expect(res.state.unlocked.first_daily).toEqual({ unlockedAtMs: t });

    expect(writeMock).toHaveBeenCalledTimes(1);
    expect(writeMock.mock.calls[0]?.[0]).toMatchObject({
      gameKey: 'sudoku',
      slot: 'progress_v2',
      data: { v: 2, badges: { v: 1, unlocked: {
        first_win: { unlockedAtMs: t }, first_daily: { unlockedAtMs: t }, classic_win: { unlockedAtMs: t },
      } }, solves: { 'daily:2026-08-01': { at: t, variant: 'classic', legacy: true } } },
    });
  });

  test('second refresh with everything already persisted unlocks nothing and writes nothing', async () => {
    const t = Date.parse('2026-08-01T12:00:00.000Z');
    readMock.mockResolvedValue({
      data: {
        ...emptyProgress(), guestBaseline: true,
        badges: { v: 1, unlocked: { first_win: { unlockedAtMs: t }, first_daily: { unlockedAtMs: t }, classic_win: { unlockedAtMs: t } } },
        solves: { 'daily:2026-08-01': { at: t, variant: 'classic', legacy: true } },
      },
    });
    loadLocalStatsMock.mockResolvedValue(emptyStats());
    readDailyCompletionIndexMock.mockResolvedValue({ v: 1, byDateKey: { '2026-08-01': { completedAtMs: t } } });

    const res = await refreshAchievements({ nowMs: NOW_MS });

    expect(res.newlyUnlocked).toEqual([]);
    expect(writeMock).not.toHaveBeenCalled();
    // Persisted timestamps stay exactly as first proven.
    expect(res.state.unlocked.first_win).toEqual({ unlockedAtMs: t });
  });

  test('win-time runFacts unlock forward-only badges (the integrator call)', async () => {
    readMock.mockResolvedValue(null);
    noHistory();
    const winMs = NOW_MS - 4_000;

    const res = await refreshAchievements({
      nowMs: NOW_MS,
      runFacts: {
        mode: 'free',
        variantId: 'sudoku-x',
        difficulty: 'novice',
        mistakesCount: 0,
        hintsUsedCount: 0,
        completedAtMs: winMs,
      },
    });

    const ids = res.newlyUnlocked.map((u) => u.id).sort();
    expect(ids).toEqual(['difficulty_novice', 'first_win', 'no_hint_solve', 'sudoku_x_win', 'zero_mistake_solve']);
    for (const u of res.newlyUnlocked) expect(u.unlockedAtMs).toBe(winMs);
    expect(writeMock).toHaveBeenCalledTimes(1);
  });

  test('an unwritable slot still returns the computed unlocks (fail-soft write)', async () => {
    readMock.mockResolvedValue(null);
    loadLocalStatsMock.mockResolvedValue(emptyStats());
    const t = Date.parse('2026-08-01T12:00:00.000Z');
    readDailyCompletionIndexMock.mockResolvedValue({ v: 1, byDateKey: { '2026-08-01': { completedAtMs: t } } });
    writeMock.mockRejectedValue(new Error('quota exceeded'));

    const res = await refreshAchievements({ nowMs: NOW_MS });

    expect(res.newlyUnlocked).toHaveLength(3);
    expect(res.state.unlocked.first_win).toEqual({ unlockedAtMs: t });
    expect(res.saved).toBe(false);
    expect(hasUnsavedProgress()).toBe(true);
    writeMock.mockResolvedValue({ ok: true });
    noHistory();
    const retry = await refreshAchievements({ nowMs: NOW_MS });
    expect(retry.saved).toBe(true);
    expect(retry.state.unlocked.first_win).toEqual({ unlockedAtMs: t });
    expect(hasUnsavedProgress()).toBe(false);
  });

  test('unreadable stats and daily index degrade to empty inputs, not a crash', async () => {
    readMock.mockResolvedValue(null);
    loadLocalStatsMock.mockRejectedValue(new Error('stats broken'));
    readDailyCompletionIndexMock.mockRejectedValue(new Error('index broken'));

    const res = await refreshAchievements({ nowMs: NOW_MS });

    expect(res.newlyUnlocked).toEqual([]);
    expect(res.state).toEqual({ v: 1, unlocked: {} });
    expect(writeMock).not.toHaveBeenCalled();
  });
});
