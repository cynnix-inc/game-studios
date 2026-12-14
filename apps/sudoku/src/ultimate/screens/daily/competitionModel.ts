import { monthKey, type CalendarMonth } from '../../../services/dailyCalendarModel';
import type { DailyLeaderboardRow } from '../../../services/leaderboard';
import { formatElapsedSecondsMMSS } from '../game/formatTime';

/** The archive comes newest first. Keep the selected day inside the month on screen. */
export function latestDayInMonth(month: CalendarMonth, dateKeys: readonly string[]) {
  const prefix = monthKey(month) + '-';
  return dateKeys.find((key) => key.startsWith(prefix));
}

export function nextDailyCountdown(nowMs: number) {
  const midnight = new Date(nowMs).setUTCHours(24, 0, 0, 0);
  const minutes = Math.ceil((midnight - nowMs) / 60_000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
}

// Older local completions may contain the finish date alone. Do not invent times or counts.
function isDuration(ms?: number): ms is number {
  return typeof ms === 'number' && Number.isFinite(ms) && ms >= 0;
}

export function formatRunTime(ms?: number) {
  return isDuration(ms) ? formatElapsedSecondsMMSS(ms / 1000) : '—';
}

export function runDetails(mistakes?: number, hints?: number) {
  const parts = [];
  if (mistakes != null && Number.isInteger(mistakes) && mistakes >= 0) {
    parts.push(`${mistakes} mistake${mistakes === 1 ? '' : 's'}`);
  }
  if (hints != null && Number.isInteger(hints) && hints >= 0) {
    parts.push(`${hints} hint${hints === 1 ? '' : 's'}`);
  }
  return parts.join(' · ');
}

export function penaltyLabel(raw?: number, score?: number) {
  if (!isDuration(raw) || !isDuration(score) || score < raw) return '—';
  return '+' + formatRunTime(score - raw);
}

/** Use the ranking returned by the active server view. Never infer a rank from the array index. */
export function visibleStandings(
  rows: readonly DailyLeaderboardRow[],
  count: number,
  viewer: { id: string; row: DailyLeaderboardRow | null } | null,
) {
  const visible = rows.slice(0, count);
  const ownRow = viewer && (rows.find((row) => row.player_id === viewer.id) ??
    (viewer.row?.player_id === viewer.id ? viewer.row : null));
  const pinned = ownRow && !visible.some((row) => row.player_id === ownRow.player_id) ? ownRow : null;
  return { visible, pinned };
}
