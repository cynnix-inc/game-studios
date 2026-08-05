import { createSaveService, fetchWithTimeout, type GameSave } from '@cynnix-studios/game-foundation';
import { getLastNUtcDateKeys } from '@cynnix-studios/sudoku-core';
import { getSupabasePublicEnv } from '@cynnix-studios/supabase';

import { decideMainSaveSyncAction, type MainSaveSyncAction } from './authSyncPolicy';
import { getAccessToken } from './auth';
import { clearLocalStats } from './stats';

const GAME_KEY = 'sudoku';
const saveService = createSaveService();

export type CloudSaveSlot = 'main' | 'pending_daily_submissions';

const PENDING_SLOT: CloudSaveSlot = 'pending_daily_submissions';

/**
 * Local-only marker recording which account the account-scoped local slots belong to.
 * Never uploaded.
 */
const SYNC_OWNER_SLOT = 'sync_owner_v1';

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

function supabaseRestBaseUrl(): string {
  const { url } = getSupabasePublicEnv();
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

function supabaseAnonKey(): string {
  return getSupabasePublicEnv().anonKey;
}

function buildRestUrl(path: string, params: Record<string, string>): string {
  const base = supabaseRestBaseUrl();
  const u = new URL(`${base}${path.startsWith('/') ? '' : '/'}${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

async function restGetJson<T>(args: { url: string; token: string }): Promise<{ ok: true; data: T } | { ok: false; error: { code: string; message: string } }> {
  try {
    const res = await fetchWithTimeout(
      args.url,
      {
        method: 'GET',
        headers: {
          apikey: supabaseAnonKey(),
          accept: 'application/json',
          authorization: `Bearer ${args.token}`,
        },
      },
      { timeoutMs: 10_000, maxAttempts: 3, idempotent: true },
    );
    if (!res.ok) return { ok: false, error: { code: `http_${res.status}`, message: `HTTP ${res.status}` } };
    const json = (await res.json()) as T;
    return { ok: true, data: json };
  } catch (e) {
    return { ok: false, error: { code: 'network_error', message: e instanceof Error ? e.message : String(e) } };
  }
}

async function fetchCloudSaveRow(slot: CloudSaveSlot, token: string): Promise<CloudSaveRow | null> {
  const url = buildRestUrl('/rest/v1/saves', {
    select: 'game_key,slot,data,updated_at',
    game_key: `eq.${GAME_KEY}`,
    slot: `eq.${slot}`,
    limit: '1',
  });

  const res = await restGetJson<CloudSaveRow[]>({ url, token });
  if (!res.ok) return null;
  return res.data?.[0] ?? null;
}

async function upsertSaveToCloud(args: { slot: CloudSaveSlot; data: unknown; token: string }): Promise<{ ok: true } | { ok: false; error: { code: string; message: string } }> {
  const base = process.env.EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL;
  if (!base) return { ok: false, error: { code: 'missing_functions_url', message: 'Missing EXPO_PUBLIC_SUPABASE_FUNCTIONS_URL' } };

  try {
    const res = await fetchWithTimeout(
      `${base}/upsert-save`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${args.token}`,
        },
        body: JSON.stringify({
          game_key: GAME_KEY,
          slot: args.slot,
          data: args.data,
        }),
      },
      { timeoutMs: 10_000, maxAttempts: 1, idempotent: true },
    );
    if (!res.ok) return { ok: false, error: { code: `http_${res.status}`, message: `HTTP ${res.status}` } };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: { code: 'network_error', message: e instanceof Error ? e.message : String(e) } };
  }
}

// --- Pending daily submissions queue -------------------------------------------------
//
// This slot is a RETRY QUEUE of ranked daily scores, not a document. Syncing it with
// last-writer-wins (as the other slots do) silently deletes queued scores: a device that
// flushes its queue writes an EMPTY queue with a fresh timestamp, and any device whose queue
// is "older" then has its unsent score replaced by that empty copy. Queues merge by union on
// the idempotency key instead; re-sending an already-accepted entry is harmless because
// submit-score is idempotent on client_submission_id.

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

function queuesEqual(a: PendingDailySubmissionsQueue | null, b: PendingDailySubmissionsQueue | null): boolean {
  if (!a || !b) return false;
  const aKeys = Object.keys(a.byUtcDate).sort();
  const bKeys = Object.keys(b.byUtcDate).sort();
  if (aKeys.length !== bKeys.length) return false;
  for (let i = 0; i < aKeys.length; i++) {
    const key = aKeys[i]!;
    if (key !== bKeys[i]) return false;
    if (a.byUtcDate[key]!.client_submission_id !== b.byUtcDate[key]?.client_submission_id) return false;
  }
  return true;
}

const EMPTY_QUEUE: PendingDailySubmissionsQueue = { byUtcDate: {} };

async function syncPendingDailySubmissionsSlot(token: string): Promise<void> {
  const localSave = await saveService.local.read<object>(GAME_KEY, PENDING_SLOT);
  const cloudRow = await fetchCloudSaveRow(PENDING_SLOT, token);

  const local = parsePendingDailySubmissionsQueue(localSave?.data);
  const cloud = parsePendingDailySubmissionsQueue(cloudRow?.data);

  // A cloud row we cannot parse is left untouched rather than overwritten.
  if (cloudRow && !cloud) return;
  if (!localSave && !cloudRow) return;

  const merged = mergePendingDailySubmissionsQueues(local ?? EMPTY_QUEUE, cloud ?? EMPTY_QUEUE);

  if (!queuesEqual(merged, local)) {
    // Re-read immediately before writing: a concurrent flush may have enqueued or removed
    // entries during the network round-trip. Union again so nothing is dropped.
    const fresh = parsePendingDailySubmissionsQueue(
      (await saveService.local.read<object>(GAME_KEY, PENDING_SLOT))?.data,
    );
    const finalLocal = mergePendingDailySubmissionsQueues(merged, fresh ?? EMPTY_QUEUE);
    await saveService.local.write({
      gameKey: GAME_KEY,
      slot: PENDING_SLOT,
      data: { ...finalLocal, clientUpdatedAtMs: Date.now() },
    });
  }

  if (!queuesEqual(merged, cloud)) {
    // Stamp a fresh clientUpdatedAtMs so the server's last-writer-wins upsert accepts the union.
    await upsertSaveToCloud({ slot: PENDING_SLOT, data: { ...merged, clientUpdatedAtMs: Date.now() }, token });
  }
}

// --- Account ownership of local data --------------------------------------------------

function readOwnerUserId(data: unknown): string | null {
  if (!isObject(data)) return null;
  const v = data.userId;
  return typeof v === 'string' && v.length > 0 ? v : null;
}

async function getLocalDataOwnerUserId(): Promise<string | null> {
  const saved = await saveService.local.read<object>(GAME_KEY, SYNC_OWNER_SLOT);
  return readOwnerUserId(saved?.data);
}

async function setLocalDataOwnerUserId(userId: string): Promise<void> {
  await saveService.local.write({ gameKey: GAME_KEY, slot: SYNC_OWNER_SLOT, data: { userId } });
}

/**
 * Drop the account-scoped local data (in-progress save, queued daily scores, stats).
 *
 * Called on sign-out and whenever a different account signs in on this device, so account B never
 * inherits — or uploads — account A's puzzle, play history, or queued leaderboard scores.
 * Deliberately keeps device-scoped data (settings, cached daily puzzles) and keeps the ownership
 * marker, so anything the app writes after sign-out is still attributed to the account that wrote it.
 */
export async function clearLocalAccountScopedData(): Promise<void> {
  const steps: Array<Promise<void>> = [
    saveService.local.clear(GAME_KEY, 'main'),
    saveService.local.clear(GAME_KEY, PENDING_SLOT),
    clearLocalStats(),
  ];
  // Best-effort: one unwritable slot must not abort the rest of the cleanup.
  await Promise.all(steps.map((p) => p.catch(() => undefined)));
}

let syncInFlight: Promise<void> | null = null;
let lastSyncedUserId: string | null = null;
let lastSyncedAtMs: number | null = null;

export async function syncSignedInSaveSlotsOnce(userId: string, opts?: { force?: boolean }): Promise<void> {
  if (syncInFlight) return syncInFlight;

  const force = Boolean(opts?.force);
  const MIN_INTERVAL_MS = 30_000;
  if (!force && lastSyncedUserId === userId && lastSyncedAtMs != null && Date.now() - lastSyncedAtMs < MIN_INTERVAL_MS) return;

  syncInFlight = (async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;

      // Data left on this device by a DIFFERENT account must never be pushed into this one.
      // (An owner of `null` is guest data, which is intentionally carried into the account.)
      const owner = await getLocalDataOwnerUserId();
      if (owner && owner !== userId) await clearLocalAccountScopedData();
      if (owner !== userId) await setLocalDataOwnerUserId(userId);

      // Sync main + pending submissions (best-effort). Failures are non-fatal.
      const slots: CloudSaveSlot[] = ['main', PENDING_SLOT];
      for (const slot of slots) {
        if (slot === PENDING_SLOT) {
          // A retry queue must be merged, never last-writer-wins replaced.
          await syncPendingDailySubmissionsSlot(token);
          continue;
        }

        const local = await saveService.local.read<object>(GAME_KEY, slot);
        const cloud = await fetchCloudSaveRow(slot, token);
        const action = computeSlotSyncAction({ local, cloud });

        if (action === 'push') {
          if (!local) continue;
          await upsertSaveToCloud({ slot, data: local.data, token });
          continue;
        }

        if (action === 'pull') {
          if (!cloud) continue;
          // Preserve clientUpdatedAtMs if present in cloud data.
          await saveService.local.write({
            gameKey: GAME_KEY,
            slot,
            data: cloud.data as object,
          });
          continue;
        }
      }

      lastSyncedUserId = userId;
      lastSyncedAtMs = Date.now();
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

export async function migrateGuestLocalSavesToCloud(args: { token: string }): Promise<void> {
  // Best-effort: push the two relevant local slots to cloud.
  const slots: CloudSaveSlot[] = ['main', PENDING_SLOT];
  for (const slot of slots) {
    if (slot === PENDING_SLOT) {
      // Union the guest's queued scores with the account's, instead of replacing the account's.
      await syncPendingDailySubmissionsSlot(args.token);
      continue;
    }
    const local = await saveService.local.read<object>(GAME_KEY, slot);
    if (!local) continue;
    await upsertSaveToCloud({ slot, data: local.data, token: args.token });
  }
}


