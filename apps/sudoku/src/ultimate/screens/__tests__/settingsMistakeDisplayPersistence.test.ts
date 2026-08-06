import { useSettingsStore } from '../../../state/useSettingsStore';

jest.useFakeTimers();

const writeMock = jest.fn();
const readMock = jest.fn();

jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({
    local: {
      read: readMock,
      write: writeMock,
      clear: jest.fn(),
    },
    cloud: {
      pull: jest.fn(),
      push: jest.fn(),
    },
  }),
}));

const pullSaveMock = jest.fn();
const pushSaveMock = jest.fn();

jest.mock('../../../services/sync', () => ({
  pullSave: (...args: unknown[]) => pullSaveMock(...args),
  pushSave: (...args: unknown[]) => pushSaveMock(...args),
}));

import { updateLocalSettings } from '../../../services/settings';
import {
  getMistakeDisplay,
  setGameplaySettings,
  type SudokuSettingsV1,
} from '../../../services/settingsModel';

const baseSettings: SudokuSettingsV1 = {
  schemaVersion: 1,
  kind: 'sudoku_settings',
  updatedAtMs: 1,
  updatedByDeviceId: 'device-a',
  extra: {},
};

describe('Settings screen: mistake display persists through the existing settings update path', () => {
  beforeEach(() => {
    writeMock.mockClear();
    readMock.mockClear();
    pullSaveMock.mockClear();
    pushSaveMock.mockClear();
    useSettingsStore.setState({ settings: null, syncStatus: 'idle', lastSyncAtMs: null, lastError: null });
    // Sync exits quietly as signed-out; the write path is what we assert on.
    pullSaveMock.mockResolvedValue({ ok: false, error: { code: 'not_authenticated', message: 'not authed' } });
  });

  test('selecting an option applies live and round-trips through storage', async () => {
    const next = setGameplaySettings(
      baseSettings,
      { mistakeDisplay: 'full' },
      { updatedAtMs: 2, updatedByDeviceId: 'device-a' },
    );
    updateLocalSettings(next);

    // Applies live: the store (which the game reads) updates immediately.
    const live = useSettingsStore.getState().settings;
    expect(live).not.toBeNull();
    expect(getMistakeDisplay(live as SudokuSettingsV1)).toBe('full');

    // Flush the local-write debounce (250ms) and inspect what was persisted.
    await jest.advanceTimersByTimeAsync(260);
    expect(writeMock).toHaveBeenCalledTimes(1);
    const written = writeMock.mock.calls[0]?.[0] as { gameKey: string; slot: string; data: SudokuSettingsV1 };
    expect(written).toMatchObject({ gameKey: 'sudoku', slot: 'settings' });
    expect((written.data.extra?.gameplay as Record<string, unknown>).mistakeDisplay).toBe('full');

    // Round-trip: reading the persisted blob back yields the same choice.
    expect(getMistakeDisplay(written.data)).toBe('full');
  });

  test('switching back to the default persists an explicit value (not an absent field)', async () => {
    const toFull = setGameplaySettings(
      baseSettings,
      { mistakeDisplay: 'full' },
      { updatedAtMs: 2, updatedByDeviceId: 'device-a' },
    );
    const backToDefault = setGameplaySettings(
      toFull,
      { mistakeDisplay: 'collision' },
      { updatedAtMs: 3, updatedByDeviceId: 'device-a' },
    );
    updateLocalSettings(backToDefault);

    await jest.advanceTimersByTimeAsync(260);
    expect(writeMock).toHaveBeenCalledTimes(1);
    const written = writeMock.mock.calls[0]?.[0] as { data: SudokuSettingsV1 };
    expect((written.data.extra?.gameplay as Record<string, unknown>).mistakeDisplay).toBe('collision');
    expect(getMistakeDisplay(written.data)).toBe('collision');
  });

  test('changing mistake display does not disturb other gameplay settings in the persisted blob', async () => {
    const withHint = setGameplaySettings(
      baseSettings,
      { hintMode: 'logic', livesLimit: 3 },
      { updatedAtMs: 2, updatedByDeviceId: 'device-a' },
    );
    const withMistake = setGameplaySettings(
      withHint,
      { mistakeDisplay: 'finished' },
      { updatedAtMs: 3, updatedByDeviceId: 'device-a' },
    );
    updateLocalSettings(withMistake);

    await jest.advanceTimersByTimeAsync(260);
    const written = writeMock.mock.calls[0]?.[0] as { data: SudokuSettingsV1 };
    expect(written.data.extra?.gameplay).toMatchObject({
      hintMode: 'logic',
      livesLimit: 3,
      mistakeDisplay: 'finished',
    });
  });
});
