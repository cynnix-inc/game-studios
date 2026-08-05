import type { ReducedMotionSetting } from './reducedMotion';

/**
 * Timings for the win celebration.
 *
 * The celebration must never be the thing that carries the information: with reduced motion every
 * duration is zero and every animated value starts at its final state, so the same card, the same
 * numbers and the same emphasis are on screen — just still.
 */
export type CelebrationTimings = {
  /** False when the card must render in its final state with no movement at all. */
  animate: boolean;
  /** Icon settle. */
  iconPopMs: number;
  /** One expand-and-fade of the halo ring. */
  ringPulseMs: number;
  /** How many times the halo pulses. Never loops forever. */
  ringPulses: number;
  /** Fade-in for the stats block under the title. */
  statsFadeMs: number;
};

const STILL: CelebrationTimings = {
  animate: false,
  iconPopMs: 0,
  ringPulseMs: 0,
  ringPulses: 0,
  statsFadeMs: 0,
};

const MOVING: CelebrationTimings = {
  animate: true,
  iconPopMs: 420,
  ringPulseMs: 900,
  ringPulses: 2,
  statsFadeMs: 320,
};

/** `null` means "not known yet" and is treated as no preference, matching `shouldAnimateParticles`. */
export function celebrationTimings(args: { reducedMotion: ReducedMotionSetting }): CelebrationTimings {
  return args.reducedMotion === true ? STILL : MOVING;
}
