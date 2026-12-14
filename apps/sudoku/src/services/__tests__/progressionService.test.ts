const mockSlots = new Map<string, object>();
let mockStatsBlocked = false;
const mockStatsRead = jest.fn(async () => {
  if (mockStatsBlocked) throw new Error('Guest statistics unavailable');
  return mockSlots.has('stats') ? { data: mockSlots.get('stats') } : null;
});
const mockWrite = jest.fn(async ({ slot, data }: { slot: string; data: object }) => {
  mockSlots.set(slot, data);
  return { ok: true };
});
jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({
    local: {
      read: async (_key: string, slot: string) => slot === 'stats' ? mockStatsRead() :
        mockSlots.has(slot) ? { data: mockSlots.get(slot) } : null,
      write: mockWrite,
    },
  }),
}));
jest.mock('../../state/usePlayerStore', () => ({ usePlayerStore: { getState: () => ({ deviceId: 'device' }) } }));

import { setAccountOwner } from '../accountScope';
import { refreshAchievements } from '../achievements';
import { loadLocalStats, recordRunAbandoned, recordRunCompleted } from '../stats';
import {
  changeScene, getAccountProgress, hasSolvedFreePlay, importAccountHistory, mergeAccountProgress,
  readProgressData, saveSkill, subscribeProgress,
} from '../progression';
import { emptyProgress, includeRun, progressCounts, sceneCollection } from '../progressionModel';

const now = Date.UTC(2026, 11, 14);
const goodRun = {
  mode: 'free' as const, variantId: 'killer', difficulty: 'novice', completedAtMs: now,
  hintsUsedCount: 1, mistakesCount: 1, puzzleKey: 'killer-1',
};

function legacyKiller(completedCount: number) {
  const run = {
    totalTimeMs: 0, totalSetCount: 0, totalClearCount: 0, totalNoteAddCount: 0,
    totalNoteRemoveCount: 0, totalMistakesCount: 0, totalHintsUsedCount: 0, hintBreakdown: {},
  };
  return {
    schemaVersion: 3, kind: 'sudoku_stats', updatedAtMs: now, updatedByDeviceId: 'device',
    devices: { device: {
      updatedAtMs: now, daily: { rankedCount: 0, replayCount: 0 }, buckets: {
        'free::killer::none::novice::0': {
          startedCount: completedCount, completedCount, abandonedCount: 0, completed: run, abandoned: run,
        },
      },
    } },
  };
}

afterEach(() => {
  setAccountOwner(null);
  mockSlots.clear();
  mockStatsRead.mockClear();
  mockStatsBlocked = false;
});

test('an initially absent guest stats slot cannot double-credit a fresh win after a reload', async () => {
  expect(progressCounts((await refreshAchievements()).progress, now).total).toBe(0);
  mockSlots.set('stats', legacyKiller(1));
  const result = await refreshAchievements({ runFacts: goodRun });
  expect(result.saved).toBe(true);
  expect(result.progress.guestBaseline).toBe(true);
  const reload = await refreshAchievements();
  expect(reload.progress.prior).toEqual({});
  expect(reload.newlyUnlocked).toEqual([]);
  expect(progressCounts(reload.progress, now)).toMatchObject({ total: 1, byType: { killer: 1 } });
  expect(mockStatsRead).toHaveBeenCalledTimes(1);
});

test('a blocked guest history read keeps independent rewards and retries without double-crediting a new win', async () => {
  mockSlots.set('stats', legacyKiller(24));
  mockSlots.set('achievements_v1', { v: 1, unlocked: { streak_30: { unlockedAtMs: 123 } } });
  mockStatsBlocked = true;
  const first = await refreshAchievements();
  expect(first.progress.guestBaseline).toBeUndefined();
  expect(first.state.unlocked.streak_30).toBeDefined();
  const next = await refreshAchievements({ runFacts: goodRun });
  expect(next.progress.guestBaseline).toBeUndefined();
  expect(progressCounts(next.progress, now).total).toBe(1);
  expect(next.state.unlocked.first_win).toBeDefined();

  // Storage recovers for the pending counters before Progress next refreshes.
  mockStatsBlocked = false;
  const run = { ...goodRun, zen: false, playTimeMs: 4000, setCount: 12, clearCount: 0,
    noteAddCount: 0, noteRemoveCount: 0, hintBreakdown: {} };
  await recordRunCompleted(run);
  await recordRunAbandoned(run);
  expect((await loadLocalStats()).devices.device?.buckets['free::killer::none::novice::0']?.completedCount).toBe(25);
  const retry = await refreshAchievements();
  expect(retry.progress.guestBaseline).toBe(true);
  expect(retry.progress.prior).toEqual({ 'device:killer': 24 });
  expect(retry.state.unlocked.specialist_killer).toBeDefined();
  expect(progressCounts((await refreshAchievements()).progress, now).total).toBe(25);
  setAccountOwner('other-player');
  expect(progressCounts((await refreshAchievements()).progress, now).total).toBe(0);
});

test('guest badges cannot be claimed by either account. Only verified old wins count once', async () => {
  mockSlots.set('achievements_v1', { v: 1, unlocked: { streak_30: { unlockedAtMs: 123 } } });
  await refreshAchievements({ runFacts: goodRun });
  setAccountOwner('player-1');
  await importAccountHistory('player-1', legacyKiller(24), []);
  await importAccountHistory('player-1', legacyKiller(24), []);
  const before = await getAccountProgress('player-1');
  expect(progressCounts(before, now).total).toBe(24);
  expect(before.badges.unlocked.streak_30).toBeUndefined();
  expect(before.badges.unlocked.specialist_killer).toBeUndefined();
  expect(before.badges.unlocked.zero_mistake_solve).toBeUndefined();
  const result = await refreshAchievements({ runFacts: goodRun });
  expect(result.newlyUnlocked.map(p => p.id).sort()).toEqual(['solves_25', 'specialist_killer']);
  expect(result.rewardSummary).toContain('Choose a Home scene');
  expect((await refreshAchievements({ runFacts: goodRun })).newlyUnlocked).toEqual([]);
  expect(progressCounts(await getAccountProgress('player-1'), now).total).toBe(25);
  setAccountOwner('player-2');
  expect((await refreshAchievements()).state.unlocked).toEqual({});
  setAccountOwner(null);
  expect((await readProgressData()).badges.unlocked.streak_30?.unlockedAtMs).toBe(123);
  expect(progressCounts(await readProgressData(), now).total).toBe(1);
  expect(mockSlots.get('achievements_v1')).toEqual({ v: 1, unlocked: { streak_30: { unlockedAtMs: 123 } } });
});

test('a pending completion keeps its original owner through profile changes', async () => {
  setAccountOwner('player-1');
  const task = refreshAchievements({ runFacts: goodRun });
  setAccountOwner('player-2');
  await task;
  expect(progressCounts(await getAccountProgress('player-1'), now).total).toBe(1);
  expect(progressCounts(await getAccountProgress('player-2'), now).total).toBe(0);
  expect(hasSolvedFreePlay('player-1', goodRun.puzzleKey)).toBe(true);
  expect(hasSolvedFreePlay('player-2', goodRun.puzzleKey)).toBe(false);
  expect(await changeScene('player-1', { pin: 'first-light' })).toBe(false);
});

test('solved Free Play cache follows cloud merges, owner isolation and reload', async () => {
  const remote = emptyProgress();
  const key = 'cloud-board';
  includeRun(remote, { ...goodRun, puzzleKey: key });
  await mergeAccountProgress('cloud-owner', remote);
  expect(hasSolvedFreePlay('cloud-owner', key)).toBe(true);
  expect(hasSolvedFreePlay(null, key)).toBe(false);
  mockSlots.set('progress_v2:account:phone', remote);
  await getAccountProgress('phone');
  expect(hasSolvedFreePlay('phone', key)).toBe(true);
});

test('malformed local progress stays untouched. Retry preserves a win after read recovery', async () => {
  setAccountOwner('read-error');
  const bad = { v: 2, solves: { 'free:previous': { at: 'corrupt' } } };
  mockSlots.set('progress_v2:account:read-error', bad);
  const result = await refreshAchievements({ runFacts: goodRun });
  expect(result.saved).toBe(false);
  expect(mockSlots.get('progress_v2:account:read-error')).toBe(bad);
  await expect(mergeAccountProgress('read-error', emptyProgress())).rejects.toThrow('Unrecognised progress');
  await expect(mergeAccountProgress('guest-a', { v: 2, solves: [] })).rejects.toThrow('Unrecognised progress');
  mockSlots.set('progress_v2:account:read-error', emptyProgress());
  const retried = await refreshAchievements();
  expect(retried.saved).toBe(true);
  expect(progressCounts(retried.progress, now).total).toBe(1);
});

test('simultaneous passes and a remote merge preserve distinct proof and notify only when state changes', async () => {
  setAccountOwner('player-1');
  const remote = emptyProgress();
  includeRun(remote, goodRun);
  await Promise.all([
    saveSkill('player-1', 'missing', true),
    mergeAccountProgress('player-1', remote),
    saveSkill('player-1', 'naked', true),
  ]);
  const listener = jest.fn();
  const stop = subscribeProgress(listener);
  try {
    const first = await saveSkill('player-1', 'hidden', true);
    expect(first.data.badges.unlocked.journey_singles).toBeDefined();
    expect(progressCounts(first.data, now).total).toBe(1);
    const other = await mergeAccountProgress('player-1', remote);
    expect(other).toEqual(first.data);
    expect(listener).toHaveBeenCalledTimes(1);
    await expect(mergeAccountProgress('player-1', { v: 3 })).rejects.toThrow('Unrecognised progress');
    expect(await getAccountProgress('player-1')).toEqual(first.data);
  } finally {
    stop();
  }
});

test('failed scene or skill writes report failure, leave no spent choice and can be retried', async () => {
  setAccountOwner('player-1');
  await importAccountHistory('player-1', legacyKiller(5), []);
  mockWrite.mockResolvedValueOnce({ ok: false });
  expect(await changeScene('player-1', { claim: 'cedar-mist' })).toBe(false);
  expect(sceneCollection(await getAccountProgress('player-1'), now).available).toBe(1);
  expect(await changeScene('player-1', { claim: 'cedar-mist' })).toBe(true);
  expect(sceneCollection(await getAccountProgress('player-1'), now).available).toBe(0);
  mockWrite.mockRejectedValueOnce(new Error('storage full'));
  await expect(saveSkill('player-1', 'cage', true)).rejects.toThrow('storage full');
  expect((await readProgressData()).passes.cage).toBeUndefined();
  expect((await saveSkill('player-1', 'cage', true)).data.passes.cage).toBeDefined();
});

test('ranked upload alone cannot invent a streak or override an earlier real Daily result', async () => {
  setAccountOwner('player-1');
  const daily = Array.from({ length: 7 }, (_, i) => {
    const utc_date = '2026-12-' + (i + 14);
    return { utc_date, raw_time_ms: 1000, created_at: utc_date + 'T12:00:00Z' };
  });
  await refreshAchievements({ runFacts: { ...goodRun, mode: 'daily', variantId: 'classic', dailyDateKey: '2026-12-14' } });
  await importAccountHistory('player-1', null, daily);
  await importAccountHistory('player-1', null, daily);
  const progress = await getAccountProgress('player-1');
  expect(progress.solves['daily:2026-12-14']?.at).toBe(now);
  expect(progressCounts(progress, now)).toMatchObject({ total: 7, daily: 7 });
  expect(progress.badges.unlocked.streak_7).toBeUndefined();
  expect(progress.badges.unlocked.daily_7).toBeDefined();
});
