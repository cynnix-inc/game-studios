import type { HintType } from '@cynnix-studios/sudoku-core';
import type { FlushReport } from '../../../services/leaderboard';

/**
 * What happens after a daily puzzle is solved: record the completion locally and get the ranked
 * score out of the device.
 *
 * Written as a dependency-injected function so the ordering rules below are unit testable:
 *
 * 1. Only the FIRST completion of a UTC date counts. A replay must not touch the stored stats,
 *    otherwise the Daily screen shows the replay's time while the leaderboard holds the first run's.
 * 2. The submission is written to the pending queue BEFORE any network call and before the date is
 *    marked complete. Players close the tab seconds after winning; if that happens mid-request the
 *    queue still has the score and the next launch flushes it. Marking the date complete first would
 *    make the run look already-handled and the score would be lost for good.
 * 3. Nothing here may throw. One corrupted storage entry or an auth hiccup used to reject silently
 *    and kill the submission for the rest of the session.
 */
export type DailyCompletionSubmission = {
  utc_date: string;
  raw_time_ms: number;
  mistakes_count: number;
  hint_breakdown: Partial<Record<HintType, number>>;
  client_submission_id: string;
};

export type DailyCompletionDeps = {
  readDailyCompletionIndex: () => Promise<{ byDateKey: Record<string, unknown> }>;
  markDailyCompleted: (args: {
    dateKey: string;
    completedAtMs: number;
    rawTimeMs: number;
    scoreMs: number;
    mistakesCount: number;
    hintsUsedCount: number;
  }) => Promise<void>;
  enqueuePendingDailySubmission: (submission: DailyCompletionSubmission) => Promise<unknown>;
  /** Attempts delivery of everything queued; queued entries survive failure and are retried later. */
  flushPendingDailySubmissions: () => Promise<FlushReport>;
  /** False for guests/offline builds: the entry stays queued until sign-in. */
  canSubmitNow: () => boolean;
};

export type DailyCompletionArgs = {
  dateKey: string;
  completedAtMs: number;
  rawTimeMs: number;
  scoreMs: number;
  mistakesCount: number;
  hintsUsedCount: number;
  clientSubmissionId: string;
  hintBreakdown: Partial<Record<HintType, number>>;
};

export type DailyCompletionOutcome =
  | { status: 'replay' }
  | { status: 'practice' }
  | { status: 'rejected' }
  | { status: 'unconfirmed' }
  | { status: 'submitted' }
  | { status: 'queued' }
  | { status: 'error'; error: unknown };

export async function runDailyCompletion(deps: DailyCompletionDeps, args: DailyCompletionArgs): Promise<DailyCompletionOutcome> {
  try {
    const index = await deps.readDailyCompletionIndex();
    const isFirstCompletionForDate = index.byDateKey[args.dateKey] == null;
    // Replay: leave the recorded first run (and its ranked submission) alone.
    if (!isFirstCompletionForDate) return { status: 'replay' };

    const submission: DailyCompletionSubmission = {
      utc_date: args.dateKey,
      raw_time_ms: args.rawTimeMs,
      mistakes_count: args.mistakesCount,
      hint_breakdown: args.hintBreakdown,
      client_submission_id: args.clientSubmissionId,
    };

    // Durable first: from here on the score can always be recovered, even if the app dies.
    const enqueued = await deps.enqueuePendingDailySubmission(submission);

    await deps.markDailyCompleted({
      dateKey: args.dateKey,
      completedAtMs: args.completedAtMs,
      rawTimeMs: args.rawTimeMs,
      scoreMs: args.scoreMs,
      mistakesCount: args.mistakesCount,
      hintsUsedCount: args.hintsUsedCount,
    });

    if (enqueued === false) return { status: 'practice' };
    if (!deps.canSubmitNow()) return { status: 'queued' };

    // The queue is the source of truth: flushing removes entries the server confirmed and keeps the
    // rest for the next attempt. The server de-duplicates on client_submission_id.
    const res = await deps.flushPendingDailySubmissions().catch(() => null);
    const delivery = res?.deliveries.get(args.clientSubmissionId);
    if (delivery === 'ranked') return { status: 'submitted' };
    if (delivery) return { status: delivery };
    return { status: 'queued' };
  } catch (error) {
    return { status: 'error', error };
  }
}
