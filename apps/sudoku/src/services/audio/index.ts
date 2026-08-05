/**
 * Sound and haptics for Ultimate Sudoku.
 *
 * Call the intention-named functions from screens — never tones:
 *
 *   feedbackDigitPlaced()   a digit landed on the board
 *   feedbackMistake()       the digit was wrong
 *   feedbackWin()           the puzzle is solved
 *   playButtonTap()         a UI control was pressed (sound only)
 *
 * Everything obeys the player's saved Sound / Haptics / Volume settings, and everything is
 * a silent no-op when the platform or browser cannot do it. Nothing throws.
 *
 * NOTE ON MUSIC: there is deliberately no background-music API here. Music needs a real
 * audio asset; a synthesized loop would be unpleasant. The persisted `musicEnabled` field
 * is left untouched and unread until that asset (and a decision) exists.
 *
 * Web only today. Adding native later means swapping the two backends below for
 * expo-audio / expo-haptics implementations — no call site changes.
 */

import { createFeedbackService, readFeedbackSettings } from './feedbackService';
import { createWebAudioSoundBackend, createWebVibrationBackend } from './webBackends';

export type { FeedbackService } from './feedbackService';
export { createFeedbackService, readFeedbackSettings } from './feedbackService';
export type { FeedbackSettings, SoundBackend, ToneSpec, VibrationBackend } from './types';
export { createWebAudioSoundBackend, createWebVibrationBackend, isWebPlatform } from './webBackends';

/**
 * The app-wide instance. Constructing it is inert: the shared AudioContext is not created
 * until the first sound actually plays, which is always inside a user gesture.
 */
const service = createFeedbackService({
  sound: createWebAudioSoundBackend(),
  vibration: createWebVibrationBackend(),
  readSettings: readFeedbackSettings,
});

export const isSoundSupported = (): boolean => service.isSoundSupported();
export const isHapticsSupported = (): boolean => service.isHapticsSupported();

export const playDigitPlaced = (): void => service.playDigitPlaced();
export const playButtonTap = (): void => service.playButtonTap();
export const playMistake = (): void => service.playMistake();
export const playWin = (): void => service.playWin();

export const vibrateDigitPlaced = (): void => service.vibrateDigitPlaced();
export const vibrateMistake = (): void => service.vibrateMistake();
export const vibrateWin = (): void => service.vibrateWin();

export const feedbackDigitPlaced = (): void => service.feedbackDigitPlaced();
export const feedbackMistake = (): void => service.feedbackMistake();
export const feedbackWin = (): void => service.feedbackWin();
