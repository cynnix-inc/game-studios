import { createSaveService } from '@cynnix-studios/game-foundation';

import { usePlayerStore } from '../state/usePlayerStore';
import { useSettingsStore } from '../state/useSettingsStore';
import { mergeSettingsLww, isSudokuSettingsV1, type SudokuSettingsV1 } from './settingsModel';
import { pullSave, pushSave } from './sync';

const GAME_KEY = 'sudoku';
const SLOT = 'settings';

const saveService = createSaveService();

const SETTINGS_WRITE_DEBOUNCE_MS = 250;
const SETTINGS_SYNC_DEBOUNCE_MS = 800;

let pendingSettingsWrite: SudokuSettingsV1 | null = null;
let writeTimer: ReturnType<typeof setTimeout> | null = null;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let flushListenerRegistered = false;

function defaultSettings(deviceId: string): SudokuSettingsV1 {
  return {
    schemaVersion: 1,
    kind: 'sudoku_settings',
    updatedAtMs: 0,
    updatedByDeviceId: deviceId,
    extra: {},
  };
}

/**
 * Update settings immediately in the in-memory store, then persist + (best-effort) sync
 * in a debounced manner to avoid spamming storage/network while users drag controls.
 */
export function updateLocalSettings(next: SudokuSettingsV1): void {
  const store = useSettingsStore.getState();
  store.setSettings(next);

  pendingSettingsWrite = next;
  ensureFlushOnPageHide();

  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    void flushPendingSettingsWrite();
  }, SETTINGS_WRITE_DEBOUNCE_MS);

  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void syncSettingsOnce();
  }, SETTINGS_SYNC_DEBOUNCE_MS);
}

/**
 * Persist any debounced settings change immediately.
 *
 * Called by the debounce timer, and by the app's flush points (tab close / background)
 * so a toggle followed by an immediate close is not silently dropped.
 * Never throws: a storage failure surfaces as sync status `error` instead.
 */
export async function flushPendingSettingsWrite(): Promise<void> {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  const toWrite = pendingSettingsWrite;
  pendingSettingsWrite = null;
  if (!toWrite) return;
  try {
    await saveService.local.write({ gameKey: GAME_KEY, slot: SLOT, data: toWrite });
  } catch (e) {
    // Storage full/blocked (e.g. Safari private mode). Do not leave an unhandled rejection,
    // and tell the UI the preference is not persisted.
    useSettingsStore.getState().setSync({
      syncStatus: 'error',
      lastError: e instanceof Error ? e.message : 'Failed to save settings on this device',
    });
  }
}

function ensureFlushOnPageHide(): void {
  if (flushListenerRegistered) return;
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  flushListenerRegistered = true;
  const flush = () => {
    void flushPendingSettingsWrite();
  };
  // `pagehide` covers mobile-web app switches (where timers freeze before the debounce fires);
  // `beforeunload` covers desktop tab close.
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
}

export async function clearLocalSettings(): Promise<void> {
  await saveService.local.clear(GAME_KEY, SLOT);
}

/**
 * Load settings for boot. NEVER throws: boot must reach "ready" even when local storage is
 * corrupt, full, or blocked (Safari private mode, site data blocked) — otherwise the player is
 * stranded on the loading screen on every launch.
 */
export async function loadLocalSettings(): Promise<SudokuSettingsV1> {
  const deviceId = usePlayerStore.getState().deviceId ?? 'unknown';

  let parsed: unknown = undefined;
  try {
    const saved = await saveService.local.read<Record<string, unknown>>(GAME_KEY, SLOT);
    parsed = saved?.data;
  } catch {
    // Unreadable storage: fall through to in-memory defaults.
    parsed = undefined;
  }

  if (isSudokuSettingsV1(parsed)) {
    useSettingsStore.getState().setSettings(parsed);
    return parsed;
  }

  const created = defaultSettings(deviceId);
  // Best-effort persistence of the first-run defaults; a write failure must not block boot.
  try {
    await saveService.local.write({ gameKey: GAME_KEY, slot: SLOT, data: created });
  } catch {
    // Keep going with in-memory defaults.
  }
  useSettingsStore.getState().setSettings(created);
  return created;
}

export async function syncSettingsOnce(): Promise<void> {
  const store = useSettingsStore.getState();
  store.setSync({ syncStatus: 'syncing', lastError: null });

  const local = store.settings ?? (await loadLocalSettings());

  const pulled = await pullSave(SLOT);
  if (!pulled.ok) {
    // Expected when signed out; keep settings local-only until authenticated.
    if (pulled.error.code === 'not_authenticated') {
      store.setSync({ syncStatus: 'idle', lastError: null });
      return;
    }
    store.setSync({ syncStatus: 'error', lastError: pulled.error.message });
    return;
  }

  const remoteRaw = pulled.data;
  const remote = remoteRaw == null ? null : isSudokuSettingsV1(remoteRaw) ? remoteRaw : null;
  if (remoteRaw != null && !remote) {
    store.setSync({ syncStatus: 'error', lastError: 'Remote settings invalid' });
    return;
  }

  // Re-read after the network round-trip: the player may have changed a setting while the pull
  // was in flight. Merging against the pre-await snapshot would silently revert that change.
  const current = useSettingsStore.getState().settings ?? local;

  const winner = remote ? mergeSettingsLww(current, remote) : current;
  if (winner !== current) {
    try {
      await saveService.local.write({ gameKey: GAME_KEY, slot: SLOT, data: winner });
    } catch {
      // Storage unavailable; still apply in memory so the UI matches the account.
    }
    useSettingsStore.getState().setSettings(winner);
  }

  // If local is newer (or remote missing), push local.
  if (!remote || winner === current) {
    const pushed = await pushSave(SLOT, winner);
    if (!pushed.ok) {
      store.setSync({ syncStatus: 'error', lastError: pushed.error.message });
      return;
    }
    // If not applied (expected when not configured / signed out), report idle rather than ok.
    if (!pushed.applied) {
      store.setSync({ syncStatus: 'idle', lastError: null });
      return;
    }
  }

  store.setSync({ syncStatus: 'ok', lastSyncAtMs: Date.now(), lastError: null });
}


