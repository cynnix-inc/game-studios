/**
 * daily_rank_resolved (owner ruling 2026-08-05: fix — the event was declared in the telemetry
 * schema but never sent, so daily completions never learned their rank).
 *
 * The `complete_puzzle` event for a daily deliberately says `ranked: null`: at completion time the
 * rank does not exist yet — it only comes into being once the server has accepted the score. This
 * module closes that loop: AFTER the completion pipeline reports the submission actually reached
 * the server (`status: 'submitted'`), it asks the leaderboard for the player's own row and emits
 * `daily_rank_resolved` carrying the rank, joined to the completion via `correlation_id` (the same
 * client submission id `complete_puzzle` carried).
 *
 * Honesty rules:
 *  - 'queued' is not resolved (the score has not reached the server), 'replay' must never emit
 *    (the rank belongs to the FIRST run of that date, whose own session emitted it), and 'error'
 *    obviously has nothing to report.
 *  - Entirely fail-soft: a network miss, a missing row, or even a throwing tracker just means the
 *    event is not sent this session. Nothing here may ever break the win flow around it.
 */

export type DailyRankRow = { rank: number; player_id: string };

export type DailyRankFetchResult =
  | { ok: true; rows: DailyRankRow[]; mePlayerId: string | null }
  | { ok: false; error?: unknown };

export type DailyRankResolutionDeps = {
  /** Fetches the player's own leaderboard row for the date (getDailyAroundYou with window 0). */
  fetchOwnRow: () => Promise<DailyRankFetchResult>;
  /** trackEvent-shaped sink; only ever called with the daily_rank_resolved event. */
  track: (event: { name: 'daily_rank_resolved'; props: Record<string, string | number> }) => unknown;
};

export type DailyCompletionStatus = 'replay' | 'submitted' | 'queued' | 'error';

export type DailyRankResolutionResult = {
  /** True when daily_rank_resolved was actually emitted. */
  emitted: boolean;
  rank: number | null;
};

export async function resolveDailyRankAfterCompletion(
  deps: DailyRankResolutionDeps,
  args: { status: DailyCompletionStatus; dateKey: string; clientSubmissionId: string },
): Promise<DailyRankResolutionResult> {
  if (args.status !== 'submitted') return { emitted: false, rank: null };

  try {
    const res = await deps.fetchOwnRow();
    if (!res.ok) return { emitted: false, rank: null };
    if (!res.mePlayerId) return { emitted: false, rank: null };

    const own = res.rows.find((r) => r.player_id === res.mePlayerId);
    if (!own) return { emitted: false, rank: null };

    const rank = own.rank;
    if (typeof rank !== 'number' || !Number.isFinite(rank) || rank < 1) return { emitted: false, rank: null };

    deps.track({
      name: 'daily_rank_resolved',
      props: {
        utc_date: args.dateKey,
        rank,
        correlation_id: args.clientSubmissionId,
      },
    });
    return { emitted: true, rank };
  } catch {
    // Fail-soft by contract: no telemetry outcome is worth disturbing the win flow.
    return { emitted: false, rank: null };
  }
}
