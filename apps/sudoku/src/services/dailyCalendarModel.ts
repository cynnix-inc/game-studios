import type { Difficulty } from '@cynnix-studios/sudoku-core';

export type CalendarMonth = {
  year: number; // UTC year
  month: number; // 1-12 (UTC)
};

export type CalendarDayStatus = 'available' | 'out_of_window' | 'future';
export type CalendarCompletionStatus = 'none' | 'completed' | 'missed';

export type CalendarCell =
  | { kind: 'empty' }
  | {
      kind: 'day';
      day: number; // 1..31
      dateKey: string; // YYYY-MM-DD (UTC)
      status: CalendarDayStatus;
      completion: CalendarCompletionStatus;
      selectable: boolean;
      difficulty: Difficulty | null;
    };

type MonthBounds = {
  minMonth: CalendarMonth;
  maxMonth: CalendarMonth;
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * The first daily ever published under this project (US3). The playable archive — and the
 * leaderboard's past-day viewer — open all the way back to this date (owner ruling 2026-08-05).
 * Days before it have no puzzle to load, so they stay out-of-window forever.
 */
export const EARLIEST_DAILY_UTC_DATE = '2026-07-06';

/** Shift a YYYY-MM-DD UTC date key by whole days (handles month/year boundaries). */
export function shiftUtcDateKey(dateKey: string, deltaDays: number): string {
  const d = new Date(`${dateKey}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/**
 * Every playable daily date key, most-recent-first (the order `buildDailyCalendarMonth`
 * expects): today back through EARLIEST_DAILY_UTC_DATE. Archive rules are unchanged —
 * archive days play unranked and never affect the streak; that is enforced (and tested)
 * in the submission/streak modules, not here.
 */
export function getArchiveDateKeys(todayKey: string): string[] {
  // Defensive: if the clock says "today" is before the first daily, the archive is just today.
  const earliest = EARLIEST_DAILY_UTC_DATE <= todayKey ? EARLIEST_DAILY_UTC_DATE : todayKey;
  const keys: string[] = [];
  let cursor = todayKey;
  while (cursor >= earliest) {
    keys.push(cursor);
    cursor = shiftUtcDateKey(cursor, -1);
  }
  return keys;
}

export type DailyDateNav = {
  /** The date being viewed, clamped into [EARLIEST_DAILY_UTC_DATE .. todayKey]. */
  dateKey: string;
  isToday: boolean;
  canGoPrev: boolean;
  canGoNext: boolean;
  prevDateKey: string | null;
  nextDateKey: string | null;
};

/**
 * Day-by-day navigation over published dailies (the leaderboard's past-day viewer).
 * Viewing a past board is read-only; ranked-submission rules live in the leaderboard
 * service and only ever accept today/yesterday.
 */
export function buildDailyDateNav(args: { dateKey: string; todayKey: string }): DailyDateNav {
  const min = EARLIEST_DAILY_UTC_DATE <= args.todayKey ? EARLIEST_DAILY_UTC_DATE : args.todayKey;
  const max = args.todayKey;
  const dateKey = args.dateKey < min ? min : args.dateKey > max ? max : args.dateKey;
  const canGoPrev = dateKey > min;
  const canGoNext = dateKey < max;
  return {
    dateKey,
    isToday: dateKey === max,
    canGoPrev,
    canGoNext,
    prevDateKey: canGoPrev ? shiftUtcDateKey(dateKey, -1) : null,
    nextDateKey: canGoNext ? shiftUtcDateKey(dateKey, +1) : null,
  };
}

export function monthFromUtcDateKey(dateKey: string): CalendarMonth {
  const [y, m] = dateKey.split('-');
  return { year: Number(y), month: Number(m) };
}

export function monthKey(m: CalendarMonth): string {
  return `${m.year}-${pad2(m.month)}`;
}

export function addMonths(m: CalendarMonth, delta: number): CalendarMonth {
  const d = new Date(Date.UTC(m.year, m.month - 1 + delta, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

function compareMonth(a: CalendarMonth, b: CalendarMonth): number {
  if (a.year !== b.year) return a.year - b.year;
  return a.month - b.month;
}

function daysInMonthUtc(year: number, month: number): number {
  // month is 1-12
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function dateKeyForUtc(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** Days in a calendar month (UTC), e.g. 31 for August, 29 for a leap-year February. */
export function daysInCalendarMonth(m: CalendarMonth): number {
  return daysInMonthUtc(m.year, m.month);
}

/**
 * Completion tally for the VIEWED month — shown under the month name in the
 * calendar header as "N/31 completed". Counts by day-key membership so stray
 * keys from other months can never inflate the number.
 */
export function countMonthCompletions(args: {
  month: CalendarMonth;
  completedDateKeys: ReadonlySet<string>;
}): { completedCount: number; daysInMonth: number } {
  const daysInMonth = daysInMonthUtc(args.month.year, args.month.month);
  let completedCount = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    if (args.completedDateKeys.has(dateKeyForUtc(args.month.year, args.month.month, day))) completedCount++;
  }
  return { completedCount, daysInMonth };
}

function boundsFromAvailableKeys(args: { availableDateKeys: readonly string[]; todayKey: string }): MonthBounds {
  const { availableDateKeys, todayKey } = args;
  const max = monthFromUtcDateKey(todayKey);
  if (availableDateKeys.length === 0) return { minMonth: max, maxMonth: max };
  const minKey = availableDateKeys[availableDateKeys.length - 1]; // getLastNUtcDateKeys is most-recent first
  if (!minKey) return { minMonth: max, maxMonth: max };
  return { minMonth: monthFromUtcDateKey(minKey), maxMonth: max };
}

export function buildDailyCalendarMonth(args: {
  month: CalendarMonth;
  todayKey: string;
  availableDateKeys: readonly string[]; // playable archive (UTC keys, most-recent-first — see getArchiveDateKeys)
  completedDateKeys: ReadonlySet<string>;
  difficultyByDateKey: Readonly<Record<string, Difficulty | undefined>>;
}): {
  month: CalendarMonth;
  canGoPrev: boolean;
  canGoNext: boolean;
  cells: CalendarCell[]; // length 42 (6 weeks x 7 days), Sunday-first
} {
  const bounds = boundsFromAvailableKeys({ availableDateKeys: args.availableDateKeys, todayKey: args.todayKey });
  const canGoPrev = compareMonth(args.month, bounds.minMonth) > 0;
  const canGoNext = compareMonth(args.month, bounds.maxMonth) < 0;

  const available = new Set(args.availableDateKeys);
  const days = daysInMonthUtc(args.month.year, args.month.month);
  const firstDow = new Date(Date.UTC(args.month.year, args.month.month - 1, 1)).getUTCDay(); // 0=Sun

  const cells: CalendarCell[] = [];
  for (let i = 0; i < firstDow; i++) cells.push({ kind: 'empty' });

  for (let day = 1; day <= days; day++) {
    const dateKey = dateKeyForUtc(args.month.year, args.month.month, day);
    const isFuture = dateKey > args.todayKey;
    const inWindow = available.has(dateKey);
    const status: CalendarDayStatus = isFuture ? 'future' : inWindow ? 'available' : 'out_of_window';
    const selectable = status === 'available';

    const completion: CalendarCompletionStatus = args.completedDateKeys.has(dateKey)
      ? 'completed'
      : status === 'available' && dateKey < args.todayKey
        ? 'missed'
        : 'none';

    // Make parity: difficulty can be shown for past/today/future days (even when locked),
    // but never for out-of-window days (older than the visible archive window).
    const difficulty = status === 'out_of_window' ? null : (args.difficultyByDateKey[dateKey] ?? null);

    cells.push({ kind: 'day', day, dateKey, status, selectable, completion, difficulty });
  }

  while (cells.length < 42) cells.push({ kind: 'empty' });
  return { month: args.month, canGoPrev, canGoNext, cells };
}


