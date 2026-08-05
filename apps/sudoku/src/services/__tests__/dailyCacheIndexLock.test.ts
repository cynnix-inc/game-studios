import { createSaveService, type SaveStorage } from '@cynnix-studios/game-foundation';
import type { DailyManifestV1, DailyPayloadV1 } from '@cynnix-studios/sudoku-core';

import { readDailyCacheIndex, upsertDailyIndexForDateKey, warmDailyCacheAndEvict } from '../dailyCache';

const VALID_PUZZLE = [
  5, 3, 0, 0, 7, 0, 0, 0, 0,
  6, 0, 0, 1, 9, 5, 0, 0, 0,
  0, 9, 8, 0, 0, 0, 0, 6, 0,
  8, 0, 0, 0, 6, 0, 0, 0, 3,
  4, 0, 0, 8, 0, 3, 0, 0, 1,
  7, 0, 0, 0, 2, 0, 0, 0, 6,
  0, 6, 0, 0, 0, 0, 2, 8, 0,
  0, 0, 0, 4, 1, 9, 0, 0, 5,
  0, 0, 0, 0, 8, 0, 0, 7, 9,
];

const VALID_SOLUTION = [
  5, 3, 4, 6, 7, 8, 9, 1, 2,
  6, 7, 2, 1, 9, 5, 3, 4, 8,
  1, 9, 8, 3, 4, 2, 5, 6, 7,
  8, 5, 9, 7, 6, 1, 4, 2, 3,
  4, 2, 6, 8, 5, 3, 7, 9, 1,
  7, 1, 3, 9, 2, 4, 8, 5, 6,
  9, 6, 1, 5, 3, 7, 2, 8, 4,
  2, 8, 7, 4, 1, 9, 6, 3, 5,
  3, 4, 5, 2, 8, 6, 1, 7, 9,
];

/** Storage whose reads/writes take a turn of the event loop, so concurrent callers interleave. */
function makeSlowMemoryStorage(): SaveStorage {
  const map = new Map<string, string>();
  const yieldTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  return {
    async getItem(key: string) {
      await yieldTurn();
      return map.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      await yieldTurn();
      map.set(key, value);
    },
    async removeItem(key: string) {
      await yieldTurn();
      map.delete(key);
    },
  };
}

function payloadFor(dateKey: string): DailyPayloadV1 {
  return {
    schema_version: 1,
    date_key: dateKey,
    difficulty: 'novice',
    puzzle: VALID_PUZZLE,
    solution: VALID_SOLUTION,
  };
}

describe('daily cache index is safe against concurrent writers', () => {
  // F22: index updates were read-modify-write with no coordination, so a second pass wrote a copy
  // of the index it had read earlier and dropped the other pass's entries. Payload slots missing
  // from the index are never evicted.
  test('concurrent upserts all survive', async () => {
    const saveService = createSaveService({ storage: makeSlowMemoryStorage() });
    const keys = ['2025-12-01', '2025-12-02', '2025-12-03', '2025-12-04'];

    await Promise.all(keys.map((k) => upsertDailyIndexForDateKey(saveService, k)));

    const idx = await readDailyCacheIndex(saveService);
    expect([...idx.cachedDateKeys].sort()).toEqual([...keys].sort());
  });

  test('two warm passes running at once leave every cached day in the index', async () => {
    const saveService = createSaveService({ storage: makeSlowMemoryStorage() });
    const keepA = ['2025-12-01', '2025-12-02'];
    const keepB = ['2025-12-03', '2025-12-04'];
    const keep = [...keepA, ...keepB];

    const manifest: DailyManifestV1 = {
      schema_version: 1,
      entries: keep.map((k) => ({ date_key: k, url: `/daily/${k}.json` })),
    };

    const fetchPayload = async (url: string): Promise<DailyPayloadV1> => {
      const m = /\/daily\/(\d{4}-\d{2}-\d{2})\.json$/.exec(url);
      return payloadFor(m?.[1] ?? '2025-12-00');
    };

    await Promise.all([
      warmDailyCacheAndEvict({ saveService, manifest, keepDateKeys: keep, fetchPayload, resolveUrl: (u) => `https://example.test${u}` }),
      warmDailyCacheAndEvict({ saveService, manifest, keepDateKeys: keep, fetchPayload, resolveUrl: (u) => `https://example.test${u}` }),
    ]);

    const idx = await readDailyCacheIndex(saveService);
    expect([...idx.cachedDateKeys].sort()).toEqual([...keep].sort());

    // Every indexed day still has its payload, and nothing was left behind un-indexed.
    for (const k of keep) {
      const v = await saveService.local.read<Record<string, unknown>>('sudoku', `daily:${k}`);
      expect(v).not.toBeNull();
    }
  });
});
