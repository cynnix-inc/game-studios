/**
 * The app-wide rule-card controller, wired to the real storage and env
 * readers. Kept apart from the factory so ruleCardController.ts (and its
 * tests) never import react-native.
 */

import { readOnboardingEnv } from './introGate';
import { readOnboardingFlags, writeOnboardingFlags } from './onboardingFlags';
import { createRuleCardController } from './ruleCardController';

export const ruleCardController = createRuleCardController({
  readFlags: readOnboardingFlags,
  writeFlags: writeOnboardingFlags,
  readEnv: readOnboardingEnv,
});
