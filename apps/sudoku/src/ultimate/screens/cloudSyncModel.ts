import type { SettingsSyncStatus } from '../../state/useSettingsStore';

/**
 * Cloud sync row (Settings) — pure state -> label mapping.
 *
 * The row reflects the settings-sync pipeline (`useSettingsStore.syncStatus` /
 * `lastSyncAtMs`), because that is the sync state the app actually maintains:
 * `syncSettingsOnce()` runs at boot / on auth changes (AuthBootstrap) and after
 * every settings change (debounced in services/settings.ts). Stats sync runs at
 * the same moments through the same auth gate but tracks no status of its own.
 *
 * The player store's `puzzleSyncStatus` fields are deliberately NOT read here:
 * their only writers (`pullAndMergeCurrentPuzzle` / `pushCurrentPuzzle` in
 * services/sync.ts) have no callers today, so that state is permanently 'idle'
 * and showing it would be showing dead data.
 *
 * Status semantics (from services/settings.ts):
 * - 'idle'    — no cloud sync in effect: signed out / backend not configured
 *               (sync attempts land back on 'idle' in both cases), or boot has
 *               not attempted a sync yet. Guests always live here.
 * - 'syncing' — a sync round-trip is in flight.
 * - 'ok'      — last sync round-trip succeeded; `lastSyncAtMs` was stamped.
 * - 'error'   — last sync attempt failed; it is retried on the next settings
 *               change and at every boot / auth change.
 */
export function cloudSyncRowValue(args: {
  status: SettingsSyncStatus;
  lastSyncAtMs: number | null;
  nowMs: number;
}): string {
  const { status, lastSyncAtMs, nowMs } = args;
  switch (status) {
    case 'syncing':
      return 'Syncing…';
    case 'error':
      return 'Offline — will retry';
    case 'ok':
      // `lastSyncAtMs` is stamped on every transition to 'ok'; the fallback covers
      // a restored/partial state rather than inventing a timestamp.
      return lastSyncAtMs != null ? `Synced · ${formatRelativeSyncTime(lastSyncAtMs, nowMs)}` : 'Synced';
    case 'idle':
      // Signed out (or backend not configured): everything is saved locally only.
      // A stale lastSyncAtMs from before signing out must not resurface as "Synced".
      return 'Not signed in';
  }
}

/**
 * Short relative-time phrase for the sync row ("just now", "5m ago", "3h ago", "2d ago").
 * No existing helper in the app formats a past timestamp relative to now (the timer
 * helpers format durations), so this lives here with the row that needs it.
 *
 * Clock skew safety: a timestamp that appears to be in the future (device clock moved
 * back, or the caller's `nowMs` snapshot predates the sync) clamps to "just now".
 */
export function formatRelativeSyncTime(syncedAtMs: number, nowMs: number): string {
  const deltaMs = Math.max(0, nowMs - syncedAtMs);
  const minutes = Math.floor(deltaMs / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
