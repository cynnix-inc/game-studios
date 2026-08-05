/**
 * Regression tests for two ways signed-in sync could destroy or leak player data:
 *  - the pending daily-submission QUEUE was synced as a whole document with last-writer-wins,
 *    so a newer empty cloud copy erased scores waiting to be submitted;
 *  - local data left by a previous account was pushed into the next account that signed in.
 */

const storage = new Map<string, string>();
const fetchWithTimeoutMock = jest.fn();
const getAccessTokenMock = jest.fn();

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
  getAccessToken: (...args: unknown[]) => getAccessTokenMock(...args),
}));

import {
  clearLocalAccountScopedData,
  mergePendingDailySubmissionsQueues,
  parsePendingDailySubmissionsQueue,
  syncSignedInSaveSlotsOnce,
} from '../cloudSaveSync';

const GAME_KEY = 'sudoku';
const PENDING_KEY = `cynnix.save.${GAME_KEY}.pending_daily_submissions`;
const MAIN_KEY = `cynnix.save.${GAME_KEY}.main`;
const STATS_KEY = `cynnix.save.${GAME_KEY}.stats`;
const OWNER_KEY = `cynnix.save.${GAME_KEY}.sync_owner_v1`;

const TODAY = new Date().toISOString().slice(0, 10);

type CloudRows = Partial<Record<'main' | 'pending_daily_submissions', unknown>>;

function writeLocal(key: string, data: unknown): void {
  storage.set(key, JSON.stringify({ gameKey: GAME_KEY, slot: 'x', data, updatedAtMs: 1 }));
}

function readLocalData(key: string): unknown {
  const raw = storage.get(key);
  return raw ? (JSON.parse(raw) as { data: unknown }).data : undefined;
}

function installFetch(cloud: CloudRows): Array<{ slot: string; data: unknown }> {
  const upserts: Array<{ slot: string; data: unknown }> = [];
  fetchWithTimeoutMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
    if ((init?.method ?? 'GET') === 'POST') {
      const body = JSON.parse(init?.body ?? '{}') as { slot: string; data: unknown };
      upserts.push({ slot: body.slot, data: body.data });
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    const slot = url.includes('slot=eq.pending_daily_submissions') ? 'pending_daily_submissions' : 'main';
    const data = cloud[slot];
    const rows =
      data === undefined
        ? []
        : [{ game_key: GAME_KEY, slot, data, updated_at: new Date(5_000).toISOString() }];
    return { ok: true, status: 200, json: async () => rows };
  });
  return upserts;
}

beforeEach(() => {
  storage.clear();
  fetchWithTimeoutMock.mockReset();
  getAccessTokenMock.mockReset();
  getAccessTokenMock.mockResolvedValue('token-abc');
  process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL = 'https://example.functions.supabase.co';
});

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

  test('a newer EMPTY cloud queue no longer erases a locally queued score', async () => {
    // Phone: daily completed offline, submission failed, score queued at t=1000.
    writeLocal(PENDING_KEY, {
      byUtcDate: { [TODAY]: { utc_date: TODAY, client_submission_id: 'phone-entry', createdAtMs: 1_000 } },
      clientUpdatedAtMs: 1_000,
    });
    // Laptop flushed its own queue later, so the cloud copy is empty and NEWER.
    const upserts = installFetch({
      pending_daily_submissions: { byUtcDate: {}, clientUpdatedAtMs: 9_000 },
    });

    await syncSignedInSaveSlotsOnce('user-1', { force: true });

    const local = readLocalData(PENDING_KEY) as { byUtcDate: Record<string, { client_submission_id: string }> };
    expect(local.byUtcDate[TODAY]?.client_submission_id).toBe('phone-entry');

    // ...and the score is pushed to the cloud queue rather than dropped.
    const pushed = upserts.find((u) => u.slot === 'pending_daily_submissions');
    expect(pushed).toBeDefined();
    expect((pushed!.data as { byUtcDate: Record<string, unknown> }).byUtcDate[TODAY]).toBeDefined();
  });

  test('a queued score that only exists in the cloud is pulled down, not dropped', async () => {
    writeLocal(PENDING_KEY, { byUtcDate: {}, clientUpdatedAtMs: 9_000 });
    installFetch({
      pending_daily_submissions: {
        byUtcDate: { [TODAY]: { utc_date: TODAY, client_submission_id: 'other-device', createdAtMs: 1_000 } },
        clientUpdatedAtMs: 1_000,
      },
    });

    await syncSignedInSaveSlotsOnce('user-1', { force: true });

    const local = readLocalData(PENDING_KEY) as { byUtcDate: Record<string, { client_submission_id: string }> };
    expect(local.byUtcDate[TODAY]?.client_submission_id).toBe('other-device');
  });
});

describe('account-scoped local data', () => {
  test('a different account signing in does not inherit or upload the previous account‘s data', async () => {
    writeLocal(OWNER_KEY, { userId: 'user-A' });
    writeLocal(MAIN_KEY, { v: 1, mode: 'free', clientUpdatedAtMs: 8_000 });
    writeLocal(STATS_KEY, { schemaVersion: 3, kind: 'sudoku_stats' });
    writeLocal(PENDING_KEY, {
      byUtcDate: { [TODAY]: { utc_date: TODAY, client_submission_id: 'user-A-score', createdAtMs: 8_000 } },
      clientUpdatedAtMs: 8_000,
    });
    const upserts = installFetch({});

    await syncSignedInSaveSlotsOnce('user-B', { force: true });

    expect(storage.has(MAIN_KEY)).toBe(false);
    expect(storage.has(STATS_KEY)).toBe(false);
    expect(storage.has(PENDING_KEY)).toBe(false);
    expect(upserts).toEqual([]);
    expect(readLocalData(OWNER_KEY)).toEqual({ userId: 'user-B' });
  });

  test('guest data (no previous owner) is still carried into the account', async () => {
    writeLocal(MAIN_KEY, { v: 1, mode: 'free', clientUpdatedAtMs: 8_000 });
    const upserts = installFetch({});

    await syncSignedInSaveSlotsOnce('user-B', { force: true });

    expect(storage.has(MAIN_KEY)).toBe(true);
    expect(upserts.map((u) => u.slot)).toContain('main');
  });

  test('the same account signing in again keeps its own data', async () => {
    writeLocal(OWNER_KEY, { userId: 'user-A' });
    writeLocal(MAIN_KEY, { v: 1, mode: 'free', clientUpdatedAtMs: 8_000 });
    installFetch({});

    await syncSignedInSaveSlotsOnce('user-A', { force: true });

    expect(storage.has(MAIN_KEY)).toBe(true);
  });

  test('clearLocalAccountScopedData drops save, queue and stats but keeps the owner marker', async () => {
    writeLocal(OWNER_KEY, { userId: 'user-A' });
    writeLocal(MAIN_KEY, { v: 1 });
    writeLocal(STATS_KEY, { schemaVersion: 3 });
    writeLocal(PENDING_KEY, { byUtcDate: {} });

    await clearLocalAccountScopedData();

    expect(storage.has(MAIN_KEY)).toBe(false);
    expect(storage.has(STATS_KEY)).toBe(false);
    expect(storage.has(PENDING_KEY)).toBe(false);
    expect(storage.has(OWNER_KEY)).toBe(true);
  });
});
