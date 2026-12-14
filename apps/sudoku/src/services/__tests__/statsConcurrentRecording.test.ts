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
let mockFailure: 'read' | 'write' | null = null;

jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({
    local: {
      read: async (gameKey: string, slot = 'main') => {
        if (mockFailure === 'read') throw new Error('Blocked');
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
        if (mockFailure === 'write') return { ok: false };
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

import { loadLocalStats, makeRunBucketKey, recordRunCompleted, recordRunAbandoned, recordRunStarted } from '../stats';
import { setAccountOwner, onAccountWrite } from '../accountScope';
import { retryRecordSaves, unsavedRecords } from '../recordRecovery';
import { isCurrentStats, mergeStatsV3, runTotals, statsV3NeedsPush } from '../statsModel';
import { summarizeStats } from '../statsSummary';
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
  setAccountOwner(null);
  mockFailure = null;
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

test('a shared attempt contributes one finish in either sync order, while a restart contributes another', async () => {
  setAccountOwner('phone');
  const run = { ...COMPLETION_ARGS, runId: 'shared', completedAtMs: 10, hintsUsedCount: 1, hintBreakdown: { explain_technique: 1 } };
  await recordRunStarted(run);
  await recordRunCompleted(run);
  const first = await loadLocalStats();
  setAccountOwner('desktop');
  await recordRunStarted(run);
  await recordRunCompleted({ ...run, completedAtMs: 11, mistakesCount: 9, playTimeMs: 60 });
  const second = await loadLocalStats();
  const merged = mergeStatsV3(first, second);
  expect(merged).toEqual(mergeStatsV3(second, first));
  expect(mergeStatsV3(merged, second)).toEqual(merged);
  expect(isCurrentStats(merged)).toBe(true);
  expect(merged.schemaVersion).toBe(4);
  expect(isCurrentStats({ ...merged, schemaVersion: 3 })).toBe(false);
  expect(isCurrentStats({ ...merged, runs: { 'run:shared': { started: true, bucket: 'invalid' } } })).toBe(false);
  expect(statsV3NeedsPush(merged, second)).toBe(true);
  expect(summarizeStats(merged, { includeZen: true })).toMatchObject({
    startedCount: 1, completedCount: 1, mistakesCount: 4, playTimeMs: run.playTimeMs, hintsUsedCount: 1,
  });
  expect(runTotals(merged).buckets[makeRunBucketKey(run)]?.completed.hintBreakdown).toEqual(run.hintBreakdown);
  setAccountOwner('third');
  await recordRunAbandoned(run);
  const restart = { ...run, runId: 'same-puzzle-restarted' };
  await recordRunStarted(restart);
  await recordRunCompleted(restart);
  const final = mergeStatsV3(await loadLocalStats(), merged);
  expect(summarizeStats(final, { includeZen: true })).toMatchObject({ startedCount: 2, completedCount: 2, abandonedCount: 0 });
});

test('a legacy start and a transferred finish do not manufacture a second start', async () => {
  setAccountOwner('old');
  await recordRunStarted(BUCKET_ARGS);
  const initial = await loadLocalStats();
  setAccountOwner('new');
  await recordRunCompleted({ ...COMPLETION_ARGS, runId: 'transferred' });
  const merged = mergeStatsV3(initial, await loadLocalStats());
  expect(summarizeStats(merged, { includeZen: true })).toMatchObject({ startedCount: 1, completedCount: 1 });
});

test('a new board replacing a lost start still counts one start after delayed sync', async () => {
  const run = { ...COMPLETION_ARGS, runId: 'run_v2_shared' };
  setAccountOwner('desktop');
  await recordRunCompleted(run);
  const finished = await loadLocalStats();
  expect(summarizeStats(finished, { includeZen: true }).startedCount).toBe(1);
  setAccountOwner('phone');
  await recordRunStarted(run);
  const merged = mergeStatsV3(finished, await loadLocalStats());
  expect(summarizeStats(merged, { includeZen: true })).toMatchObject({ startedCount: 1, completedCount: 1 });
});

test.each(['read', 'write'] as const)('a blocked guest %s can be retried once without losing the old totals', async failure => {
  await recordRunStarted(BUCKET_ARGS);
  mockFailure = failure;
  await recordRunCompleted(COMPLETION_ARGS);
  expect(unsavedRecords(null)).toBeTruthy();
  await retryRecordSaves(null);
  expect(unsavedRecords(null)).toBeTruthy();
  mockFailure = null;
  await Promise.all([retryRecordSaves(null), retryRecordSaves(null)]);
  expect(unsavedRecords(null)).toBe('');
  expect(summarizeStats(await loadLocalStats(), { includeZen: true })).toMatchObject({ startedCount: 1, completedCount: 1 });
});

test('failed changes stay with their owner and only a successful write announces a sync', async () => {
  const notify = jest.fn();
  const stop = onAccountWrite(notify);
  setAccountOwner('one');
  mockFailure = 'write';
  await recordRunStarted({ ...BUCKET_ARGS, runId: 'only-one' });
  expect(notify).not.toHaveBeenCalled();
  setAccountOwner('two');
  mockFailure = null;
  await retryRecordSaves('two');
  expect(unsavedRecords('two')).toBe('');
  expect(summarizeStats(await loadLocalStats(), { includeZen: true }).startedCount).toBe(0);
  setAccountOwner('one');
  await retryRecordSaves('one');
  expect(notify).toHaveBeenCalledWith('one');
  expect(summarizeStats(await loadLocalStats(), { includeZen: true }).startedCount).toBe(1);
  stop();
});
