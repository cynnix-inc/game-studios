import { createSaveService } from '@cynnix-studios/game-foundation';

import { usePlayerStore } from '../state/usePlayerStore';
import {
  isSudokuStatsV1,
  isSudokuStatsV2,
  isCurrentStats,
  mergeStatsV3,
  addRun,
  emptyBucketAgg,
  mergeRun,
  type RunRecord,
  type BucketAggV3,
  type RunAggV3,
  type RunModeKey,
  type SudokuStatsDeviceV3,
  type SudokuStatsV1,
  type SudokuStatsV2,
  type CurrentStats,
} from './statsModel';
import { accountSlot, accountWritten, activeAccountId } from './accountScope';
import { saveOrRetain } from './recordRecovery';
import { sameValue, type AccountTransport, type StoredValue } from './accountSyncTransport';

const GAME_KEY = 'sudoku';
const SLOT = 'stats';

const saveService = createSaveService({ strictReads: true });


function defaultStatsV3(deviceId: string): CurrentStats {
  return {
    schemaVersion: 3,
    kind: 'sudoku_stats',
    updatedAtMs: 0,
    updatedByDeviceId: deviceId,
    devices: {
      [deviceId]: {
        updatedAtMs: 0,
        buckets: {},
        daily: { rankedCount: 0, replayCount: 0 },
      },
    },
  };
}

function ensureDevice(stats: CurrentStats, deviceId: string): SudokuStatsDeviceV3 {
  const existing = stats.devices[deviceId];
  if (existing) return existing;
  const created: SudokuStatsDeviceV3 = { updatedAtMs: 0, buckets: {}, daily: { rankedCount: 0, replayCount: 0 } };
  stats.devices[deviceId] = created;
  return created;
}

function encodeKeyPart(v: string): string {
  return encodeURIComponent(v);
}

export function makeRunBucketKey(args: {
  mode: RunModeKey;
  variantId: string;
  subVariantId?: string | null;
  difficulty?: string | null;
  zen: boolean;
}): string {
  const mode = encodeKeyPart(args.mode);
  const variantId = encodeKeyPart(args.variantId);
  const sub = encodeKeyPart(args.subVariantId ?? 'none');
  const difficulty = encodeKeyPart(args.difficulty ?? 'unknown');
  const zen = args.zen ? '1' : '0';
  return `${mode}::${variantId}::${sub}::${difficulty}::${zen}`;
}

function migrateV1ToV3(v1: SudokuStatsV1, deviceId: string): CurrentStats {
  // We can't backfill per-difficulty/variant from V1, so we preserve counts into a single legacy bucket.
  const legacyBucket = makeRunBucketKey({ mode: 'free', variantId: 'legacy', subVariantId: null, difficulty: 'unknown', zen: false });
  const dev: SudokuStatsDeviceV3 = {
    updatedAtMs: v1.updatedAtMs,
    buckets: {
      [legacyBucket]: {
        ...emptyBucketAgg(),
        completedCount: v1.free.completedCount,
      },
    },
    daily: {
      rankedCount: v1.daily.rankedCount,
      replayCount: v1.daily.replayCount,
    },
  };
  return {
    schemaVersion: 3,
    kind: 'sudoku_stats',
    updatedAtMs: v1.updatedAtMs,
    updatedByDeviceId: v1.updatedByDeviceId || deviceId,
    devices: { [deviceId]: dev },
  };
}

function migrateV2ToV3(v2: SudokuStatsV2): CurrentStats {
  const devices: Record<string, SudokuStatsDeviceV3> = {};
  for (const [deviceId, dev] of Object.entries(v2.devices)) {
    const buckets: Record<string, BucketAggV3> = {};
    const rawBuckets = dev.buckets as Record<string, unknown>;
    for (const [bucketKey, raw] of Object.entries(rawBuckets)) {
      const b = (typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}) as Record<string, unknown>;
      const n = (k: string): number => (typeof b[k] === 'number' && Number.isFinite(b[k]) ? (b[k] as number) : 0);
      // Best-effort migration: treat the old totals as "completed" aggregates.
      const completed: RunAggV3 = {
        totalTimeMs: n('totalPlayTimeMs'),
        totalSetCount: n('totalSetCount'),
        totalClearCount: n('totalClearCount'),
        totalNoteAddCount: n('totalNoteAddCount'),
        totalNoteRemoveCount: n('totalNoteRemoveCount'),
        totalMistakesCount: n('totalMistakesCount'),
        totalHintsUsedCount: n('totalHintsUsedCount'),
        hintBreakdown: (typeof b.hintBreakdown === 'object' && b.hintBreakdown !== null ? b.hintBreakdown : {}) as RunAggV3['hintBreakdown'],
      };
      const empty: RunAggV3 = { totalTimeMs: 0, totalSetCount: 0, totalClearCount: 0, totalNoteAddCount: 0, totalNoteRemoveCount: 0, totalMistakesCount: 0, totalHintsUsedCount: 0, hintBreakdown: {} };
      buckets[bucketKey] = {
        startedCount: n('startedCount'),
        completedCount: n('completedCount'),
        abandonedCount: n('abandonedCount'),
        completed,
        abandoned: empty,
      };
    }
    devices[deviceId] = { updatedAtMs: dev.updatedAtMs, buckets, daily: dev.daily };
  }
  return {
    schemaVersion: 3,
    kind: 'sudoku_stats',
    updatedAtMs: v2.updatedAtMs,
    updatedByDeviceId: v2.updatedByDeviceId,
    devices,
  };
}

const observers = new Set<() => void>();
let version = 0;
export function statsVersion() { return version; }
export function observeStats(listener: () => void) {
  observers.add(listener);
  return () => { observers.delete(listener); };
}
function statsChanged() {
  version++;
  observers.forEach(listener => listener());
}

// A display fallback must never become the basis of an upload or a local write.
export async function loadLocalStats(owner = activeAccountId()): Promise<CurrentStats> {
  await statsUpdateChain;
  try {
    return await readStoredStats(owner);
  } catch {
    return defaultStatsV3(usePlayerStore.getState().deviceId ?? 'unknown');
  }
}

// A guest may play while the first read of their old statistics is blocked.
// Freeze each bucket's original count when v2 first increments it. A delayed
// import can then credit only the old wins, even after a reload.
type GuestBucket = BucketAggV3 & { guestPriorCompletedCount?: number };

export async function readGuestStatsForMigration(): Promise<CurrentStats | null> {
  const saved = await saveService.local.read<Record<string, unknown>>(GAME_KEY, SLOT);
  if (!saved) return null;
  const stats = verifiedLegacyStats(saved.data);
  if (!stats) throw new Error('Cannot read guest statistics.');
  const devices: CurrentStats['devices'] = {};
  for (const [id, device] of Object.entries(stats.devices)) {
    const buckets: SudokuStatsDeviceV3['buckets'] = {};
    for (const [key, value] of Object.entries(device.buckets)) {
      const prior = (value as GuestBucket).guestPriorCompletedCount ?? value.completedCount;
      if (!Number.isSafeInteger(prior) || prior < 0 || prior > value.completedCount)
        throw new Error('Cannot read guest solve count.');
      buckets[key] = { ...value, completedCount: prior };
    }
    devices[id] = { ...device, buckets };
  }
  return { ...stats, devices };
}

async function readStoredStats(owner: string | null): Promise<CurrentStats> {
  const deviceId = usePlayerStore.getState().deviceId ?? 'unknown';
  const saved = await saveService.local.read<Record<string, unknown>>(GAME_KEY, accountSlot(SLOT, owner));
  const parsed = saved?.data;
  if (isCurrentStats(parsed)) return parsed;
  if (isSudokuStatsV2(parsed)) return migrateV2ToV3(parsed);
  if (isSudokuStatsV1(parsed)) return migrateV1ToV3(parsed, deviceId);
  if (saved) throw new Error('Cannot read game statistics.');
  return defaultStatsV3(deviceId);
}

/**
 * Explicit reset for the current player. Switching accounts never erases device data.
 */
export async function clearLocalStats(): Promise<void> {
  await saveService.local.clear(GAME_KEY, accountSlot(SLOT));
}

/**
 * All stats mutations run through this chain, one at a time.
 *
 * Recorders are fire-and-forget (`void recordRun*`), so two can be in flight at once — most
 * notably when the first input of a resumed run also completes the puzzle: recordRunStarted and
 * recordRunCompleted fire back-to-back. Without the chain both read the same stored snapshot and
 * the second write erases the first increment. Reproduced in production 2026-08-10 as a
 * "1 solved / 0 started" difficulty bucket on the Stats screen.
 */
let statsUpdateChain: Promise<unknown> = Promise.resolve();

async function updateStats(mutator: (prev: CurrentStats, deviceId: string) => void): Promise<void> {
  const owner = activeAccountId();
  const deviceId = usePlayerStore.getState().deviceId ?? 'unknown';
  await saveOrRetain(owner, 'stats', () => {
    const operation = statsUpdateChain.then(async () => {
      const data = await readStoredStats(owner);
      mutator(data, deviceId);
      data.updatedAtMs = Math.max(Date.now(), data.updatedAtMs);
      data.updatedByDeviceId = deviceId;
      const saved = await saveService.local.write({ gameKey: GAME_KEY, slot: accountSlot(SLOT, owner), data });
      if (!saved.ok) throw new Error('Could not save statistics.');
      accountWritten(owner);
      statsChanged();
    });
    statsUpdateChain = operation.catch(() => undefined);
    return operation;
  });
}

// Backward-compatible helpers (used by older call sites).
export async function recordFreePlayCompleted(): Promise<void> {
  await recordRunCompleted({
    mode: 'free',
    variantId: 'legacy',
    subVariantId: null,
    difficulty: 'unknown',
    zen: false,
    playTimeMs: 0,
    setCount: 0,
    clearCount: 0,
    noteAddCount: 0,
    noteRemoveCount: 0,
    mistakesCount: 0,
    hintsUsedCount: 0,
    hintBreakdown: {},
  });
}

export async function recordDailyCompleted(): Promise<void> {
  await recordRunCompleted({
    mode: 'daily',
    variantId: 'legacy',
    subVariantId: null,
    difficulty: 'unknown',
    zen: false,
    playTimeMs: 0,
    setCount: 0,
    clearCount: 0,
    noteAddCount: 0,
    noteRemoveCount: 0,
    mistakesCount: 0,
    hintsUsedCount: 0,
    hintBreakdown: {},
  });
}

type RunMeta = Parameters<typeof makeRunBucketKey>[0] & { runId?: string };
type EndedRun = RunMeta & {
  completedAtMs?: number;
  playTimeMs: number;
  setCount: number;
  clearCount: number;
  noteAddCount: number;
  noteRemoveCount: number;
  mistakesCount: number;
  hintsUsedCount: number;
  hintBreakdown: RunAggV3['hintBreakdown'];
};

export function recordRunStarted(args: RunMeta) {
  return recordRun(args);
}

export function recordRunCompleted(args: EndedRun) {
  return recordRun(args, 'completed');
}

export function recordRunAbandoned(args: EndedRun) {
  return recordRun(args, 'abandoned');
}

function recordRun(args: RunMeta | EndedRun, outcome?: 'completed' | 'abandoned') {
  const guest = activeAccountId() === null;
  const id = !guest && args.runId ? 'run:' + args.runId : null;
  const bucket = makeRunBucketKey(args);
  // A new-format run can restore its own start after a device storage failure.
  // Older boards can already have a start in a device's anonymous totals.
  const event: RunRecord = { bucket, started: !outcome || (!!id && !!args.runId?.startsWith('run_v2_')) };
  if (outcome && 'playTimeMs' in args) {
    event.result = {
      outcome, at: args.completedAtMs ?? Date.now(),
      counts: [Math.max(0, args.playTimeMs), Math.max(0, args.setCount), Math.max(0, args.clearCount),
        Math.max(0, args.noteAddCount), Math.max(0, args.noteRemoveCount), Math.max(0, args.mistakesCount),
        Math.max(0, args.hintsUsedCount)],
      breakdown: { ...args.hintBreakdown },
    };
  }
  return updateStats((stats, deviceId) => {
    if (id) {
      stats.schemaVersion = 4;
      const runs = stats.runs ??= {};
      runs[id] = mergeRun(runs[id], event);
      return;
    }
    const dev = ensureDevice(stats, deviceId);
    const totals: GuestBucket = dev.buckets[bucket] ?? emptyBucketAgg();
    if (guest && outcome === 'completed') totals.guestPriorCompletedCount ??= totals.completedCount;
    addRun(totals, event);
    dev.buckets[bucket] = totals;
    dev.updatedAtMs = Math.max(Date.now(), dev.updatedAtMs + 1);
  });
}

export async function recordDailySubmissionResult(args: { rankedSubmission: boolean }): Promise<void> {
  const key = args.rankedSubmission ? 'rankedCount' : 'replayCount';
  await updateStats((stats, deviceId) => {
    const dev = ensureDevice(stats, deviceId);
    dev.daily[key]++;
    dev.updatedAtMs = Math.max(Date.now(), dev.updatedAtMs + 1);
  });
}

export async function syncStatsOnce(): Promise<void> {
  // Boot can run before auth resolves. Never upload the guest stats slot.
  accountWritten(activeAccountId());
}

export function verifiedLegacyStats(raw: unknown): CurrentStats | null {
  if (isCurrentStats(raw)) return raw;
  if (isSudokuStatsV2(raw)) return migrateV2ToV3(raw);
  if (isSudokuStatsV1(raw)) return migrateV1ToV3(raw, 'unknown');
  return null;
}

export function mergeAccountStats(owner: string, remote: unknown, legacy: CurrentStats | null) {
  const operation = statsUpdateChain.then(async () => {
    if (remote != null && !isCurrentStats(remote)) throw new Error('Unrecognised account statistics.');
    const local = await readStoredStats(owner);
    let data = remote ? mergeStatsV3(local, remote) : local;
    if (legacy) {
      // A player may already have new offline totals on the same device.
      // Keep the immutable v1 baseline separate from its v2 counters.
      const devices = Object.fromEntries(Object.entries(legacy.devices).map(([id, value]) => ['v1:' + id, value]));
      data = mergeStatsV3(data, { ...legacy, devices });
    }
    if (JSON.stringify(data) !== JSON.stringify(local)) {
      const result = await saveService.local.write({ gameKey: GAME_KEY, slot: accountSlot(SLOT, owner), data });
      if (!result.ok) throw new Error('Could not save account statistics.');
      statsChanged();
    }
    return data;
  });
  statsUpdateChain = operation.then(() => undefined, () => undefined);
  return operation;
}

export async function syncAccountStats(owner: string, remote: StoredValue | undefined,
  legacy: CurrentStats | null, api: Pick<AccountTransport, 'compareAndSwap'>) {
  const merged = await mergeAccountStats(owner, remote?.value, legacy);
  if (!sameValue(remote?.value, merged)) await api.compareAndSwap('stats', remote?.revision ?? 0, merged);
}

