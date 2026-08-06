/**
 * Daily-challenge streak model.
 *
 * Two rules the screen must honour and previously did not:
 *
 * 1. Completing TODAY's daily counts immediately. (The old walk started at
 *    yesterday, so a freshly completed daily showed "Streak: 0".)
 * 2. Playing an ARCHIVE day does NOT count. The screen promises, under the
 *    Play button, "Plays as archive (won't affect streak)", so a day only
 *    counts when it was completed during its own UTC day — which is exactly
 *    what `completedAtMs` records.
 *
 * A day that has not been completed at all simply stops the walk; today is the
 * one exception (an un-played today does not break yesterday's streak).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export type DailyCompletionEntryLike = { completedAtMs?: number } | null | undefined;

export type DailyCompletionMapLike = Readonly<Record<string, DailyCompletionEntryLike>>;

/** YYYY-MM-DD (UTC) for an epoch-ms timestamp. */
export function utcDateKeyFromMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Epoch ms for 00:00:00.000Z of a YYYY-MM-DD key, or null when the key is unusable. */
export function utcDayStartMs(dateKey: string): number | null {
  const ms = Date.parse(`${dateKey}T00:00:00.000Z`);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * True when this completion happened on the day it belongs to (i.e. it was the
 * live daily, not an archive replay). Entries without a usable timestamp are
 * not counted — we cannot tell whether they were archive plays.
 */
export function isSameDayCompletion(dateKey: string, entry: DailyCompletionEntryLike): boolean {
  if (!entry) return false;
  const completedAtMs = entry.completedAtMs;
  if (typeof completedAtMs !== 'number' || !Number.isFinite(completedAtMs)) return false;
  return utcDateKeyFromMs(completedAtMs) === dateKey;
}

/**
 * Consecutive same-day completions ending today (or, when today has not been
 * played yet, ending yesterday).
 */
export function computeDailyStreak(args: { todayKey: string; byDateKey: DailyCompletionMapLike }): number {
  const startMs = utcDayStartMs(args.todayKey);
  if (startMs == null) return 0;

  let cursorMs = startMs;
  // Today only joins the streak once it has actually been completed today,
  // but an unplayed today must not break the run of previous days.
  if (!isSameDayCompletion(args.todayKey, args.byDateKey[args.todayKey])) {
    cursorMs -= DAY_MS;
  }

  let streak = 0;
  // Bounded by the data we hold; the loop always terminates on the first gap.
  while (true) {
    const key = utcDateKeyFromMs(cursorMs);
    if (!isSameDayCompletion(key, args.byDateKey[key])) break;
    streak += 1;
    cursorMs -= DAY_MS;
  }
  return streak;
}
