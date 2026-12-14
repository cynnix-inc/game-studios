import { useSettingsStore } from '../../state/useSettingsStore';
import type { SudokuSettingsV1 } from '../settingsModel';
import { setAccountOwner } from '../accountScope';

const slots = new Map<string, SudokuSettingsV1>();
const read = jest.fn(async (_key: string, slot: string) => slots.has(slot) ? { data: slots.get(slot)! } : null);
const write = jest.fn(async (save: { slot: string; data: SudokuSettingsV1 }) => {
  slots.set(save.slot, save.data);
  return { ok: true };
});
const clear = jest.fn(async (_key: string, slot: string) => { slots.delete(slot); });
const pull = jest.fn();
const push = jest.fn();

jest.mock('../../state/usePlayerStore', () => ({ usePlayerStore: { getState: () => ({ deviceId: 'device' }) } }));
jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({ local: { read, write, clear } }),
}));
jest.mock('../sync', () => ({
  pullSave: (...args: unknown[]) => pull(...args),
  pushSave: (...args: unknown[]) => push(...args),
}));

import { clearLocalSettings, flushPendingSettingsWrite, loadLocalSettings, syncSettingsOnce, updateLocalSettings } from '../settings';

const state = useSettingsStore.getState;
function preferences(updatedAtMs: number, zenMode: boolean): SudokuSettingsV1 {
  return { schemaVersion: 1, kind: 'sudoku_settings', updatedAtMs, updatedByDeviceId: 'device', toggles: { zenMode } };
}
async function signIn(owner: string | null) {
  setAccountOwner(owner);
  await loadLocalSettings();
}
beforeEach(async () => {
  jest.useFakeTimers();
  slots.clear();
  slots.set('settings', preferences(999, true));
  pull.mockReset().mockResolvedValue({ ok: true, data: preferences(10, false) });
  push.mockReset().mockResolvedValue({ ok: true, applied: true });
  await signIn(null);
  write.mockClear();
});
afterEach(async () => {
  await signIn(null);
  jest.useRealTimers();
});

test('a pending Zen edit from A never overwrites the older preferences of B or a guest', async () => {
  await signIn('A');
  updateLocalSettings(preferences(500, true));
  setAccountOwner('B');
  expect(state()).toMatchObject({ settings: null, owner: 'B', syncStatus: 'idle', lastSyncAtMs: null });
  await syncSettingsOnce();
  await jest.advanceTimersByTimeAsync(1000);
  expect(pull).toHaveBeenCalledTimes(1);
  expect(pull).toHaveBeenCalledWith('settings', 'B');
  expect(push).not.toHaveBeenCalled();
  expect(state().settings).toEqual(preferences(10, false));
  expect(slots.get('settings:account:A')).toEqual(preferences(500, true));
  expect(slots.get('settings:account:B')).toEqual(preferences(10, false));
  expect(slots.get('settings')).toEqual(preferences(999, true));
  await signIn('A');
  expect(state().settings).toEqual(preferences(500, true));
  await syncSettingsOnce();
  expect(push).toHaveBeenCalledWith('settings', preferences(500, true), 'A');
  await signIn(null);
  expect(state().settings).toEqual(preferences(999, true));
  updateLocalSettings(preferences(1000, false));
  await jest.advanceTimersByTimeAsync(1000);
  expect(slots.get('settings')).toEqual(preferences(1000, false));
  expect(pull).toHaveBeenCalledTimes(2);
  expect(push).toHaveBeenCalledTimes(1);
});

test('signing out and back into the same account invalidates an earlier pull', async () => {
  slots.set('settings:account:A', preferences(20, false));
  await signIn('A');
  let finish!: (result: unknown) => void;
  pull.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const started = syncSettingsOnce();
  await signIn('B');
  await signIn('A');
  finish({ ok: true, data: preferences(5000, true) });
  await started;
  expect(state()).toMatchObject({ owner: 'A', syncStatus: 'idle', settings: preferences(20, false) });
  expect(write).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
});

test('a late upload cannot claim success or failure for the next account', async () => {
  slots.set('settings:account:A', preferences(20, true));
  await signIn('A');
  let finish!: (result: unknown) => void;
  push.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const started = syncSettingsOnce();
  await jest.advanceTimersByTimeAsync(1);
  expect(push).toHaveBeenCalledWith('settings', preferences(20, true), 'A');
  await signIn('B');
  finish({ ok: false, error: { message: 'offline' } });
  await started;
  expect(state()).toMatchObject({ owner: 'B', syncStatus: 'idle', lastError: null, lastSyncAtMs: null });
});

test('late reads do not replace a new account and clearing the current one preserves guest settings', async () => {
  let finish!: (result: { data: SudokuSettingsV1 }) => void;
  read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  setAccountOwner('A');
  const pending = loadLocalSettings();
  await jest.advanceTimersByTimeAsync(1);
  await signIn('B');
  updateLocalSettings(preferences(30, false));
  await flushPendingSettingsWrite();
  finish({ data: preferences(1000, true) });
  await pending;
  expect(state().settings).toEqual(preferences(30, false));
  await clearLocalSettings();
  expect(slots.has('settings:account:B')).toBe(false);
  expect(slots.get('settings')).toEqual(preferences(999, true));
});

test('unreadable account settings cannot upload defaults or erase a damaged record', async () => {
  slots.set('settings:account:A', { bad: true } as unknown as SudokuSettingsV1);
  await signIn('A');
  expect(state().syncStatus).toBe('error');
  await syncSettingsOnce();
  expect(write).not.toHaveBeenCalled();
  expect(pull).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
  expect(slots.get('settings:account:A')).toEqual({ bad: true });
});
