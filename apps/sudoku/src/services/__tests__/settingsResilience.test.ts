/**
 * Settings must never be able to strand the app or silently discard a preference:
 *  - boot must proceed on defaults when the stored value is corrupt or storage is blocked;
 *  - a change made while a sync is in flight must not be reverted by the pulled remote copy;
 *  - a change made just before the tab closes must still be persisted.
 */

const readMock = jest.fn();
const writeMock = jest.fn();
const pullSaveMock = jest.fn();
const pushSaveMock = jest.fn();

jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({
    local: {
      read: (...args: unknown[]) => readMock(...args),
      write: (...args: unknown[]) => writeMock(...args),
      clear: async () => undefined,
    },
    cloud: { pull: async () => undefined, push: async () => undefined },
  }),
}));

jest.mock('../sync', () => ({
  pullSave: (...args: unknown[]) => pullSaveMock(...args),
  pushSave: (...args: unknown[]) => pushSaveMock(...args),
}));

import { useSettingsStore } from '../../state/useSettingsStore';
import { setAccountOwner } from '../accountScope';
import type { SudokuSettingsV1 } from '../settingsModel';
import { flushPendingSettingsWrite, loadLocalSettings, syncSettingsOnce, updateLocalSettings } from '../settings';

function settings(args: { updatedAtMs: number; deviceId: string; sound?: boolean }): SudokuSettingsV1 {
  return {
    schemaVersion: 1,
    kind: 'sudoku_settings',
    updatedAtMs: args.updatedAtMs,
    updatedByDeviceId: args.deviceId,
    toggles: { sound: args.sound ?? true },
    extra: {},
  };
}

beforeEach(async () => {
  readMock.mockReset().mockResolvedValue(null);
  setAccountOwner(null);
  await loadLocalSettings();
  writeMock.mockReset();
  pullSaveMock.mockReset();
  pushSaveMock.mockReset();
  writeMock.mockResolvedValue({ ok: true, updatedAtMs: 1 });
  pushSaveMock.mockResolvedValue({ ok: true, applied: true });
  useSettingsStore.setState({ settings: null, syncStatus: 'idle', lastSyncAtMs: null, lastError: null });
});

describe('loadLocalSettings never fails the boot step', () => {
  test('falls back to defaults when the stored value cannot be read', async () => {
    readMock.mockRejectedValue(new Error('SyntaxError: Unexpected end of JSON input'));

    const loaded = await loadLocalSettings();

    expect(loaded.kind).toBe('sudoku_settings');
    expect(useSettingsStore.getState().settings).toEqual(loaded);
  });

  test('uses defaults without writing when the first-run storage is blocked', async () => {
    readMock.mockResolvedValue(null);
    writeMock.mockRejectedValue(new Error('QuotaExceededError'));

    const loaded = await loadLocalSettings();

    expect(loaded.kind).toBe('sudoku_settings');
    expect(useSettingsStore.getState().settings).toEqual(loaded);
    expect(writeMock).not.toHaveBeenCalled();
  });
});

describe('syncSettingsOnce race with a concurrent edit', () => {
  beforeEach(async () => {
    setAccountOwner('player-a');
    await loadLocalSettings();
  });
  test('a change made during the pull is not reverted by the remote copy', async () => {
    const original = settings({ updatedAtMs: 100, deviceId: 'device-a', sound: true });
    useSettingsStore.setState({ settings: original });

    const remote = settings({ updatedAtMs: 200, deviceId: 'device-phone', sound: true });
    const newerLocalEdit = settings({ updatedAtMs: 300, deviceId: 'device-a', sound: false });

    // The user flips a toggle while the pull is in flight.
    pullSaveMock.mockImplementation(async () => {
      useSettingsStore.setState({ settings: newerLocalEdit });
      return { ok: true, data: remote };
    });

    await syncSettingsOnce();

    expect(useSettingsStore.getState().settings).toEqual(newerLocalEdit);
    // ...and the surviving edit is what gets uploaded.
    expect(pushSaveMock).toHaveBeenCalledWith('settings', newerLocalEdit, 'player-a');
  });

  test('a genuinely newer remote value still wins when nothing changed locally', async () => {
    const local = settings({ updatedAtMs: 100, deviceId: 'device-a' });
    useSettingsStore.setState({ settings: local });
    const remote = settings({ updatedAtMs: 200, deviceId: 'device-phone', sound: false });
    pullSaveMock.mockResolvedValue({ ok: true, data: remote });

    await syncSettingsOnce();

    expect(useSettingsStore.getState().settings).toEqual(remote);
  });
});

describe('debounced settings write', () => {
  test('flushPendingSettingsWrite persists a pending change immediately (tab close / background)', async () => {
    jest.useFakeTimers();
    try {
      pullSaveMock.mockResolvedValue({ ok: false, error: { code: 'not_authenticated', message: 'nope' } });
      const next = settings({ updatedAtMs: 500, deviceId: 'device-a', sound: false });

      updateLocalSettings(next);
      expect(writeMock).not.toHaveBeenCalled();

      await flushPendingSettingsWrite();

      expect(writeMock).toHaveBeenCalledTimes(1);
      expect(writeMock.mock.calls[0]?.[0]).toMatchObject({ gameKey: 'sudoku', slot: 'settings', data: next });

      // The debounce timer must not write a second time afterwards.
      await jest.advanceTimersByTimeAsync(300);
      expect(writeMock).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a failed write surfaces as sync error instead of an unhandled rejection', async () => {
    writeMock.mockRejectedValue(new Error('QuotaExceededError'));
    jest.useFakeTimers();
    try {
      pullSaveMock.mockResolvedValue({ ok: false, error: { code: 'not_authenticated', message: 'nope' } });
      updateLocalSettings(settings({ updatedAtMs: 600, deviceId: 'device-a' }));
      await jest.advanceTimersByTimeAsync(300);
    } finally {
      jest.useRealTimers();
    }

    expect(useSettingsStore.getState().syncStatus).toBe('error');
    expect(useSettingsStore.getState().lastError).toContain('Quota');
  });
});
