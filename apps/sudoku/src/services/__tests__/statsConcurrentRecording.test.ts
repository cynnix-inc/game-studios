/**
 * Regression test for the production "1 solved / 0 started" stats row (found 2026-08-10).
 *
 * Run recorders are fire-and-forget, so recordRunStarted and recordRunCompleted can be in
 * flight at the same time — deterministically so when the first input of a resumed run also
 * completes the puzzle. Each recorder does read → mutate → write against the same stored
 * document; without serialization both read the same snapshot and the second write erases the
 * first increment. The Stats screen then honestly renders the corrupt data as a bucket with a
 * completion but no start.
 */

const storage = new Map<string, string>();

jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({
    local: {
      read: async (gameKey: string, slot = 'main') => {
        // Yield once so overlapping recorders really do read before either writes,
        // like the async storage layer in the app.
        await Promise.resolve();
        const raw = storage.get(`cynnix.save.${gameKey}.${slot}`);
        if (!raw) return null;
        try {
          return JSON.parse(raw) as unknown;
        } catch {
          return null;
        }
      },
      write: async (save: { gameKey: string; slot: string; data: unknown }) => {
        await Promise.resolve();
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
  pullSave: async () => ({ ok: false }),
  pushSave: async () => undefined,
}));

import { loadLocalStats, makeRunBucketKey, recordRunCompleted, recordRunStarted } from '../stats';
import { usePlayerStore } from '../../state/usePlayerStore';

const BUCKET_ARGS = {
  mode: 'daily' as const,
  variantId: 'classic',
  subVariantId: 'classic:9x9',
  difficulty: 'advanced',
  zen: false,
};

const COMPLETION_ARGS = {
  ...BUCKET_ARGS,
  playTimeMs: 1_265_296,
  setCount: 50,
  clearCount: 0,
  noteAddCount: 0,
  noteRemoveCount: 0,
  mistakesCount: 4,
  hintsUsedCount: 0,
  hintBreakdown: {},
};

beforeEach(() => {
  storage.clear();
  usePlayerStore.setState({ deviceId: 'device-1' } as never);
});

test('a start and a completion recorded concurrently both survive', async () => {
  // Fire-and-forget, no await between them — the completing-first-input ordering.
  const started = recordRunStarted(BUCKET_ARGS);
  const completed = recordRunCompleted(COMPLETION_ARGS);
  await Promise.all([started, completed]);

  const stats = await loadLocalStats();
  const bucket = stats.devices['device-1']?.buckets[makeRunBucketKey(BUCKET_ARGS)];
  expect(bucket).toBeDefined();
  expect(bucket!.startedCount).toBe(1);
  expect(bucket!.completedCount).toBe(1);
});

test('many overlapping recorders lose nothing', async () => {
  await Promise.all([
    recordRunStarted(BUCKET_ARGS),
    recordRunStarted(BUCKET_ARGS),
    recordRunCompleted(COMPLETION_ARGS),
    recordRunStarted(BUCKET_ARGS),
    recordRunCompleted(COMPLETION_ARGS),
  ]);

  const stats = await loadLocalStats();
  const bucket = stats.devices['device-1']?.buckets[makeRunBucketKey(BUCKET_ARGS)];
  expect(bucket!.startedCount).toBe(3);
  expect(bucket!.completedCount).toBe(2);
});
