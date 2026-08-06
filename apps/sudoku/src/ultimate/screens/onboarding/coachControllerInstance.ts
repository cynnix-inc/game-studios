/**
 * The app-wide coach controller, wired to the real storage and env readers.
 * Kept apart from the factory so coachController.ts (and its tests) never
 * import react-native.
 */

import { createCoachController } from './coachController';
import { readOnboardingEnv } from './introGate';
import { readOnboardingFlags, writeOnboardingFlags } from './onboardingFlags';

export const coachController = createCoachController({
  readFlags: readOnboardingFlags,
  writeFlags: writeOnboardingFlags,
  readEnv: readOnboardingEnv,
});
