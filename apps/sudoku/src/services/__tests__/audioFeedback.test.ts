import { readFeedbackSettings } from '../audio/feedbackService';
import {
  feedbackDigitPlaced,
  feedbackMistake,
  feedbackWin,
  isHapticsSupported,
  isSoundSupported,
  playButtonTap,
  playDigitPlaced,
  playMistake,
  playWin,
  vibrateDigitPlaced,
  vibrateMistake,
  vibrateWin,
} from '../audio';
import { setAudioSettings, setSettingsToggles, type SudokuSettingsV1 } from '../settingsModel';
import { useSettingsStore } from '../../state/useSettingsStore';

function baseSettings(): SudokuSettingsV1 {
  return {
    schemaVersion: 1,
    kind: 'sudoku_settings',
    updatedAtMs: 0,
    updatedByDeviceId: 'device-a',
    extra: {},
  };
}

const STAMP = { updatedAtMs: 1, updatedByDeviceId: 'device-a' };

describe('audio feedback reads the real persisted settings', () => {
  beforeEach(() => {
    useSettingsStore.setState({ settings: null, syncStatus: 'idle', lastSyncAtMs: null, lastError: null });
  });

  test('falls back to the settingsModel defaults before settings load', () => {
    expect(readFeedbackSettings()).toEqual({ soundEnabled: true, hapticsEnabled: true, soundVolume: 70 });
  });

  test('reflects the saved toggles and volume', () => {
    let s = baseSettings();
    s = setSettingsToggles(s, { soundEnabled: false, hapticsEnabled: true }, STAMP);
    s = setAudioSettings(s, { soundVolume: 25 }, STAMP);
    useSettingsStore.getState().setSettings(s);

    expect(readFeedbackSettings()).toEqual({ soundEnabled: false, hapticsEnabled: true, soundVolume: 25 });
  });

  test('ignores the music toggle entirely (music is not implemented)', () => {
    const s = setSettingsToggles(baseSettings(), { musicEnabled: false }, STAMP);
    useSettingsStore.getState().setSettings(s);

    expect(readFeedbackSettings()).toEqual({ soundEnabled: true, hapticsEnabled: true, soundVolume: 70 });
  });
});

describe('the app-wide feedback instance degrades to silence without a browser', () => {
  test('reports no capability and never throws', () => {
    // Jest runs services in node: no window, no AudioContext, no navigator.vibrate.
    expect(isSoundSupported()).toBe(false);
    expect(isHapticsSupported()).toBe(false);

    expect(() => {
      playDigitPlaced();
      playButtonTap();
      playMistake();
      playWin();
      vibrateDigitPlaced();
      vibrateMistake();
      vibrateWin();
      feedbackDigitPlaced();
      feedbackMistake();
      feedbackWin();
    }).not.toThrow();
  });
});
