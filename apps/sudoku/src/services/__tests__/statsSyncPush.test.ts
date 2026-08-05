/**
 * Regression test: stats sync used an object-identity check to decide whether to upload, but the
 * merge always allocates a new object — so once a remote stats row existed, local play was never
 * pushed again and cloud stats froze at the first-ever snapshot.
 */

const storage = new Map<string, string>();
const pullSaveMock = jest.fn();
const pushSaveMock = jest.fn();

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
        storage.set(`cynnix.save.${save.gameKey}.${save.slot}`, JSON.stringify({ ...save, updatedAtMs: 1 }));
        return { ok: true, updatedAtMs: 1 };
      },
      clear: async (gameKey: string, slot = 'main') => {
        storage.delete(`cynnix.save.${gameKey}.${slot}`);
      },
    },
    cloud: { pull: async () => undefined, push: async () => undefined },
  }),
}));

jest.mock('../sync', () => ({
  pullSave: (...args: unknown[]) => pullSaveMock(...args),
  pushSave: (...args: unknown[]) => pushSaveMock(...args),
}));

import { statsV3NeedsPush, type SudokuStatsV3 } from '../statsModel';
import { syncStatsOnce } from '../stats';

const STATS_KEY = 'cynnix.save.sudoku.stats';

function statsDoc(args: { devices: Record<string, number>; updatedAtMs: number; by: string }): SudokuStatsV3 {
  const devices: SudokuStatsV3['devices'] = {};
  for (const [deviceId, updatedAtMs] of Object.entries(args.devices)) {
    devices[deviceId] = { updatedAtMs, buckets: {}, daily: { rankedCount: 0, replayCount: 0 } };
  }
  return {
    schemaVersion: 3,
    kind: 'sudoku_stats',
    updatedAtMs: args.updatedAtMs,
    updatedByDeviceId: args.by,
    devices,
  };
}

beforeEach(() => {
  storage.clear();
  pullSaveMock.mockReset();
  pushSaveMock.mockReset();
  pushSaveMock.mockResolvedValue({ ok: true, applied: true });
});

describe('statsV3NeedsPush', () => {
  test('true when a device has progressed locally since the remote snapshot', () => {
    const merged = statsDoc({ devices: { 'device-a': 200 }, updatedAtMs: 200, by: 'device-a' });
    const remote = statsDoc({ devices: { 'device-a': 100 }, updatedAtMs: 100, by: 'device-a' });
    expect(statsV3NeedsPush(merged, remote)).toBe(true);
  });

  test('true when the merged document knows a device the remote does not', () => {
    const merged = statsDoc({ devices: { 'device-a': 100, 'device-b': 50 }, updatedAtMs: 100, by: 'device-a' });
    const remote = statsDoc({ devices: { 'device-a': 100 }, updatedAtMs: 100, by: 'device-a' });
    expect(statsV3NeedsPush(merged, remote)).toBe(true);
  });

  test('false when the remote already has everything', () => {
    const merged = statsDoc({ devices: { 'device-a': 100 }, updatedAtMs: 100, by: 'device-a' });
    const remote = statsDoc({ devices: { 'device-a': 100 }, updatedAtMs: 100, by: 'device-a' });
    expect(statsV3NeedsPush(merged, remote)).toBe(false);
  });
});

describe('syncStatsOnce', () => {
  test('pushes local play recorded after the first-ever sync (remote row already exists)', async () => {
    const local = statsDoc({ devices: { 'device-a': 5_000 }, updatedAtMs: 5_000, by: 'device-a' });
    storage.set(STATS_KEY, JSON.stringify({ gameKey: 'sudoku', slot: 'stats', data: local, updatedAtMs: 1 }));
    pullSaveMock.mockResolvedValue({
      ok: true,
      data: statsDoc({ devices: { 'device-a': 1_000 }, updatedAtMs: 1_000, by: 'device-a' }),
    });

    await syncStatsOnce();

    expect(pushSaveMock).toHaveBeenCalledTimes(1);
    const [slot, doc] = pushSaveMock.mock.calls[0] as [string, SudokuStatsV3];
    expect(slot).toBe('stats');
    expect(doc.devices['device-a']?.updatedAtMs).toBe(5_000);
  });

  test('does not push when the remote already has everything local knows', async () => {
    const local = statsDoc({ devices: { 'device-a': 1_000 }, updatedAtMs: 1_000, by: 'device-a' });
    storage.set(STATS_KEY, JSON.stringify({ gameKey: 'sudoku', slot: 'stats', data: local, updatedAtMs: 1 }));
    pullSaveMock.mockResolvedValue({
      ok: true,
      data: statsDoc({ devices: { 'device-a': 1_000, 'device-b': 9_000 }, updatedAtMs: 9_000, by: 'device-b' }),
    });

    await syncStatsOnce();

    expect(pushSaveMock).not.toHaveBeenCalled();
  });

  test('still uploads the first snapshot when the account has no remote stats yet', async () => {
    const local = statsDoc({ devices: { 'device-a': 1_000 }, updatedAtMs: 1_000, by: 'device-a' });
    storage.set(STATS_KEY, JSON.stringify({ gameKey: 'sudoku', slot: 'stats', data: local, updatedAtMs: 1 }));
    pullSaveMock.mockResolvedValue({ ok: true, data: null });

    await syncStatsOnce();

    expect(pushSaveMock).toHaveBeenCalledTimes(1);
  });
});
