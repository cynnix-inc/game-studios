import { MONTH_NAMES } from './daySelectionModel';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

function parts(dateKey: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const month = MONTH_NAMES[Number(match[2]) - 1];
  if (!month) return null;
  return { year: Number(match[1]), month, day: Number(match[3]) };
}

/** "Dec 14" for the day summary under the calendar. Falls back to the raw key when unparsable. */
export function shortDateLabel(dateKey: string): string {
  const p = parts(dateKey);
  return p ? `${p.month.slice(0, 3)} ${p.day}` : dateKey;
}

/** "Dec 14, 2026" for the Rankings date. */
export function shortDateWithYear(dateKey: string): string {
  const p = parts(dateKey);
  return p ? `${p.month.slice(0, 3)} ${p.day}, ${p.year}` : dateKey;
}

/** "December 14, 2026": the spoken form of the Rankings date. */
export function longDateWithYear(dateKey: string): string {
  const p = parts(dateKey);
  return p ? `${p.month} ${p.day}, ${p.year}` : dateKey;
}

/** "December 14": the spoken name of a calendar day. */
export function longDateLabel(dateKey: string): string {
  const p = parts(dateKey);
  return p ? `${p.month} ${p.day}` : dateKey;
}

/** "Monday" for a YYYY-MM-DD UTC key. */
export function weekdayName(dateKey: string): string {
  const p = parts(dateKey);
  if (!p) return '';
  const index = new Date(`${dateKey}T00:00:00.000Z`).getUTCDay();
  return WEEKDAYS[index] ?? '';
}
