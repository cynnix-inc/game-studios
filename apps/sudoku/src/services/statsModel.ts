import type { HintType } from '@cynnix-studios/sudoku-core';

export type SudokuStatsV1 = {
  schemaVersion: 1;
  kind: 'sudoku_stats';
  /**
   * Client-side monotonic-ish timestamp. Used for LWW merge.
   */
  updatedAtMs: number;
  /**
   * Stable per-install device id; used as deterministic tiebreaker when timestamps match.
   */
  updatedByDeviceId: string;
  daily: {
    completedCount: number;
    rankedCount: number;
    replayCount: number;
  };
  free: {
    completedCount: number;
  };
};

export type RunModeKey = 'daily' | 'free' | 'journey';

export type RunBucketKey = string;

export type RunAggV3 = {
  totalTimeMs: number;
  totalSetCount: number;
  totalClearCount: number;
  totalNoteAddCount: number;
  totalNoteRemoveCount: number;
  totalMistakesCount: number;
  totalHintsUsedCount: number;
  hintBreakdown: Partial<Record<HintType, number>>;
};

export type BucketAggV3 = {
  startedCount: number;
  completedCount: number;
  abandonedCount: number;
  completed: RunAggV3;
  abandoned: RunAggV3;
};

export type SudokuStatsDeviceV3 = {
  /**
   * Per-device LWW stamp (for merge). This device's counters are monotonic.
   */
  updatedAtMs: number;
  buckets: Record<RunBucketKey, BucketAggV3>;
  daily: {
    rankedCount: number;
    replayCount: number;
  };
};

// --- Legacy V2 shapes (deprecated; used only for migration) ---
export type SudokuStatsDeviceV2 = {
  updatedAtMs: number;
  buckets: Record<string, unknown>;
  daily: { rankedCount: number; replayCount: number };
};

export type SudokuStatsV2 = {
  schemaVersion: 2;
  kind: 'sudoku_stats';
  updatedAtMs: number;
  updatedByDeviceId: string;
  /**
   * Merge-safe map: each device maintains its own monotonic counters. Merge picks the newest per device.
   */
  devices: Record<string, SudokuStatsDeviceV2>;
};

export type SudokuStatsV3 = CurrentStats & { schemaVersion: 3; runs?: never };

export type CurrentStats = {
  // v4 is used only once individual attempts exist. Older clients reject
  // that record instead of silently merging away the per-attempt data.
  schemaVersion: 3 | 4;
  kind: 'sudoku_stats';
  updatedAtMs: number;
  updatedByDeviceId: string;
  devices: Record<string, SudokuStatsDeviceV3>;
  // Account boards can move between devices. Keep these attempts separate
  // from old, anonymous totals; a restart of the same puzzle gets a new ID.
  runs?: Record<string, RunRecord>;
};

export type RunRecord = {
  bucket: string;
  started: boolean;
  result?: {
    outcome: 'completed' | 'abandoned';
    at: number;
    counts: [ms: number, sets: number, clears: number, added: number, removed: number, mistakes: number, hints: number];
    breakdown: RunAggV3['hintBreakdown'];
  };
};

export function emptyBucketAgg(): BucketAggV3 {
  const empty = (): RunAggV3 => ({
    totalTimeMs: 0, totalSetCount: 0, totalClearCount: 0, totalNoteAddCount: 0, totalNoteRemoveCount: 0,
    totalMistakesCount: 0, totalHintsUsedCount: 0, hintBreakdown: {},
  });
  return { startedCount: 0, completedCount: 0, abandonedCount: 0, completed: empty(), abandoned: empty() };
}

export function addRun(bucket: BucketAggV3, run: RunRecord) {
  if (run.started) bucket.startedCount++;
  if (!run.result) return;
  const { outcome, counts, breakdown } = run.result;
  if (outcome === 'completed') bucket.completedCount++;
  else bucket.abandonedCount++;
  const totals = bucket[outcome];
  totals.totalTimeMs += counts[0];
  totals.totalSetCount += counts[1];
  totals.totalClearCount += counts[2];
  totals.totalNoteAddCount += counts[3];
  totals.totalNoteRemoveCount += counts[4];
  totals.totalMistakesCount += counts[5];
  totals.totalHintsUsedCount += counts[6];
  for (const key of Object.keys(breakdown) as HintType[]) {
    totals.hintBreakdown[key] = (totals.hintBreakdown[key] ?? 0) + Math.max(0, breakdown[key] ?? 0);
  }
}

// Project only for display. Persisting this projection as a device would
// double-count every attempt on the next sync.
export function runTotals(stats: CurrentStats) {
  const buckets: Record<string, BucketAggV3> = {};
  for (const run of Object.values(stats.runs ?? {})) addRun(buckets[run.bucket] ??= emptyBucketAgg(), run);
  return { buckets };
}

// Keep the first successful finish, including just that finish's time, errors
// and hints. A disconnected device may report a loss or a different finish.
export function mergeRun(a: RunRecord | undefined, b: RunRecord): RunRecord {
  if (!a) return b;
  const x = a.result;
  const y = b.result;
  let winner: RunRecord;
  if (!x || !y) winner = x ? a : y ? b : a.bucket <= b.bucket ? a : b;
  else if (x.outcome !== y.outcome) winner = x.outcome === 'completed' ? a : b;
  else if (x.at !== y.at) winner = x.at < y.at ? a : b;
  else {
    // Stable even when the server reorders JSON object keys.
    const key = (r: RunRecord) => JSON.stringify([r.bucket, r.result?.counts, Object.entries(r.result?.breakdown ?? {}).sort()]);
    winner = key(a) <= key(b) ? a : b;
  }
  return { ...winner, started: a.started || b.started };
}

export type SudokuStats = SudokuStatsV1 | SudokuStatsV2 | CurrentStats;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function isFiniteNonNegativeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) && v >= 0;
}

export function isSudokuStatsV1(v: unknown): v is SudokuStatsV1 {
  if (!isObject(v)) return false;
  if (v.schemaVersion !== 1) return false;
  if (v.kind !== 'sudoku_stats') return false;
  if (typeof v.updatedAtMs !== 'number' || !Number.isFinite(v.updatedAtMs)) return false;
  if (typeof v.updatedByDeviceId !== 'string' || v.updatedByDeviceId.length === 0) return false;

  if (!isObject(v.daily) || !isObject(v.free)) return false;
  const daily = v.daily as Record<string, unknown>;
  const free = v.free as Record<string, unknown>;
  if (!isFiniteNonNegativeInt(daily.completedCount)) return false;
  if (!isFiniteNonNegativeInt(daily.rankedCount)) return false;
  if (!isFiniteNonNegativeInt(daily.replayCount)) return false;
  if (!isFiniteNonNegativeInt(free.completedCount)) return false;
  return true;
}

function isBucketAggV2(v: unknown): boolean {
  // Legacy validator kept only for migrating old V2 data forward.
  // We intentionally keep it loose here since V2 is deprecated.
  return isObject(v);
}

function isFiniteNonNegativeNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function isHintTypeKey(k: string): k is HintType {
  return (
    k === 'explain_technique' ||
    k === 'show_candidates' ||
    k === 'check_selected_cell' ||
    k === 'check_whole_board' ||
    k === 'reveal_cell_value'
  );
}

function isHintBreakdown(v: unknown): v is Partial<Record<HintType, number>> {
  if (!isObject(v)) return false;
  for (const [k, val] of Object.entries(v)) {
    if (!isHintTypeKey(k)) return false;
    if (!isFiniteNonNegativeInt(val)) return false;
  }
  return true;
}

function isRunAggV3(v: unknown): v is RunAggV3 {
  if (!isObject(v)) return false;
  return (
    isFiniteNonNegativeInt(v.totalSetCount) &&
    isFiniteNonNegativeInt(v.totalClearCount) &&
    isFiniteNonNegativeInt(v.totalNoteAddCount) &&
    isFiniteNonNegativeInt(v.totalNoteRemoveCount) &&
    isFiniteNonNegativeInt(v.totalMistakesCount) &&
    isFiniteNonNegativeInt(v.totalHintsUsedCount) &&
    isFiniteNonNegativeNumber(v.totalTimeMs) &&
    isHintBreakdown(v.hintBreakdown)
  );
}

function isBucketAggV3(v: unknown): v is BucketAggV3 {
  if (!isObject(v)) return false;
  return (
    isFiniteNonNegativeInt(v.startedCount) &&
    isFiniteNonNegativeInt(v.completedCount) &&
    isFiniteNonNegativeInt(v.abandonedCount) &&
    isObject(v.completed) &&
    isObject(v.abandoned) &&
    isRunAggV3(v.completed) &&
    isRunAggV3(v.abandoned)
  );
}

function isSudokuStatsDeviceV2(v: unknown): v is SudokuStatsDeviceV2 {
  if (!isObject(v)) return false;
  if (!isFiniteNonNegativeNumber(v.updatedAtMs)) return false;
  if (!isObject(v.buckets)) return false;
  if (!isObject(v.daily)) return false;
  const daily = v.daily as Record<string, unknown>;
  if (!isFiniteNonNegativeInt(daily.rankedCount)) return false;
  if (!isFiniteNonNegativeInt(daily.replayCount)) return false;
  for (const bucket of Object.values(v.buckets)) {
    if (!isBucketAggV2(bucket)) return false;
  }
  return true;
}

export function isSudokuStatsV2(v: unknown): v is SudokuStatsV2 {
  if (!isObject(v)) return false;
  if (v.schemaVersion !== 2) return false;
  if (v.kind !== 'sudoku_stats') return false;
  if (typeof v.updatedAtMs !== 'number' || !Number.isFinite(v.updatedAtMs)) return false;
  if (typeof v.updatedByDeviceId !== 'string' || v.updatedByDeviceId.length === 0) return false;
  if (!isObject(v.devices)) return false;
  for (const dev of Object.values(v.devices)) {
    if (!isSudokuStatsDeviceV2(dev)) return false;
  }
  return true;
}

function isSudokuStatsDeviceV3(v: unknown): v is SudokuStatsDeviceV3 {
  if (!isObject(v)) return false;
  if (!isFiniteNonNegativeNumber(v.updatedAtMs)) return false;
  if (!isObject(v.buckets)) return false;
  if (!isObject(v.daily)) return false;
  const daily = v.daily as Record<string, unknown>;
  if (!isFiniteNonNegativeInt(daily.rankedCount)) return false;
  if (!isFiniteNonNegativeInt(daily.replayCount)) return false;
  for (const bucket of Object.values(v.buckets)) {
    if (!isBucketAggV3(bucket)) return false;
  }
  return true;
}

export function isSudokuStatsV3(v: unknown): v is SudokuStatsV3 {
  return isCurrentStats(v) && v.schemaVersion === 3;
}

export function isCurrentStats(v: unknown): v is CurrentStats {
  if (!isObject(v)) return false;
  if (v.schemaVersion !== 3 && v.schemaVersion !== 4) return false;
  if ((v.schemaVersion === 4) !== (v.runs !== undefined)) return false;
  if (v.kind !== 'sudoku_stats') return false;
  if (typeof v.updatedAtMs !== 'number' || !Number.isFinite(v.updatedAtMs)) return false;
  if (typeof v.updatedByDeviceId !== 'string' || v.updatedByDeviceId.length === 0) return false;
  if (!isObject(v.devices)) return false;
  for (const dev of Object.values(v.devices)) {
    if (!isSudokuStatsDeviceV3(dev)) return false;
  }
  if (v.runs !== undefined) {
    if (!isObject(v.runs) || Array.isArray(v.runs)) return false;
    for (const [id, run] of Object.entries(v.runs)) {
      if (!id.startsWith('run:') || !isObject(run) || typeof run.started !== 'boolean' ||
          typeof run.bucket !== 'string' || run.bucket.split('::').length !== 5) return false;
      const result = run.result;
      if (result === undefined && run.started) continue;
      if (!isObject(result) || (result.outcome !== 'completed' && result.outcome !== 'abandoned') ||
          !isFiniteNonNegativeNumber(result.at) || !Array.isArray(result.counts) || result.counts.length !== 7 ||
          !isFiniteNonNegativeNumber(result.counts[0]) || !result.counts.slice(1).every(isFiniteNonNegativeInt) ||
          !isHintBreakdown(result.breakdown)) return false;
    }
  }
  return true;
}

/**
 * Does `merged` hold anything the remote document does not already have?
 *
 * `mergeStatsV3` always allocates a new object, so identity checks (`merged === local`) can never
 * decide this — using one meant cloud stats froze at the first-ever synced snapshot.
 */
export function statsV3NeedsPush(merged: CurrentStats, remote: CurrentStats): boolean {
  if (merged.updatedAtMs > remote.updatedAtMs) return true;
  for (const [id, run] of Object.entries(merged.runs ?? {})) {
    if (JSON.stringify(run) !== JSON.stringify(remote.runs?.[id])) return true;
  }
  for (const [deviceId, dev] of Object.entries(merged.devices)) {
    const remoteDev = remote.devices[deviceId];
    if (!remoteDev) return true;
    if (dev.updatedAtMs > remoteDev.updatedAtMs) return true;
  }
  return false;
}

export function mergeStatsV3(local: CurrentStats, remote: CurrentStats): CurrentStats {
  const devices: Record<string, SudokuStatsDeviceV3> = { ...local.devices };
  for (const [deviceId, remoteDev] of Object.entries(remote.devices)) {
    const localDev = devices[deviceId];
    if (!localDev) {
      devices[deviceId] = remoteDev;
      continue;
    }
    if (remoteDev.updatedAtMs > localDev.updatedAtMs) {
      devices[deviceId] = remoteDev;
      continue;
    }
  }

  const updatedAtMs = Math.max(local.updatedAtMs, remote.updatedAtMs);
  const updatedByDeviceId = remote.updatedAtMs === local.updatedAtMs
    ? [local.updatedByDeviceId, remote.updatedByDeviceId].sort()[0]!
    : remote.updatedAtMs > local.updatedAtMs ? remote.updatedByDeviceId : local.updatedByDeviceId;
  const runs = { ...local.runs };
  for (const [id, run] of Object.entries(remote.runs ?? {})) runs[id] = mergeRun(runs[id], run);

  return {
    schemaVersion: local.runs || remote.runs ? 4 : 3,
    kind: 'sudoku_stats',
    updatedAtMs,
    updatedByDeviceId,
    devices,
    ...(local.runs || remote.runs ? { runs } : {}),
  };
}


