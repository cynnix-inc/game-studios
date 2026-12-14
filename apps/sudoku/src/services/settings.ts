import { createSaveService } from '@cynnix-studios/game-foundation';

import { usePlayerStore } from '../state/usePlayerStore';
import { useSettingsStore } from '../state/useSettingsStore';
import { accountSlot, activeAccountId, onAccountChanged } from './accountScope';
import { mergeSettingsLww, isSudokuSettingsV1, type SudokuSettingsV1 } from './settingsModel';
import { pullSave, pushSave } from './sync';

const GAME_KEY = 'sudoku';
const SLOT = 'settings';
const storage = createSaveService({ strictReads: true }).local;
const SETTINGS_WRITE_DEBOUNCE_MS = 250;
const SETTINGS_SYNC_DEBOUNCE_MS = 800;

type Scope = { owner: string | null; generation: number };
let generation = 0;
let syncRequest = 0;
let pendingSettingsWrite: (Scope & { data: SudokuSettingsV1 }) | null = null;
let writeTimer: ReturnType<typeof setTimeout> | null = null;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let flushListenerRegistered = false;
let writes = Promise.resolve();
let loading: Promise<SudokuSettingsV1> | null = null;
let unreadable = false;

function currentScope(): Scope {
  return { owner: activeAccountId(), generation };
}

function current(scope: Scope) {
  return scope.generation === generation && activeAccountId() === scope.owner && useSettingsStore.getState().owner === scope.owner;
}

function defaultSettings(): SudokuSettingsV1 {
  return {
    schemaVersion: 1,
    kind: 'sudoku_settings',
    updatedAtMs: 0,
    updatedByDeviceId: usePlayerStore.getState().deviceId ?? 'unknown',
    extra: {},
  };
}

function switchOwner() {
  // Invalidate requests even for a rapid A -> B -> A switch. Flush the previous
  // player's pending edit under its captured key before reloading the new one.
  generation++;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = null;
  void flushPendingSettingsWrite();
  unreadable = false;
  loading = null;
  useSettingsStore.getState().resetForOwner(activeAccountId());
  void loadLocalSettings();
}
onAccountChanged(switchOwner);
if (useSettingsStore.getState().owner !== activeAccountId()) switchOwner();

function reportError(scope: Scope, error: unknown) {
  if (!current(scope)) return;
  useSettingsStore.getState().setSync({
    syncStatus: 'error',
    lastError: error instanceof Error ? error.message : 'Could not save settings.',
  });
}

function persist(scope: Scope, data: SudokuSettingsV1) {
  const task = writes.then(async () => {
    const result = await storage.write({ gameKey: GAME_KEY, slot: accountSlot(SLOT, scope.owner), data });
    if (!result.ok) throw new Error('Could not save settings on this device.');
  });
  writes = task.catch(() => undefined);
  return task;
}

/** Update the UI immediately. Only the player's own changes enter the sync queue. */
export function updateLocalSettings(next: SudokuSettingsV1): void {
  const scope = currentScope();
  if (!current(scope)) return;
  useSettingsStore.getState().setSettings(next);
  if (unreadable) {
    reportError(scope, new Error('Stored settings could not be read. Try again after reloading.'));
    return;
  }
  pendingSettingsWrite = { ...scope, data: next };
  ensureFlushOnPageHide();
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => { void flushPendingSettingsWrite(); }, SETTINGS_WRITE_DEBOUNCE_MS);
  if (syncTimer) clearTimeout(syncTimer);
  if (scope.owner) {
    syncTimer = setTimeout(() => {
      syncTimer = null;
      if (current(scope)) void syncSettingsOnce();
    }, SETTINGS_SYNC_DEBOUNCE_MS);
  }
}

export async function flushPendingSettingsWrite(): Promise<void> {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = null;
  const edit = pendingSettingsWrite;
  pendingSettingsWrite = null;
  if (!edit) return writes;
  try {
    await persist(edit, edit.data);
  } catch (error) {
    reportError(edit, error);
  }
}

function ensureFlushOnPageHide(): void {
  if (flushListenerRegistered) return;
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  flushListenerRegistered = true;
  const flush = () => { void flushPendingSettingsWrite(); };
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
}

export async function clearLocalSettings(): Promise<void> {
  const scope = currentScope();
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = null;
  syncRequest++;
  await flushPendingSettingsWrite();
  await storage.clear(GAME_KEY, accountSlot(SLOT, scope.owner));
}

/** Unreadable records must not be overwritten by first-run defaults or a cloud pull. */
export function loadLocalSettings(): Promise<SudokuSettingsV1> {
  if (loading) return loading;
  const scope = currentScope();
  const initial = useSettingsStore.getState().settings;
  const operation = (async () => {
    await flushPendingSettingsWrite();
    let data = defaultSettings();
    try {
      const saved = await storage.read<SudokuSettingsV1>(GAME_KEY, accountSlot(SLOT, scope.owner));
      if (saved != null && !isSudokuSettingsV1(saved.data)) throw new Error('Unrecognised local settings.');
      if (saved) data = saved.data;
      if (current(scope)) unreadable = false;
    } catch (error) {
      if (current(scope)) unreadable = true;
      reportError(scope, error);
      data = initial ?? data;
    }
    // A concurrent edit wins over the older disk read.
    if (current(scope) && useSettingsStore.getState().settings === initial) {
      useSettingsStore.getState().setSettings(data);
    }
    return data;
  })();
  loading = operation;
  void operation.then(() => { if (loading === operation) loading = null; });
  return operation;
}

export async function syncSettingsOnce(): Promise<void> {
  const scope = currentScope();
  const owner = scope.owner;
  if (!owner || !current(scope)) return;
  const request = ++syncRequest;
  const active = () => request === syncRequest && current(scope);
  const store = useSettingsStore.getState();
  store.setSync({ syncStatus: 'syncing', lastError: null });
  try {
    if (!store.settings || loading || unreadable) await loadLocalSettings();
    if (!active() || unreadable) return;

    const pulled = await pullSave(SLOT, owner);
    if (!active()) return;
    if (!pulled.ok) {
      if (pulled.error.code === 'not_authenticated') {
        store.setSync({ syncStatus: 'idle', lastError: null });
        return;
      }
      throw new Error(pulled.error.message);
    }
    if (pulled.data != null && !isSudokuSettingsV1(pulled.data)) throw new Error('Remote settings invalid');
    const remote = pulled.data;
    const local = useSettingsStore.getState().settings;
    if (!local) return;
    const winner = remote ? mergeSettingsLww(local, remote) : local;
    if (winner !== local) {
      // An older debounced local write must never land after the winning remote value.
      if (pendingSettingsWrite) await flushPendingSettingsWrite();
      if (!active() || useSettingsStore.getState().settings !== local) return;
      await persist(scope, winner);
      if (!active() || useSettingsStore.getState().settings !== local) return;
      store.setSettings(winner);
    } else {
      const pushed = await pushSave(SLOT, winner, owner);
      if (!active() || useSettingsStore.getState().settings !== local) return;
      if (!pushed.ok) throw new Error(pushed.error.message);
      if (!pushed.applied) {
        store.setSync({ syncStatus: 'idle', lastError: null });
        return;
      }
    }
    store.setSync({ syncStatus: 'ok', lastSyncAtMs: Date.now(), lastError: null });
  } catch (error) {
    if (active()) reportError(scope, error);
  }
}
