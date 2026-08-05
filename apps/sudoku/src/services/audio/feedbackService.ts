/**
 * Sound + haptic feedback, expressed as game intentions rather than tones.
 *
 * Every entry point re-reads the player's saved settings, so a toggle takes effect on the
 * very next tap with no subscription or re-render anywhere. Nothing here throws: feedback
 * is decoration, and a browser that refuses it must never interrupt a puzzle.
 */

import { getAudioSettings, getSettingsToggles, type SudokuSettingsV1 } from '../settingsModel';
import { useSettingsStore } from '../../state/useSettingsStore';
import type { FeedbackSettings, SoundBackend, ToneSpec, VibrationBackend } from './types';

/* -------------------------------------------------------------------------- */
/* Sound design                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Short, soft, and low-contrast on purpose — this is a calm puzzle game, and these fire
 * dozens of times per solve. Peak gains stay well under half scale so even at 100% volume
 * nothing is startling, and the win flourish still leaves headroom where its notes overlap.
 */
const SOUNDS = {
  /** Soft marimba-ish tap when a digit lands. C5. */
  digitPlaced: [{ wave: 'sine', freqHz: 523.25, durationMs: 55, peakGain: 0.22 }],
  /** Quieter, lower cousin of the placement tap, for UI presses. G4. */
  buttonTap: [{ wave: 'sine', freqHz: 392.0, durationMs: 40, peakGain: 0.14 }],
  /** Distinctly low and falling so it reads as "no" without being a buzzer. G3 -> E3. */
  mistake: [{ wave: 'triangle', freqHz: 196.0, endFreqHz: 164.81, durationMs: 220, peakGain: 0.2 }],
  /** Brief rising major arpeggio, ~0.6s total. C5 - E5 - G5 - C6. */
  win: [
    { wave: 'sine', freqHz: 523.25, durationMs: 140, peakGain: 0.2, delayMs: 0 },
    { wave: 'sine', freqHz: 659.25, durationMs: 140, peakGain: 0.2, delayMs: 110 },
    { wave: 'sine', freqHz: 783.99, durationMs: 140, peakGain: 0.2, delayMs: 220 },
    { wave: 'sine', freqHz: 1046.5, durationMs: 260, peakGain: 0.18, delayMs: 330 },
  ],
} as const satisfies Record<string, readonly ToneSpec[]>;

/**
 * Vibration lengths in milliseconds. Win is an on/off pattern (buzz, pause, buzz, ...).
 * Kept short: long vibrations feel like an error alarm on phones.
 */
const VIBRATIONS = {
  digitPlaced: 8,
  mistake: 35,
  win: [30, 60, 30, 60, 70],
} as const;

/* -------------------------------------------------------------------------- */
/* Settings                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Used only before settings finish loading at boot, so the first tap uses the documented
 * defaults from settingsModel rather than a second copy of them declared here.
 */
const SETTINGS_DEFAULTS: SudokuSettingsV1 = {
  schemaVersion: 1,
  kind: 'sudoku_settings',
  updatedAtMs: 0,
  updatedByDeviceId: 'defaults',
  extra: {},
};

/** Reads the live persisted settings: soundEnabled / hapticsEnabled / soundVolume. */
export function readFeedbackSettings(): FeedbackSettings {
  const settings = useSettingsStore.getState().settings ?? SETTINGS_DEFAULTS;
  const toggles = getSettingsToggles(settings);
  const audio = getAudioSettings(settings);
  return {
    soundEnabled: toggles.soundEnabled,
    hapticsEnabled: toggles.hapticsEnabled,
    soundVolume: audio.soundVolume,
  };
}

/* -------------------------------------------------------------------------- */
/* Service                                                                    */
/* -------------------------------------------------------------------------- */

export type FeedbackService = {
  /** True when this browser can synthesize sound at all. Cheap; safe to call while rendering. */
  isSoundSupported: () => boolean;
  /** True when this browser can vibrate. False on desktop browsers and on iOS Safari. */
  isHapticsSupported: () => boolean;

  playDigitPlaced: () => void;
  playButtonTap: () => void;
  playMistake: () => void;
  playWin: () => void;

  vibrateDigitPlaced: () => void;
  vibrateMistake: () => void;
  vibrateWin: () => void;

  /** Sound + haptics for one game moment. These are what game screens should call. */
  feedbackDigitPlaced: () => void;
  feedbackMistake: () => void;
  feedbackWin: () => void;
};

export function createFeedbackService(deps: {
  sound: SoundBackend;
  vibration: VibrationBackend;
  readSettings: () => FeedbackSettings;
}): FeedbackService {
  function playSound(tones: readonly ToneSpec[]): void {
    try {
      if (!deps.sound.isSupported()) return;
      const settings = deps.readSettings();
      if (!settings.soundEnabled) return;
      const volume = Math.max(0, Math.min(100, settings.soundVolume)) / 100;
      if (volume <= 0) return;
      deps.sound.play(tones, volume);
    } catch {
      // Feedback is decoration; never let it surface as a gameplay error.
    }
  }

  function vibrate(pattern: number | readonly number[]): void {
    try {
      if (!deps.vibration.isSupported()) return;
      if (!deps.readSettings().hapticsEnabled) return;
      deps.vibration.vibrate(pattern);
    } catch {
      // Same contract as playSound: silence beats a crash.
    }
  }

  const playDigitPlaced = () => playSound(SOUNDS.digitPlaced);
  const playButtonTap = () => playSound(SOUNDS.buttonTap);
  const playMistake = () => playSound(SOUNDS.mistake);
  const playWin = () => playSound(SOUNDS.win);

  const vibrateDigitPlaced = () => vibrate(VIBRATIONS.digitPlaced);
  const vibrateMistake = () => vibrate(VIBRATIONS.mistake);
  const vibrateWin = () => vibrate(VIBRATIONS.win);

  return {
    isSoundSupported: () => {
      try {
        return deps.sound.isSupported();
      } catch {
        return false;
      }
    },
    isHapticsSupported: () => {
      try {
        return deps.vibration.isSupported();
      } catch {
        return false;
      }
    },

    playDigitPlaced,
    playButtonTap,
    playMistake,
    playWin,

    vibrateDigitPlaced,
    vibrateMistake,
    vibrateWin,

    feedbackDigitPlaced: () => {
      playDigitPlaced();
      vibrateDigitPlaced();
    },
    feedbackMistake: () => {
      playMistake();
      vibrateMistake();
    },
    feedbackWin: () => {
      playWin();
      vibrateWin();
    },
  };
}
