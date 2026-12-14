import {
  getGameplaySettings,
  getMistakeDisplay,
  setGameplaySettings,
  MISTAKE_DISPLAY_DEFAULT,
  MISTAKE_DISPLAY_VALUES,
  type SudokuSettingsV1,
} from '../settingsModel';

describe('settingsModel: mistakeDisplay', () => {
  function baseSettings(overrides?: Partial<SudokuSettingsV1>): SudokuSettingsV1 {
    return {
      schemaVersion: 1,
      kind: 'sudoku_settings',
      updatedAtMs: 0,
      updatedByDeviceId: 'device-a',
      extra: {},
      ...overrides,
    };
  }

  test('defaults to collision when field missing entirely', () => {
    expect(MISTAKE_DISPLAY_DEFAULT).toBe('collision');
    expect(getMistakeDisplay(baseSettings())).toBe('collision');
    expect(getMistakeDisplay(baseSettings({ extra: undefined }))).toBe('collision');
    expect(getGameplaySettings(baseSettings()).mistakeDisplay).toBe('collision');
  });

  test('round-trips every valid value through setGameplaySettings', () => {
    for (const value of MISTAKE_DISPLAY_VALUES) {
      const s0 = baseSettings();
      const s1 = setGameplaySettings(s0, { mistakeDisplay: value }, { updatedAtMs: 1234, updatedByDeviceId: 'device-b' });

      expect(s1).not.toBe(s0);
      expect(s1.updatedAtMs).toBe(1234);
      expect(s1.updatedByDeviceId).toBe('device-b');
      expect(getMistakeDisplay(s1)).toBe(value);
      // Sibling gameplay fields keep their defaults.
      expect(getGameplaySettings(s1).hintMode).toBe('logic');
      expect(getGameplaySettings(baseSettings({ extra: { gameplay: { hintMode: 'direct' } } })).hintMode).toBe('direct');
      expect(getGameplaySettings(s1).livesLimit).toBe(11);
    }
  });

  test('setting a sibling gameplay field preserves a stored mistakeDisplay', () => {
    const s0 = baseSettings();
    const s1 = setGameplaySettings(s0, { mistakeDisplay: 'full' }, { updatedAtMs: 1, updatedByDeviceId: 'device-a' });
    const s2 = setGameplaySettings(s1, { hintMode: 'logic' }, { updatedAtMs: 2, updatedByDeviceId: 'device-a' });

    expect(getMistakeDisplay(s2)).toBe('full');
    expect(getGameplaySettings(s2).hintMode).toBe('logic');
  });

  test('unknown/corrupt stored values clamp to collision', () => {
    const garbage: unknown[] = ['everything', 'FULL', '', 0, 1, true, false, null, {}, [], NaN];
    for (const value of garbage) {
      const s = baseSettings({ extra: { gameplay: { mistakeDisplay: value } } });
      expect(getMistakeDisplay(s)).toBe('collision');
    }
  });

  test('garbage patch value clamps to collision on write', () => {
    const s0 = baseSettings();
    const s1 = setGameplaySettings(
      s0,
      { mistakeDisplay: 'bogus' as never },
      { updatedAtMs: 5, updatedByDeviceId: 'device-a' },
    );
    expect(getMistakeDisplay(s1)).toBe('collision');
  });

  test('legacy save with gameplay namespace but no mistakeDisplay field reads as collision', () => {
    const legacy = baseSettings({ extra: { gameplay: { hintMode: 'assist', livesLimit: 3 } } });
    expect(getMistakeDisplay(legacy)).toBe('collision');
    // Legacy fields are untouched by the read.
    expect(getGameplaySettings(legacy)).toEqual({ hintMode: 'assist', livesLimit: 3, mistakeDisplay: 'collision' });
  });
});
