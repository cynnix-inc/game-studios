/**
 * Real achievements — storage + evaluation service.
 *
 * Local-only in v1 (not cloud-synced; it can ride the stats sync slot later). Unlock
 * timestamps live in their own save slot so they survive independently of the data that
 * proved them (stats are cleared on sign-out; an earned badge stays earned on this device).
 *
 * INTEGRATION POINT (win-time, for the toast): right after a run completes, call
 *
 *   const { newlyUnlocked } = await refreshAchievements({ runFacts: { ... } });
 *
 * with the per-run facts already available at the completion call site
 * (mode/variantId/difficulty/mistakesCount/hintsUsedCount/completedAtMs/dailyDateKey).
 * `newlyUnlocked` is exactly the list to toast. ProfileScreen already calls
 * `refreshAchievements()` with no arguments on open (lazy evaluation), so the win-time
 * hookup is a single call-site addition — no signature changes needed anywhere.
 */

import { createSaveService } from '@cynnix-studios/game-foundation';

import {
  emptyAchievementsState,
  evaluateAchievements,
  mergeUnlocks,
  parseAchievementsState,
  type AchievementsStateV1,
  type CompletedRunFacts,
  type ProvableUnlock,
} from './achievementsModel';
import { readDailyCompletionIndex, type DailyCompletionIndexV1 } from './dailyCompletion';
import { loadLocalStats } from './stats';
import type { SudokuStatsV3 } from './statsModel';

const GAME_KEY = 'sudoku';
const SLOT = 'achievements_v1';

const saveService = createSaveService();

/** Never throws: a corrupt or unreadable slot degrades to "nothing unlocked yet". */
export async function readAchievementsState(): Promise<AchievementsStateV1> {
  try {
    const saved = await saveService.local.read<Record<string, unknown>>(GAME_KEY, SLOT);
    return parseAchievementsState(saved?.data) ?? emptyAchievementsState();
  } catch {
    return emptyAchievementsState();
  }
}

export type AchievementsRefreshResult = {
  /** Post-merge state: everything unlocked, including this refresh's additions. */
  state: AchievementsStateV1;
  /** Unlocks first proven by THIS refresh — the win-time caller's toast list. */
  newlyUnlocked: ProvableUnlock[];
};

/**
 * Read current data, compute newly-provable unlocks, persist them, return them.
 * Never throws; every failure path degrades to evaluating whatever could be read.
 */
export async function refreshAchievements(opts?: {
  runFacts?: CompletedRunFacts;
  nowMs?: number;
}): Promise<AchievementsRefreshResult> {
  const state = await readAchievementsState();

  let stats: SudokuStatsV3 | null = null;
  try {
    stats = await loadLocalStats();
  } catch {
    stats = null;
  }

  let dailyIndex: DailyCompletionIndexV1 | null = null;
  try {
    dailyIndex = await readDailyCompletionIndex();
  } catch {
    dailyIndex = null;
  }

  let provable: ProvableUnlock[] = [];
  try {
    provable = evaluateAchievements({
      nowMs: opts?.nowMs ?? Date.now(),
      stats,
      dailyIndex,
      runFacts: opts?.runFacts ?? null,
    });
  } catch {
    // Malformed inputs must never break the Profile screen (or, later, the win flow).
    provable = [];
  }

  const { next, newlyUnlocked } = mergeUnlocks(state, provable);
  if (newlyUnlocked.length > 0) {
    try {
      await saveService.local.write({ gameKey: GAME_KEY, slot: SLOT, data: next });
    } catch {
      // Storage full/blocked: show this session's computed unlocks anyway; they are
      // re-derived from the same evidence on the next refresh.
    }
  }
  return { state: next, newlyUnlocked };
}
