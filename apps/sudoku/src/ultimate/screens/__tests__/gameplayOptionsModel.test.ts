import { HINT_MODE_OPTIONS, MISTAKE_DISPLAY_OPTIONS } from '../gameplayOptionsModel';
import {
  MISTAKE_DISPLAY_DEFAULT,
  MISTAKE_DISPLAY_VALUES,
  getGameplaySettings,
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

const meta = { updatedAtMs: 2, updatedByDeviceId: 'device-a' };

describe('Settings screen: hint mode option model (inline segmented chips)', () => {
  test('covers every hint mode, in the rendered order', () => {
    expect(HINT_MODE_OPTIONS.map((o) => o.value)).toEqual(['direct', 'logic', 'assist', 'escalate']);
  });

  test('labels are the plain-English chip captions', () => {
    expect(HINT_MODE_OPTIONS.map((o) => o.label)).toEqual(['Direct', 'Logic', 'Assist', 'Escalate']);
  });

  test('every option value round-trips through the settings model', () => {
    for (const opt of HINT_MODE_OPTIONS) {
      const next = setGameplaySettings(baseSettings, { hintMode: opt.value }, meta);
      expect(getGameplaySettings(next).hintMode).toBe(opt.value);
    }
  });
});

describe('Settings screen: mistake display option model (inline option cards)', () => {
  test('order and exhaustiveness match the settings model', () => {
    expect(MISTAKE_DISPLAY_OPTIONS.map((o) => o.value)).toEqual([...MISTAKE_DISPLAY_VALUES]);
  });

  test('exactly one option is marked default and it is the model default (collision)', () => {
    const defaults = MISTAKE_DISPLAY_OPTIONS.filter((o) => o.isDefault);
    expect(defaults.map((o) => o.value)).toEqual([MISTAKE_DISPLAY_DEFAULT]);
    expect(MISTAKE_DISPLAY_DEFAULT).toBe('collision');
  });

  test('labels and descriptions are the approved honest copy', () => {
    expect(MISTAKE_DISPLAY_OPTIONS).toEqual([
      {
        value: 'finished',
        label: 'Only when finished',
        description: 'No checking while you play.',
        isDefault: false,
      },
      {
        value: 'collision',
        label: 'Show conflicts',
        description: 'Duplicates you could spot yourself are marked.',
        isDefault: true,
      },
      {
        value: 'full',
        label: 'Show wrong entries',
        description: "Anything that doesn't match the solution stays marked.",
        isDefault: false,
      },
    ]);
  });

  test('descriptions are one line each', () => {
    for (const opt of MISTAKE_DISPLAY_OPTIONS) {
      expect(opt.description).not.toContain('\n');
    }
  });

  test('every option value round-trips through the settings model', () => {
    for (const opt of MISTAKE_DISPLAY_OPTIONS) {
      const next = setGameplaySettings(baseSettings, { mistakeDisplay: opt.value }, meta);
      expect(getMistakeDisplay(next)).toBe(opt.value);
    }
  });

  test('absent field reads as the default, so the default card is pre-selected for existing players', () => {
    expect(getMistakeDisplay(baseSettings)).toBe(MISTAKE_DISPLAY_DEFAULT);
  });
});
