import type { GameSave } from '@cynnix-studios/game-foundation';
import { getLastNUtcDateKeys } from '@cynnix-studios/sudoku-core';

import { decideMainSaveSyncAction, type MainSaveSyncAction } from './authSyncPolicy';
import { activeAccountId, onAccountChanged, onAccountWrite } from './accountScope';
import { accountTransport, sameValue, StaleRevision, type AccountSnapshot, type AccountTransport } from './accountSyncTransport';
import { syncBoards } from './accountBoardSync';
import { saveService } from './saves';
import { mergeDailyResults } from './dailyCompletion';
import { mergePersonalBests } from './personalBests';
import { observeRecordSaves, retryRecordSaves, unsavedRecords } from './recordRecovery';
import { syncAccountStats, verifiedLegacyStats } from './stats';
import { getAccountProgress, importAccountHistory, mergeAccountProgress } from './progression';

export type AccountSyncState = 'local' | 'pending' | 'saving' | 'confirmed' | 'unavailable';
let syncState: AccountSyncState = 'local';
let epoch = 0;
let changes = 0;
let task: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const observers = new Set<() => void>();

export function accountSyncState() {
  if (syncState === 'confirmed' && unsavedRecords(activeAccountId())) return 'pending';
  return syncState;
}
observeRecordSaves(() => { observers.forEach(listener => listener()); });
export function observeAccountSync(listener: () => void) {
  observers.add(listener);
  return () => { observers.delete(listener); };
}

function setState(state: AccountSyncState) {
  syncState = state;
  observers.forEach((listener) => listener());
}

onAccountChanged(() => {
  epoch++;
  task = null;
  clearTimeout(timer);
  setState(activeAccountId() ? 'pending' : 'local');
});

export function listenForAccountWrites() {
  const request = () => {
    const owner = activeAccountId();
    if (!owner) return;
    changes++;
    setState('pending');
    clearTimeout(timer);
    timer = setTimeout(() => { void syncSignedInSaveSlotsOnce(owner); }, 1_200);
  };
  const stopLocal = onAccountWrite(request);
  return () => { stopLocal(); clearTimeout(timer); };
}

async function syncRecords(owner: string, snapshot: AccountSnapshot, api: AccountTransport) {
  const { slots, legacy, daily } = snapshot;
  const history = verifiedLegacyStats(legacy.stats);
  const save = async (key: string, value: object) => {
    const existing = slots[key];
    if (!sameValue(existing?.value, value)) await api.compareAndSwap(key, existing?.revision ?? 0, value);
  };
  await syncAccountStats(owner, slots.stats, history, api);
  await save('results', await mergeDailyResults(owner, slots.results?.value, daily));
  await save('bests', await mergePersonalBests(owner, slots.bests?.value));
  if (slots.progress) await mergeAccountProgress(owner, slots.progress.value);
  await importAccountHistory(owner, history, daily);
  await save('progress', await getAccountProgress(owner));
}

async function reconcile(owner: string) {
  const api = await accountTransport(owner);
  for (let attempt = 0; attempt < 3; attempt++) {
    const snapshot = await api.snapshot();
    try {
      const ready = await syncBoards(saveService.local, owner, snapshot, api);
      await syncRecords(owner, snapshot, api);
      return ready;
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
      // Another device committed first. Read again and reconcile against
      // that version, never retry a stale write with an incremented number.
    }
  }
  throw new Error('Account saves are changing on another device.');
}

export async function syncSignedInSaveSlotsOnce(owner: string, opts?: { force?: boolean }): Promise<void> {
  if (opts?.force && activeAccountId() === owner) await retryRecordSaves(owner);
  if (activeAccountId() !== owner) return;
  if (task) {
    await task;
    if (activeAccountId() !== owner || !opts?.force || accountSyncState() === 'confirmed') return;
    if (task) return task;
  }
  clearTimeout(timer);
  const start = changes;
  const scope = epoch;
  setState('saving');
  task = reconcile(owner).then((ready) => {
    if (scope !== epoch) return;
    setState(ready && start === changes && !unsavedRecords(owner) ? 'confirmed' : 'pending');
  }, () => {
    if (scope === epoch) setState('unavailable');
  }).finally(() => {
    if (scope !== epoch) return;
    task = null;
    // A new local change may have happened while a slow request was in
    // flight. Coalesce it, even if the normal debounce has already fired.
    if (changes !== start) {
      clearTimeout(timer);
      timer = setTimeout(() => { void syncSignedInSaveSlotsOnce(owner); }, 1_200);
    }
  });
  return task;
}

// V1 data helpers remain available for inspecting older records. V2 never
// applies the timestamp policy or uploads the unowned retry queue.
type CloudSaveRow = {
  game_key: string;
  slot: string;
  data: unknown;
  updated_at: string; // ISO
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

export function extractClientUpdatedAtMs(data: unknown): number | null {
  if (!isObject(data)) return null;
  const v = data.clientUpdatedAtMs;
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (v < 0) return null;
  return Math.floor(v);
}

function parseIsoMs(iso: string): number | null {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function comparableLocalUpdatedAtMs(saved: GameSave<object> | null): number | null {
  if (!saved) return null;
  return extractClientUpdatedAtMs(saved.data) ?? saved.updatedAtMs ?? null;
}

function comparableCloudUpdatedAtMs(row: CloudSaveRow | null): number | null {
  if (!row) return null;
  return extractClientUpdatedAtMs(row.data) ?? parseIsoMs(row.updated_at);
}

export function computeSlotSyncAction(args: {
  local: GameSave<object> | null;
  cloud: CloudSaveRow | null;
}): MainSaveSyncAction {
  return decideMainSaveSyncAction({
    localUpdatedAtMs: comparableLocalUpdatedAtMs(args.local),
    cloudUpdatedAtMs: comparableCloudUpdatedAtMs(args.cloud),
  });
}

export type PendingDailySubmissionEntry = {
  utc_date: string;
  client_submission_id: string;
  createdAtMs?: number;
} & Record<string, unknown>;

export type PendingDailySubmissionsQueue = {
  byUtcDate: Record<string, PendingDailySubmissionEntry>;
};

function isPendingEntry(v: unknown): v is PendingDailySubmissionEntry {
  if (!isObject(v)) return false;
  return typeof v.utc_date === 'string' && v.utc_date.length > 0 && typeof v.client_submission_id === 'string';
}

/** Returns null when the value is not a queue document we understand (so we never clobber it). */
export function parsePendingDailySubmissionsQueue(data: unknown): PendingDailySubmissionsQueue | null {
  if (!isObject(data)) return null;
  const raw = data.byUtcDate;
  if (!isObject(raw)) return null;
  const byUtcDate: Record<string, PendingDailySubmissionEntry> = {};
  for (const [key, entry] of Object.entries(raw)) {
    if (!isPendingEntry(entry)) return null;
    byUtcDate[key] = entry;
  }
  return { byUtcDate };
}

function entryCreatedAtMs(entry: PendingDailySubmissionEntry): number {
  const v = entry.createdAtMs;
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/**
 * Union of two queues, keyed by utc_date (one ranked submission per day).
 * Entries outside the 30-day submission window are dropped, matching the flush eligibility rule,
 * so an entry the cloud copy still remembers cannot be resurrected forever.
 */
export function mergePendingDailySubmissionsQueues(
  a: PendingDailySubmissionsQueue,
  b: PendingDailySubmissionsQueue,
  opts?: { nowMs?: number },
): PendingDailySubmissionsQueue {
  const nowMs = opts?.nowMs ?? Date.now();
  const eligible = new Set(getLastNUtcDateKeys(nowMs, 30));
  const byUtcDate: Record<string, PendingDailySubmissionEntry> = {};

  for (const source of [a, b]) {
    for (const [utcDate, entry] of Object.entries(source.byUtcDate)) {
      if (!eligible.has(entry.utc_date)) continue;
      const existing = byUtcDate[utcDate];
      if (!existing) {
        byUtcDate[utcDate] = entry;
        continue;
      }
      if (entryCreatedAtMs(entry) > entryCreatedAtMs(existing)) byUtcDate[utcDate] = entry;
    }
  }

  return { byUtcDate };
}


