/**
 * Regression tests for two ways signed-in sync could destroy or leak player data:
 *  - a queue uploaded as one document lost scores or transferred them to another account;
 *  - local data left by a previous account was pushed into the next account that signed in.
 */

const storage = new Map<string, string>();
const fetchWithTimeoutMock = jest.fn();
const getAccessSessionMock = jest.fn();
let rejectBoardWrite = false;

jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({
    local: {
      read: async (gameKey: string, slot = 'main') => {
        const raw = storage.get(`cynnix.save.${gameKey}.${slot}`);
        if (!raw) return null;
        try {
          return JSON.parse(raw) as unknown;
        } catch {
          return null;
        }
      },
      write: async (save: { gameKey: string; slot: string; data: unknown }) => {
        if (rejectBoardWrite && save.slot.startsWith('boards_v2:')) return { ok: false };
        const updatedAtMs = Date.now();
        storage.set(`cynnix.save.${save.gameKey}.${save.slot}`, JSON.stringify({ ...save, updatedAtMs }));
        return { ok: true, updatedAtMs };
      },
      clear: async (gameKey: string, slot = 'main') => {
        storage.delete(`cynnix.save.${gameKey}.${slot}`);
      },
    },
    cloud: { pull: async () => undefined, push: async () => undefined },
  }),
  fetchWithTimeout: (...args: unknown[]) => fetchWithTimeoutMock(...args),
}));

jest.mock('@cynnix-studios/supabase', () => ({
  getSupabasePublicEnv: () => ({ url: 'https://example.supabase.co', anonKey: 'anon-key' }),
  createTypedSupabaseClient: () => {
    throw new Error('not configured in tests');
  },
}));

jest.mock('../auth', () => ({
  getStoredAccessSession: (...args: unknown[]) => getAccessSessionMock(...args),
}));

import {
  accountSyncState,
  mergePendingDailySubmissionsQueues,
  parsePendingDailySubmissionsQueue,
  syncSignedInSaveSlotsOnce,
} from '../cloudSaveSync';
import { OWNED_PENDING_SLOT } from '../leaderboard';
import { setAccountOwner } from '../accountScope';
import { accountBoards, saveBoard, selectSavedCopy, reserveBoard, releaseBoard } from '../boardSlots';
import { readDailyCompletionIndex, markDailyCompleted } from '../dailyCompletion';
import { readFreePlayGames, saveService } from '../saves';
import { recordPersonalBest, readPersonalBests } from '../personalBests';
import { getAccountProgress, saveSkill, updateProgress } from '../progression';
import type { AccountSnapshot, StoredValue } from '../accountSyncTransport';
import type { BoardDocument } from '../boardVersions';

const GAME_KEY = 'sudoku';
const PENDING_KEY = `cynnix.save.${GAME_KEY}.pending_daily_submissions`;
const OWNED_PENDING_KEY = `cynnix.save.${GAME_KEY}.${OWNED_PENDING_SLOT}`;
const MAIN_KEY = `cynnix.save.${GAME_KEY}.main`;
const STATS_KEY = `cynnix.save.${GAME_KEY}.stats`;
const OWNER_KEY = `cynnix.save.${GAME_KEY}.sync_owner_v1`;

const TODAY = new Date().toISOString().slice(0, 10);

function writeLocal(key: string, data: unknown): void {
  storage.set(key, JSON.stringify({ gameKey: GAME_KEY, slot: 'x', data, updatedAtMs: 1 }));
}

function readLocalData(key: string): unknown {
  const raw = storage.get(key);
  return raw ? (JSON.parse(raw) as { data: unknown }).data : undefined;
}


const playerA = 'user-A';
const playerB = 'user-B';
const local = saveService.local;
let cloud: AccountSnapshot;
let intercept: ((slot: string) => Promise<void>) | undefined;
let badReceipt = false;
let disconnectAfterWrite = false;

function login(owner: string | null) {
  setAccountOwner(owner);
  getAccessSessionMock.mockResolvedValue(owner ? { token: owner + '-token', userId: owner } : null);
}

function installCloud(owner: string) {
  cloud = { owner, today: TODAY, legacy: {}, daily: [], slots: {} };
  fetchWithTimeoutMock.mockImplementation(async (url: string, init: { body: string; headers: { authorization: string } }) => {
    if (init.headers.authorization !== 'Bearer ' + owner + '-token') throw new Error('Wrong token');
    const response = (data: unknown) => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(data)) });
    if (url.endsWith('/sudoku_v2_snapshot')) return response(cloud);
    if (!url.endsWith('/sudoku_v2_cas')) throw new Error('Unexpected save route');
    const { p_slot: slot, p_revision: expected, p_value: value } = JSON.parse(init.body) as {
      p_slot: string; p_revision: number; p_value: object;
    };
    if (intercept) await intercept(slot);
    if ((cloud.slots[slot]?.revision ?? 0) !== expected) return response({ owner, slot, applied: false });
    const stored: StoredValue = { revision: expected + 1, value };
    cloud.slots[slot] = stored;
    if (disconnectAfterWrite) throw new Error('Lost response');
    return response({ owner, slot, applied: true, ...stored, value: badReceipt ? { wrong: true } : value });
  });
}

function board(variantId = 'classic', deviceId = 'phone', stamp = 1000) {
  return {
    v: 1, mode: 'free', variantId, runId: 'puzzle-' + variantId, deviceId, runStatus: 'paused',
    runTimer: { startedAtMs: 100, pausedAtMs: 900, totalPausedMs: 45 },
    givensMask: Array<boolean>(81).fill(false), serializedPuzzle: '1' + '.'.repeat(80),
    serializedSolution: '123456789'.repeat(9), hintsUsedCount: 1, mistakes: 1, zenModeAtStart: true,
    hintBreakdown: {}, difficulty: 'novice', clientUpdatedAtMs: stamp,
    moves: [{ schemaVersion: 1, device_id: deviceId, rev: 1, ts: 10, kind: 'note', cell: 1, digit: 3 }],
    undoStack: [{ kind: 'note', cell: 1, digit: 3, prevHad: false, nextHad: true }],
    redoStack: [{ kind: 'cell', cell: 2, prev: 0, next: 9 }],
    ...(variantId === 'killer' ? { killerCages: Array.from({ length: 81 }, (_, i) => ({ sum: i % 9 + 1, cells: [i] })) } : {}),
  };
}

const sync = () => syncSignedInSaveSlotsOnce(playerA, { force: true });
function restore(snapshot: Map<string, string>) {
  storage.clear();
  snapshot.forEach((value, key) => storage.set(key, value));
}

beforeEach(() => {
  storage.clear();
  releaseBoard();
  intercept = undefined;
  badReceipt = false;
  disconnectAfterWrite = false;
  rejectBoardWrite = false;
  getAccessSessionMock.mockReset();
  fetchWithTimeoutMock.mockReset();
  installCloud(playerA);
  login(playerA);
});

afterEach(() => login(null));

describe('pending daily-submission queue merge', () => {
  test('union keeps entries from both sides, newest entry per day wins', () => {
    const merged = mergePendingDailySubmissionsQueues(
      { byUtcDate: { [TODAY]: { utc_date: TODAY, client_submission_id: 'local', createdAtMs: 10 } } },
      { byUtcDate: { [TODAY]: { utc_date: TODAY, client_submission_id: 'cloud', createdAtMs: 20 } } },
    );
    expect(merged.byUtcDate[TODAY]?.client_submission_id).toBe('cloud');
  });

  test('drops entries outside the 30-day submission window', () => {
    const stale = '2000-01-01';
    const merged = mergePendingDailySubmissionsQueues(
      { byUtcDate: { [stale]: { utc_date: stale, client_submission_id: 'old', createdAtMs: 1 } } },
      { byUtcDate: {} },
    );
    expect(Object.keys(merged.byUtcDate)).toEqual([]);
  });

  test('parse rejects a document that is not a queue (so sync leaves it alone)', () => {
    expect(parsePendingDailySubmissionsQueue({ byUtcDate: { x: { nope: true } } })).toBeNull();
    expect(parsePendingDailySubmissionsQueue({ something: 'else' })).toBeNull();
    expect(parsePendingDailySubmissionsQueue({ byUtcDate: {} })).toEqual({ byUtcDate: {} });
  });

});

describe('account separation and verified upgrade', () => {
  test('a shared legacy save with no run ID opens as the same attempt on every device', async () => {
    cloud.legacy = { main: { ...board(), runId: undefined } };
    await sync();
    const first = (await readFreePlayGames())[0]?.runId;
    expect(first).toBeTruthy();
    storage.clear();
    await sync();
    expect((await readFreePlayGames())[0]?.runId).toBe(first);
  });

  test('guest and account retries stay on their own device even after switching accounts and signing out', async () => {
    const guest = { byUtcDate: { [TODAY]: { utc_date: TODAY, client_submission_id: 'guest-score' } } };
    const queued = { byUtcDate: { [playerA + ':' + TODAY]: { utc_date: TODAY, client_submission_id: 'account-score' } } };
    writeLocal(PENDING_KEY, guest);
    writeLocal(OWNED_PENDING_KEY, queued);
    writeLocal(OWNER_KEY, { userId: playerA });
    writeLocal(MAIN_KEY, board('windoku', 'guest-device'));
    writeLocal(STATS_KEY, { schemaVersion: 1, free: { completedCount: 1000 } });
    writeLocal('cynnix.save.sudoku.daily:completion_index_v1', { byDateKey: { [TODAY]: { completedAtMs: 42 } } });
    await saveBoard(local, board('killer'));
    await sync();
    expect(accountSyncState()).toBe('confirmed');
    expect(JSON.stringify(cloud)).not.toMatch(/guest-score|account-score|guest-device|completedCount":1000/);
    expect((await readDailyCompletionIndex()).byDateKey).toEqual({});
    await markDailyCompleted({ dateKey: TODAY, completedAtMs: 50 });
    await sync();
    login(playerB);
    installCloud(playerB);
    await syncSignedInSaveSlotsOnce(playerB);
    expect(await readFreePlayGames()).toEqual([]);
    expect((await readDailyCompletionIndex()).byDateKey).toEqual({});
    expect(JSON.stringify(cloud)).not.toMatch(/guest-score|account-score|guest-device|puzzle-killer/);
    login(null);
    expect((await readFreePlayGames())[0]?.variantId).toBe('windoku');
    expect((await readDailyCompletionIndex()).byDateKey[TODAY]?.completedAtMs).toBe(42);
    expect(readLocalData(OWNED_PENDING_KEY)).toEqual(queued);
    expect(readLocalData(PENDING_KEY)).toEqual(guest);
    login(playerA);
    expect((await readFreePlayGames())[0]?.variantId).toBe('killer');
    expect((await readDailyCompletionIndex()).byDateKey[TODAY]?.completedAtMs).toBe(50);
  });

  test('a guest with no prior login is never uploaded into the first account', async () => {
    login(null);
    await saveBoard(local, board('classic', 'guest-device'));
    await markDailyCompleted({ dateKey: TODAY, completedAtMs: 42 });
    login(playerA);
    await sync();
    expect(accountSyncState()).toBe('confirmed');
    expect(cloud.slots['free:classic']).toBeUndefined();
    expect((await readDailyCompletionIndex()).byDateKey).toEqual({});
    expect(storage.has(MAIN_KEY)).toBe(true);
  });

  test('verified account history is imported once and leaderboard upload dates cannot grant a streak', async () => {
    cloud.legacy = { main: board('windoku'), stats: {
      schemaVersion: 1, kind: 'sudoku_stats', updatedAtMs: 5, updatedByDeviceId: 'phone',
      free: { completedCount: 24 }, daily: { completedCount: 1, rankedCount: 1, replayCount: 0 },
    } };
    cloud.daily.push({ utc_date: TODAY, raw_time_ms: 12345, score_ms: 12345, created_at: new Date().toISOString(),
      mistakes_count: 0, hints_used_count: 0 });
    await sync();
    expect(accountSyncState()).toBe('confirmed');
    const original = JSON.parse(JSON.stringify(cloud.slots));
    expect((await readFreePlayGames())[0]?.variantId).toBe('windoku');
    expect((await readDailyCompletionIndex()).byDateKey[TODAY]).toMatchObject({ unknownCompletionTime: true, rawTimeMs: 12345 });
    expect(JSON.stringify(cloud.slots.stats)).toContain('"completedCount":24');
    await sync();
    expect(cloud.slots).toEqual(original);
    await saveBoard(local, { ...board('windoku'), runStatus: 'completed' });
    await sync();
    storage.clear();
    await sync();
    expect(await readFreePlayGames()).toEqual([]);
  });

  test('same account on two devices retains the first Daily, fastest valid record and all independent lessons', async () => {
    const run = {
      profile: { mode: 'supabase', userId: playerA }, mode: 'free', variantId: 'killer', difficulty: 'novice',
      rawTimeMs: 35000, completedAtMs: 1000, clientSubmissionId: 'phone', zen: false, isReplay: false,
    } as const;
    await recordPersonalBest(run);
    await saveSkill(playerA, 'missing', true);
    await updateProgress(playerA, (data) => {
      data.solves['free:once'] = { variant: 'killer', at: 1200 };
    });
    await markDailyCompleted({ dateKey: TODAY, completedAtMs: 4800, rawTimeMs: 4000 });
    await sync();
    storage.clear();
    await recordPersonalBest({ ...run, rawTimeMs: 5000, zen: true });
    await recordPersonalBest({ ...run, rawTimeMs: 48000, clientSubmissionId: 'desktop' });
    await markDailyCompleted({ dateKey: TODAY, completedAtMs: 5300, rawTimeMs: 3000 });
    await saveSkill(playerA, 'hidden', true);
    await sync();
    expect(accountSyncState()).toBe('confirmed');
    expect((await readDailyCompletionIndex()).byDateKey[TODAY]?.rawTimeMs).toBe(4000);
    expect((await readPersonalBests(run.profile))[0]?.rawTimeMs).toBe(35000);
    expect((await getAccountProgress(playerA)).passes).toEqual({ missing: expect.any(Number), hidden: expect.any(Number) });
    await sync();
    expect(Object.keys((await getAccountProgress(playerA)).solves)).toEqual(['free:once']);
    expect((await getAccountProgress(playerB)).passes).toEqual({});
  });

  test('an account switch during upload keeps the stale response away from the new player', async () => {
    await saveBoard(local, board());
    intercept = async () => login(playerB);
    await sync();
    expect(accountSyncState()).toBe('pending');
    expect(await readFreePlayGames()).toEqual([]);
    expect((await accountBoards(local, playerA))['free:classic']?.dirty).toBe(true);
    intercept = undefined;
    login(playerA);
    await sync();
    expect(accountSyncState()).toBe('confirmed');
    expect((await accountBoards(local, playerA))['free:classic']?.dirty).toBe(false);
  });
});

describe('two devices and revision conflicts', () => {
  test('all five variants and today transfer independently with notes, cages, timer, undo and redo. Archive remains local', async () => {
    const boards = ['classic', 'killer', 'even-odd', 'windoku', 'sudoku-x'].map((id, n) => board(id, 'phone', 100 + n));
    for (const data of boards) await saveBoard(local, data);
    const daily = { ...board(), mode: 'daily', dailyDateKey: TODAY };
    await saveBoard(local, daily);
    await saveBoard(local, { ...daily, dailyDateKey: '2020-01-02' });
    await sync();
    expect(accountSyncState()).toBe('confirmed');
    expect(cloud.slots['daily:2020-01-02']).toBeUndefined();
    storage.clear();
    await sync();
    const second = await accountBoards(local, playerA);
    for (const data of boards) expect(second['free:' + data.variantId]?.document.head).toEqual(data);
    expect(second['daily:' + TODAY]?.document.head).toEqual(daily);
    expect(Object.keys(second)).toHaveLength(6);
    expect((await readFreePlayGames())[0]?.variantId).toBe('sudoku-x');
  });

  test('same puzzle edited independently keeps both copies, picks explicitly and retains the other after reopening', async () => {
    const key = 'free:classic';
    await saveBoard(local, board());
    await sync();
    const phone = new Map(storage);
    const desktop = { ...board('classic', 'desktop', 200), serializedPuzzle: '12' + '.'.repeat(79) };
    await saveBoard(local, desktop);
    await sync();
    restore(phone);
    const offline = { ...board('classic', 'phone', 100), mistakes: 3 };
    await saveBoard(local, offline);
    await sync();
    const pending = (await accountBoards(local, playerA))[key]!.document;
    expect(pending).toMatchObject({ head: desktop, backup: offline, needsChoice: true });
    await sync();
    expect((await accountBoards(local, playerA))[key]!.document).toEqual(pending);
    await selectSavedCopy(local, playerA, key, pending.version, true);
    await expect(selectSavedCopy(local, playerA, key, pending.version, true)).rejects.toThrow('changed');
    await sync();
    storage.clear();
    await sync();
    const restored = (await accountBoards(local, playerA))[key]!.document;
    expect(restored).toMatchObject({ head: offline, backup: desktop });
    expect(restored.needsChoice).toBeFalsy();
    await selectSavedCopy(local, playerA, key, restored.version, true);
    expect((await accountBoards(local, playerA))[key]!.document.head).toEqual(desktop);
  });

  test.each(['completed', 'failed', 'replaced'])('a stale phone cannot silently revive a %s puzzle', async (outcome) => {
    await saveBoard(local, board());
    await sync();
    const phone = new Map(storage);
    const latest = outcome === 'replaced' ? { ...board(), runId: 'new-puzzle' } : { ...board(), runStatus: outcome };
    await saveBoard(local, latest);
    await sync();
    restore(phone);
    const stale = { ...board(), mistakes: 3, clientUpdatedAtMs: 99999 };
    await saveBoard(local, stale);
    await sync();
    const doc = (await accountBoards(local, playerA))['free:classic']!.document;
    expect(doc.head).toEqual(latest);
    expect(doc.backup).toEqual(stale);
    expect(doc.needsChoice).toBeFalsy();
  });

  test('CAS failure re-reads the account and protects each copy', async () => {
    const ours = board();
    await saveBoard(local, ours);
    const theirs = board('classic', 'desktop');
    intercept = async (slot) => {
      if (slot !== 'free:classic') return;
      intercept = undefined;
      cloud.slots[slot] = { revision: 1, value: { version: 'desktop-version', head: theirs } };
    };
    await sync();
    expect(accountSyncState()).toBe('confirmed');
    expect(cloud.slots['free:classic']).toMatchObject({ revision: 2, value: { needsChoice: true, head: theirs, backup: ours } });
  });

  test('a delayed write response cannot mark a later edit confirmed or replace it', async () => {
    const changed = { ...board(), mistakes: 3 };
    await saveBoard(local, board());
    intercept = async (slot) => {
      if (slot !== 'free:classic') return;
      intercept = undefined;
      await saveBoard(local, changed);
    };
    await sync();
    expect(accountSyncState()).toBe('pending');
    expect((await accountBoards(local, playerA))['free:classic']).toMatchObject({ dirty: true, document: { head: changed } });
    await sync();
    expect(accountSyncState()).toBe('confirmed');
    expect((cloud.slots['free:classic']?.value as BoardDocument).head).toEqual(changed);
  });

  test('a rejected device write keeps the last board, prevents an unconfirmed pull and allows a retry', async () => {
    await saveBoard(local, board());
    await sync();
    rejectBoardWrite = true;
    await expect(saveBoard(local, { ...board(), mistakes: 4 })).rejects.toThrow('Could not save puzzle');
    const key = 'free:classic';
    cloud.slots[key] = { revision: 2, value: { version: 'changed', head: board('classic', 'desktop') } };
    await sync();
    expect(accountSyncState()).toBe('unavailable');
    expect((await accountBoards(local, playerA))[key]?.document.head).toEqual(board());
    rejectBoardWrite = false;
    await sync();
    expect(accountSyncState()).toBe('confirmed');
    expect((await accountBoards(local, playerA))[key]?.document.head.deviceId).toBe('desktop');
  });

  test('pull is deferred for a game already open on this device', async () => {
    reserveBoard('free:classic');
    cloud.slots['free:classic'] = { revision: 1, value: { version: 'one', head: board('classic', 'desktop') } };
    await sync();
    expect(accountSyncState()).toBe('pending');
    expect(await readFreePlayGames()).toEqual([]);
    await saveBoard(local, board());
    releaseBoard();
    await sync();
    expect((cloud.slots['free:classic']?.value as BoardDocument).needsChoice).toBe(true);
  });

  test('lost response then another move retries against our own earlier version without prompting', async () => {
    await saveBoard(local, board());
    disconnectAfterWrite = true;
    await sync();
    expect(accountSyncState()).toBe('unavailable');
    const newer = { ...board(), mistakes: 2 };
    await saveBoard(local, newer);
    disconnectAfterWrite = false;
    await sync();
    expect(accountSyncState()).toBe('confirmed');
    expect((cloud.slots['free:classic']?.value as BoardDocument).head).toEqual(newer);
    expect((cloud.slots['free:classic']?.value as BoardDocument).backup).toBeUndefined();
  });

  test('wrong session, unavailable RPC, or a receipt for different content never shows confirmed', async () => {
    await saveBoard(local, board());
    getAccessSessionMock.mockResolvedValue({ token: 'other-token', userId: playerB });
    await sync();
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
    expect(accountSyncState()).toBe('unavailable');
    login(playerA);
    fetchWithTimeoutMock.mockResolvedValueOnce({ ok: false, status: 404 });
    await sync();
    expect(accountSyncState()).toBe('unavailable');
    badReceipt = true;
    await sync();
    expect(accountSyncState()).toBe('unavailable');
    expect((await accountBoards(local, playerA))['free:classic']?.dirty).toBe(true);
    badReceipt = false;
    await sync();
    expect(accountSyncState()).toBe('confirmed');
  });
});
