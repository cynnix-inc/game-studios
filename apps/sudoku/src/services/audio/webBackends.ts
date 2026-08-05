/**
 * Web implementations of the sound + haptics backends.
 *
 * Sound is synthesized with the Web Audio API (OscillatorNode + GainNode envelope) so the
 * app ships zero audio assets: nothing to license, nothing to download, no bundle growth.
 * Haptics use navigator.vibrate().
 *
 * Native (iOS/Android) is intentionally a silent no-op today — web is the only shipped
 * platform. When native ships, add sibling backends built on expo-audio / expo-haptics and
 * pick them in `index.ts`; nothing in `feedbackService.ts` or the call sites has to change.
 */

import type { SoundBackend, ToneSpec, VibrationBackend } from './types';

/* -------------------------------------------------------------------------- */
/* Minimal structural mirrors of the Web Audio types                          */
/* -------------------------------------------------------------------------- */

type AudioParamLike = {
  value: number;
  setValueAtTime: (value: number, startTime: number) => void;
  linearRampToValueAtTime: (value: number, endTime: number) => void;
  exponentialRampToValueAtTime: (value: number, endTime: number) => void;
};

type GainNodeLike = {
  gain: AudioParamLike;
  connect: (destination: unknown) => void;
  disconnect?: () => void;
};

type OscillatorNodeLike = {
  type: string;
  frequency: AudioParamLike;
  connect: (destination: unknown) => void;
  start: (when: number) => void;
  stop: (when: number) => void;
  disconnect?: () => void;
  onended?: (() => void) | null;
};

export type AudioContextLike = {
  state: string;
  currentTime: number;
  destination: unknown;
  createGain: () => GainNodeLike;
  createOscillator: () => OscillatorNodeLike;
  resume: () => Promise<void> | void;
};

export type AudioContextFactory = () => AudioContextLike;

/* -------------------------------------------------------------------------- */
/* Envelope constants                                                         */
/* -------------------------------------------------------------------------- */

/**
 * exponentialRampToValueAtTime() refuses a target of exactly 0, so silence is this
 * inaudible floor instead.
 */
const SILENCE = 0.0001;
/** Fast enough to read as a percussive tap, slow enough to avoid a click artifact. */
const ATTACK_SEC = 0.006;
/** Small tail so stop() never truncates the decay ramp. */
const RELEASE_TAIL_SEC = 0.02;

/* -------------------------------------------------------------------------- */
/* Platform detection                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Equivalent to `Platform.OS === 'web'`, without importing react-native.
 *
 * A static `import { Platform } from 'react-native'` would break these service tests:
 * Jest runs this package in a plain node environment and react-native ships untranspiled
 * ESM. `services/telemetry.ts` avoids it the same way.
 */
export function isWebPlatform(): boolean {
  const g = globalThis as unknown as {
    navigator?: { product?: string };
    window?: unknown;
    document?: unknown;
  };
  // React Native sets navigator.product; web and node do not.
  if (g.navigator?.product === 'ReactNative') return false;
  return typeof g.window !== 'undefined' && typeof g.document !== 'undefined';
}

function getGlobalAudioContextFactory(): AudioContextFactory | null {
  type Ctor = new () => AudioContextLike;
  const g = globalThis as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  return () => new Ctor();
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/* -------------------------------------------------------------------------- */
/* Sound                                                                      */
/* -------------------------------------------------------------------------- */

export function createWebAudioSoundBackend(options?: {
  /** Injected for tests. `null` simulates a browser with no Web Audio support. */
  createContext?: AudioContextFactory | null;
  /** Injected for tests. */
  isWebPlatform?: () => boolean;
}): SoundBackend {
  const platformIsWeb = options?.isWebPlatform ?? isWebPlatform;
  const overrideFactory = options?.createContext;

  let context: AudioContextLike | null = null;
  /** Latches once the browser proves audio is unusable, so we stop retrying every tap. */
  let unusable = false;

  function factory(): AudioContextFactory | null {
    if (overrideFactory !== undefined) return overrideFactory;
    return getGlobalAudioContextFactory();
  }

  function isSupported(): boolean {
    if (unusable) return false;
    if (!platformIsWeb()) return false;
    return factory() != null;
  }

  /**
   * Creates the shared AudioContext on first use and resumes it if the browser parked it.
   *
   * This is only ever reached from a play*() call, which only ever happens in response to a
   * real user interaction — that is exactly the gesture browsers require, and it is why the
   * context is never constructed at module load or app boot.
   */
  function ensureContext(): AudioContextLike | null {
    if (!isSupported()) return null;

    if (!context) {
      const create = factory();
      if (!create) return null;
      try {
        context = create();
      } catch {
        // Some browsers throw when audio is blocked outright. Give up quietly and for good.
        unusable = true;
        return null;
      }
    }

    if (context.state === 'closed') {
      // Nothing can be scheduled on a closed context.
      unusable = true;
      return null;
    }

    if (context.state === 'suspended') {
      try {
        void Promise.resolve(context.resume()).catch(() => {
          // Autoplay policy said no. The next user gesture gets another chance.
        });
      } catch {
        // resume() is not expected to throw synchronously, but never let it reach the caller.
      }
    }

    return context;
  }

  function play(tones: readonly ToneSpec[], masterVolume: number): void {
    const volume = clamp(masterVolume, 0, 1);
    if (volume <= 0) return;

    const ctx = ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      for (const tone of tones) {
        const peak = clamp(tone.peakGain * volume, 0, 1);
        if (peak <= SILENCE) continue;

        const startAt = now + Math.max(0, tone.delayMs ?? 0) / 1000;
        const durationSec = Math.max(0.01, tone.durationMs / 1000);
        const endAt = startAt + durationSec;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = tone.wave;
        osc.frequency.setValueAtTime(tone.freqHz, startAt);
        if (tone.endFreqHz != null) osc.frequency.linearRampToValueAtTime(tone.endFreqHz, endAt);

        // Pluck envelope: near-instant attack, then a smooth decay to silence.
        gain.gain.setValueAtTime(SILENCE, startAt);
        gain.gain.exponentialRampToValueAtTime(peak, startAt + Math.min(ATTACK_SEC, durationSec / 2));
        gain.gain.exponentialRampToValueAtTime(SILENCE, endAt);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startAt);
        osc.stop(endAt + RELEASE_TAIL_SEC);
        osc.onended = () => {
          try {
            osc.disconnect?.();
            gain.disconnect?.();
          } catch {
            // Detaching finished nodes is housekeeping only.
          }
        };
      }
    } catch {
      // A browser that rejects Web Audio mid-flight must never break gameplay.
      unusable = true;
    }
  }

  return { isSupported, play };
}

/* -------------------------------------------------------------------------- */
/* Haptics                                                                    */
/* -------------------------------------------------------------------------- */

type VibrateFn = (pattern: number | number[]) => boolean | void;

function getGlobalVibrate(): VibrateFn | null {
  const g = globalThis as unknown as { navigator?: { vibrate?: VibrateFn } };
  const nav = g.navigator;
  if (!nav || typeof nav.vibrate !== 'function') return null;
  return nav.vibrate.bind(nav) as VibrateFn;
}

export function createWebVibrationBackend(options?: {
  /** Injected for tests. Returning `null` simulates a browser without navigator.vibrate (e.g. iOS Safari). */
  getVibrate?: () => VibrateFn | null;
  /** Injected for tests. */
  isWebPlatform?: () => boolean;
}): VibrationBackend {
  const platformIsWeb = options?.isWebPlatform ?? isWebPlatform;
  const resolveVibrate = options?.getVibrate ?? getGlobalVibrate;

  function isSupported(): boolean {
    if (!platformIsWeb()) return false;
    return resolveVibrate() != null;
  }

  function vibrate(pattern: number | readonly number[]): void {
    if (!isSupported()) return;
    const fn = resolveVibrate();
    if (!fn) return;
    try {
      fn(typeof pattern === 'number' ? pattern : pattern.slice());
    } catch {
      // Some browsers throw when vibration is blocked by policy. Silence is the right outcome.
    }
  }

  return { isSupported, vibrate };
}
