/**
 * Shared shapes for the sound + haptics service.
 *
 * Everything here is deliberately structural (no DOM or react-native types) so the
 * service can be unit-tested in Jest's node environment with hand-written fakes.
 */

/** One synthesized note. Sounds are built from a handful of these — there are no audio files. */
export type ToneSpec = {
  /** Waveform. Sine/triangle only: square and sawtooth are harsh and wrong for a calm puzzle game. */
  wave: 'sine' | 'triangle';
  /** Starting frequency in Hz. */
  freqHz: number;
  /** Optional glide target: the tone slides from freqHz to this over its duration. */
  endFreqHz?: number;
  /** How long the note sounds, in milliseconds. */
  durationMs: number;
  /** Peak loudness 0..1, before the player's volume setting is applied. */
  peakGain: number;
  /** Delay before this note starts, in milliseconds. Used to sequence the win arpeggio. */
  delayMs?: number;
};

export type SoundBackend = {
  /** Cheap capability probe. Must not create or start an audio context. */
  isSupported: () => boolean;
  /**
   * Schedules the tones.
   * @param masterVolume 0..1 multiplier already derived from the player's setting.
   * Must never throw, whatever the browser does.
   */
  play: (tones: readonly ToneSpec[], masterVolume: number) => void;
};

export type VibrationBackend = {
  /** Cheap capability probe. */
  isSupported: () => boolean;
  /** Milliseconds, or an on/off pattern. Must never throw. */
  vibrate: (pattern: number | readonly number[]) => void;
};

/** The slice of persisted settings this service cares about. */
export type FeedbackSettings = {
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  /** 0..100, as persisted. */
  soundVolume: number;
};
