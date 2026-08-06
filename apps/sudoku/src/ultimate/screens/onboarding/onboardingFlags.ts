/**
 * Impure half of the first-run flag persistence. Mirrors
 * services/lockModePreference.ts: plain localStorage on web, the shared save
 * service elsewhere. Local-only on purpose — seeing the intro once per device
 * is fine, so this deliberately never rides the cloud sync.
 *
 * All decision logic (parsing, failure policy) lives in
 * onboardingFlagsModel.ts where jest can reach it; keep this file dumb.
 */

import { Platform } from 'react-native';

import { createSaveService } from '@cynnix-studios/game-foundation';

import {
  FLAGS_ALL_SEEN,
  FLAGS_NONE_SEEN,
  ONBOARDING_WEB_STORAGE_KEY,
  parseOnboardingFlags,
  readWebFlags,
  type OnboardingFlags,
} from './onboardingFlagsModel';

export type { OnboardingFlags } from './onboardingFlagsModel';

const GAME_KEY = 'sudoku';
const SLOT = 'onboarding';

const saveService = createSaveService();

/**
 * Synchronous web read so UltimateRoot can decide "intro or menu?" before the
 * first paint (same trick MakeThemeProvider uses for the stored theme — an
 * async read would flash the menu, then slam the intro over it).
 */
export function readOnboardingFlagsWebSync(): OnboardingFlags {
  if (typeof localStorage === 'undefined') return { ...FLAGS_ALL_SEEN };
  return readWebFlags((key) => localStorage.getItem(key));
}

export async function readOnboardingFlags(): Promise<OnboardingFlags> {
  if (Platform.OS === 'web') return readOnboardingFlagsWebSync();
  try {
    const saved = await saveService.local.read<Record<string, unknown>>(GAME_KEY, SLOT);
    if (!saved) return { ...FLAGS_NONE_SEEN };
    return parseOnboardingFlags(saved.data);
  } catch {
    return { ...FLAGS_ALL_SEEN };
  }
}

/** Best-effort merge-write. Never throws: losing a first-run flag is not worth breaking the app. */
export async function writeOnboardingFlags(update: Partial<OnboardingFlags>): Promise<void> {
  try {
    const current = await readOnboardingFlags();
    const next: OnboardingFlags = { ...current, ...update };
    if (Platform.OS === 'web') {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(ONBOARDING_WEB_STORAGE_KEY, JSON.stringify(next));
      return;
    }
    await saveService.local.write({ gameKey: GAME_KEY, slot: SLOT, data: next });
  } catch {
    // Best-effort by contract.
  }
}
