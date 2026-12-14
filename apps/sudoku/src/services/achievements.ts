import { activeAccountId } from './accountScope';
import {
  ALL_AWARDS, emptyAchievementsState, type AchievementsStateV1,
  type CompletedRunFacts, type ProvableUnlock,
} from './achievementsModel';
import { readDailyCompletionIndex } from './dailyCompletion';
import { readProgressData, retainUnsavedRun, updateProgress } from './progression';
import { emptyProgress, includeCalendar, includePriorStats, includeRun, rewardMessage, type ProgressData } from './progressionModel';
import { readGuestStatsForMigration } from './stats';

export async function readAchievementsState(): Promise<AchievementsStateV1> {
  try {
    return (await readProgressData()).badges;
  } catch {
    return emptyAchievementsState();
  }
}

export type AchievementsRefreshResult = {
  state: AchievementsStateV1;
  progress: ProgressData;
  newlyUnlocked: ProvableUnlock[];
  rewardSummary: string | null;
  saved: boolean;
};

/** Capture ownership at the completion call, before any asynchronous reads. */
export async function refreshAchievements(opts?: {
  runFacts?: CompletedRunFacts;
  nowMs?: number;
}): Promise<AchievementsRefreshResult> {
  const owner = activeAccountId();
  const run = opts?.runFacts;
  const nowMs = opts?.nowMs ?? run?.completedAtMs ?? Date.now();
  const warning = 'Progress not saved. Open Your Stats to retry.';
  try {
    const { before, after, saved } = await updateProgress(owner, async data => {
      // Account history is imported separately, from pre-upgrade server evidence only.
      // An absent slot is a verified empty history. A failed read must retry
      // later without delaying this game's awards or independent Daily badges.
      if (!owner && !data.guestBaseline) {
        const stats = await readGuestStatsForMigration().catch(() => undefined);
        if (stats !== undefined) {
          includePriorStats(data, stats, nowMs);
          data.guestBaseline = true;
        }
      }
      const calendar = await readDailyCompletionIndex(owner).catch(() => null);
      includeCalendar(data, calendar);
      includeRun(data, run);
    }, { nowMs, retainOnFailure: true });
    const newlyUnlocked = ALL_AWARDS.flatMap(({ id }) => {
      const record = after.badges.unlocked[id];
      return record && !before.badges.unlocked[id] ? [{ id, unlockedAtMs: record.unlockedAtMs }] : [];
    });
    return {
      state: after.badges, progress: after, saved, newlyUnlocked,
      rewardSummary: saved ? rewardMessage(before, after, nowMs) : warning,
    };
  } catch {
    if (run) retainUnsavedRun(owner, run);
    return { state: emptyAchievementsState(), progress: emptyProgress(), saved: false, newlyUnlocked: [], rewardSummary: warning };
  }
}
