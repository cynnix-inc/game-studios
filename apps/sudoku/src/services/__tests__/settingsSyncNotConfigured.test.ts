import { useSettingsStore } from '../../state/useSettingsStore';
import { setAccountOwner } from '../accountScope';
jest.mock('@cynnix-studios/game-foundation', () => ({
  createSaveService: () => ({ local: { read: async () => null } }),
}));

jest.mock('../sync', () => ({
  pullSave: jest.fn(async () => ({ ok: true, data: null })),
  pushSave: jest.fn(async () => ({ ok: true, applied: false, reason: 'not_configured' })),
}));

import { loadLocalSettings, syncSettingsOnce } from '../settings';
import { pushSave } from '../sync';

describe('syncSettingsOnce', () => {
  beforeEach(async () => {
    setAccountOwner('player-a');
    await loadLocalSettings();
    useSettingsStore.setState({
      settings: {
        schemaVersion: 1,
        kind: 'sudoku_settings',
        updatedAtMs: 1,
        updatedByDeviceId: 'device-a',
        extra: {},
      },
      syncStatus: 'idle',
      lastSyncAtMs: null,
      lastError: null,
    });
  });

  test('when pushSave is not_configured, syncStatus returns to idle (not ok)', async () => {
    await syncSettingsOnce();
    expect(pushSave).toHaveBeenCalledWith('settings', expect.objectContaining({ updatedAtMs: 1 }), 'player-a');
    const s = useSettingsStore.getState();
    expect(s.syncStatus).toBe('idle');
    expect(s.lastError).toBeNull();
  });
});


