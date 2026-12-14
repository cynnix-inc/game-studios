/**
 * Selected-day model for the Daily Challenge screen.
 *
 * The calendar is the hero: tapping a playable day SELECTS it, and one primary
 * Play button beneath the calendar launches the selected day. This module holds
 * the pure logic for that flow so the screen stays thin:
 *
 * - which day is actually selected (falling back to today when the requested
 *   selection is missing or not playable), and
 * - what the single Play button should say and promise for that day.
 *
 * Honesty rules baked in here (owner rulings, 2026-08-05):
 * - Today plays ranked; the button caption carries the next-daily countdown.
 * - Past days never affect the streak. Submission eligibility is a separate
 *   rule handled by the leaderboard service (today and yesterday).
 */

export type PlayButtonState = {
  /** True when the selected day is today's (UTC) daily. */
  isToday: boolean;
  /** True when the selected day has already been completed. */
  completed: boolean;
  /** Visible button copy. */
  title: 'Play' | 'Play Again' | 'Resume';
  /**
   * Accessibility label. Preserves the pre-redesign labels where the control
   * survives: "Play today" (today, not completed) and "Play Again" (today,
   * completed). Archive days self-describe with their date.
   */
  accessibilityLabel: string;
  /** Human date for the selected day, e.g. "August 6". */
  dateLabel: string;
  /** Small kicker above the date label: "Today" or "Archive". */
  kicker: 'Today' | 'Archive';
  /** Show the next-daily countdown under the button (today only). */
  showCountdown: boolean;
  /** Show the archive promise ("won't affect streak") under the button. */
  showArchiveNote: boolean;
};

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** "August 6" for a YYYY-MM-DD UTC key; falls back to the raw key when unparsable. */
export function formatUtcDateLabel(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const monthName = MONTH_NAMES[Number(match[2]) - 1];
  if (!monthName) return dateKey;
  return `${monthName} ${Number(match[3])}`;
}

/**
 * Resolve which day is selected. Today is pre-selected on load (requested =
 * null), and any requested day that is not playable (future, out-of-window, or
 * stale after a midnight rollover) falls back to today.
 */
export function resolveSelectedDateKey(args: {
  requested: string | null;
  todayKey: string;
  availableKeySet: ReadonlySet<string>;
}): string {
  if (args.requested && args.availableKeySet.has(args.requested)) return args.requested;
  return args.todayKey;
}

/** Derive the single Play button's copy and promises for the selected day. */
export function derivePlayButton(args: {
  selectedDateKey: string;
  todayKey: string;
  completed: boolean;
  inProgress?: boolean;
}): PlayButtonState {
  const isToday = args.selectedDateKey === args.todayKey;
  const dateLabel = formatUtcDateLabel(args.selectedDateKey);
  const accessibilityLabel = isToday
    ? args.completed
      ? 'Play Again'
      : 'Play today'
    : args.completed
      ? `Play ${dateLabel} again`
      : `Play ${dateLabel}`;
  return {
    isToday,
    completed: args.completed,
    title: args.inProgress ? 'Resume' : args.completed ? 'Play Again' : 'Play',
    accessibilityLabel: args.inProgress ? 'Resume ' + (isToday ? 'today' : dateLabel) : accessibilityLabel,
    dateLabel,
    kicker: isToday ? 'Today' : 'Archive',
    showCountdown: isToday,
    showArchiveNote: !isToday,
  };
}
