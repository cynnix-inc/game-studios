import {
  EARLIEST_DAILY_UTC_DATE,
  buildDailyCalendarMonth,
  buildDailyDateNav,
  countMonthCompletions,
  daysInCalendarMonth,
  getArchiveDateKeys,
  shiftUtcDateKey,
  type CalendarMonth,
} from '../dailyCalendarModel';

describe('dailyCalendarModel', () => {
  const dec2025: CalendarMonth = { year: 2025, month: 12 };
  const nov2025: CalendarMonth = { year: 2025, month: 11 };

  test('future days are marked future and not selectable', () => {
    const todayKey = '2025-12-22';
    const availableDateKeys = ['2025-12-22', '2025-12-21', '2025-12-20', '2025-12-19', '2025-12-18'];
    const grid = buildDailyCalendarMonth({
      month: dec2025,
      todayKey,
      availableDateKeys,
      completedDateKeys: new Set<string>(),
      difficultyByDateKey: {},
    });

    const cell23 = grid.cells.find((c) => c.kind === 'day' && c.dateKey === '2025-12-23');
    expect(cell23).toBeDefined();
    if (cell23?.kind === 'day') {
      expect(cell23.status).toBe('future');
      expect(cell23.selectable).toBe(false);
    }
  });

  test('past available days are completed or missed', () => {
    const todayKey = '2025-12-22';
    const availableDateKeys = ['2025-12-22', '2025-12-21', '2025-12-20', '2025-12-19', '2025-12-18'];
    const completed = new Set<string>(['2025-12-20']);
    const grid = buildDailyCalendarMonth({
      month: dec2025,
      todayKey,
      availableDateKeys,
      completedDateKeys: completed,
      difficultyByDateKey: {},
    });

    const completedCell = grid.cells.find((c) => c.kind === 'day' && c.dateKey === '2025-12-20');
    const missedCell = grid.cells.find((c) => c.kind === 'day' && c.dateKey === '2025-12-19');

    expect(completedCell && completedCell.kind === 'day' ? completedCell.completion : null).toBe('completed');
    expect(missedCell && missedCell.kind === 'day' ? missedCell.completion : null).toBe('missed');
  });

  test('available days surface difficulty when cached', () => {
    const todayKey = '2025-12-22';
    const availableDateKeys = ['2025-12-22', '2025-12-21'];
    const grid = buildDailyCalendarMonth({
      month: dec2025,
      todayKey,
      availableDateKeys,
      completedDateKeys: new Set<string>(),
      difficultyByDateKey: { '2025-12-22': 'advanced' },
    });

    const cell = grid.cells.find((c) => c.kind === 'day' && c.dateKey === '2025-12-22');
    expect(cell).toBeDefined();
    if (cell?.kind === 'day') {
      expect(cell.status).toBe('available');
      expect(cell.difficulty).toBe('advanced');
    }
  });

  test('month navigation is bounded by the available window months', () => {
    const todayKey = '2025-12-22';
    // Window spans Nov -> Dec
    const availableDateKeys = ['2025-12-22', '2025-12-01', '2025-11-30'];

    const dec = buildDailyCalendarMonth({
      month: dec2025,
      todayKey,
      availableDateKeys,
      completedDateKeys: new Set<string>(),
      difficultyByDateKey: {},
    });
    expect(dec.canGoNext).toBe(false);
    expect(dec.canGoPrev).toBe(true);

    const nov = buildDailyCalendarMonth({
      month: nov2025,
      todayKey,
      availableDateKeys,
      completedDateKeys: new Set<string>(),
      difficultyByDateKey: {},
    });
    expect(nov.canGoPrev).toBe(false);
    expect(nov.canGoNext).toBe(true);
  });
});

describe('shiftUtcDateKey', () => {
  test('shifts within a month', () => {
    expect(shiftUtcDateKey('2026-07-06', 1)).toBe('2026-07-07');
    expect(shiftUtcDateKey('2026-07-06', -1)).toBe('2026-07-05');
  });

  test('crosses month and year boundaries', () => {
    expect(shiftUtcDateKey('2026-08-01', -1)).toBe('2026-07-31');
    expect(shiftUtcDateKey('2026-07-31', 1)).toBe('2026-08-01');
    expect(shiftUtcDateKey('2026-01-01', -1)).toBe('2025-12-31');
    expect(shiftUtcDateKey('2025-12-31', 1)).toBe('2026-01-01');
  });
});

describe('getArchiveDateKeys (archive open back to the first daily ever published)', () => {
  test('spans from today back to the earliest daily, most-recent-first', () => {
    const keys = getArchiveDateKeys('2026-08-06');
    expect(keys[0]).toBe('2026-08-06');
    expect(keys[keys.length - 1]).toBe(EARLIEST_DAILY_UTC_DATE);
    // 2026-07-06..2026-07-31 (26 days) + 2026-08-01..2026-08-06 (6 days)
    expect(keys).toHaveLength(32);
  });

  test('contains no future days and no days before the earliest daily', () => {
    const todayKey = '2026-08-06';
    const keys = getArchiveDateKeys(todayKey);
    for (const k of keys) {
      expect(k <= todayKey).toBe(true);
      expect(k >= EARLIEST_DAILY_UTC_DATE).toBe(true);
    }
  });

  test('is strictly descending day by day (no gaps, no duplicates)', () => {
    const keys = getArchiveDateKeys('2026-08-06');
    for (let i = 1; i < keys.length; i++) {
      expect(keys[i]).toBe(shiftUtcDateKey(keys[i - 1]!, -1));
    }
  });

  test('on the very first daily the archive is just that day', () => {
    expect(getArchiveDateKeys(EARLIEST_DAILY_UTC_DATE)).toEqual([EARLIEST_DAILY_UTC_DATE]);
  });

  test('degenerate clock before the first daily still returns exactly today', () => {
    expect(getArchiveDateKeys('2026-07-01')).toEqual(['2026-07-01']);
  });

  test('month navigation over the full archive is bounded by July 2026 and today', () => {
    const todayKey = '2026-08-06';
    const keys = getArchiveDateKeys(todayKey);
    const jul: CalendarMonth = { year: 2026, month: 7 };
    const aug: CalendarMonth = { year: 2026, month: 8 };

    const julGrid = buildDailyCalendarMonth({
      month: jul,
      todayKey,
      availableDateKeys: keys,
      completedDateKeys: new Set<string>(),
      difficultyByDateKey: {},
    });
    expect(julGrid.canGoPrev).toBe(false);
    expect(julGrid.canGoNext).toBe(true);

    const augGrid = buildDailyCalendarMonth({
      month: aug,
      todayKey,
      availableDateKeys: keys,
      completedDateKeys: new Set<string>(),
      difficultyByDateKey: {},
    });
    expect(augGrid.canGoPrev).toBe(true);
    expect(augGrid.canGoNext).toBe(false);

    // A day before the first daily stays out of the playable window.
    const cellJul5 = julGrid.cells.find((c) => c.kind === 'day' && c.dateKey === '2026-07-05');
    expect(cellJul5 && cellJul5.kind === 'day' ? cellJul5.status : null).toBe('out_of_window');
    // The first daily itself is playable.
    const cellJul6 = julGrid.cells.find((c) => c.kind === 'day' && c.dateKey === '2026-07-06');
    expect(cellJul6 && cellJul6.kind === 'day' ? cellJul6.selectable : null).toBe(true);
  });
});

describe('daysInCalendarMonth', () => {
  test('knows month lengths, including leap years', () => {
    expect(daysInCalendarMonth({ year: 2026, month: 8 })).toBe(31);
    expect(daysInCalendarMonth({ year: 2026, month: 9 })).toBe(30);
    expect(daysInCalendarMonth({ year: 2027, month: 2 })).toBe(28);
    expect(daysInCalendarMonth({ year: 2028, month: 2 })).toBe(29);
  });
});

describe('countMonthCompletions (calendar-header "N/31 completed" for the viewed month)', () => {
  const aug2026: CalendarMonth = { year: 2026, month: 8 };

  test('counts only completions inside the viewed month', () => {
    const completed = new Set(['2026-08-01', '2026-08-05', '2026-07-31', '2025-08-05']);
    expect(countMonthCompletions({ month: aug2026, completedDateKeys: completed })).toEqual({
      completedCount: 2,
      daysInMonth: 31,
    });
  });

  test('is 0/N for a month with no completions', () => {
    expect(countMonthCompletions({ month: aug2026, completedDateKeys: new Set<string>() })).toEqual({
      completedCount: 0,
      daysInMonth: 31,
    });
  });

  test('a fully completed month reaches N/N', () => {
    const completed = new Set<string>();
    for (let d = 1; d <= 31; d++) completed.add(`2026-08-${String(d).padStart(2, '0')}`);
    expect(countMonthCompletions({ month: aug2026, completedDateKeys: completed })).toEqual({
      completedCount: 31,
      daysInMonth: 31,
    });
  });

  test('stray keys (other months, malformed) can never inflate the tally', () => {
    const completed = new Set(['2026-08-1', '2026-8-01', 'garbage', '2026-09-01']);
    expect(countMonthCompletions({ month: aug2026, completedDateKeys: completed }).completedCount).toBe(0);
  });
});

describe('buildDailyDateNav (leaderboard past-day viewer bounds)', () => {
  const todayKey = '2026-08-06';

  test('today: cannot go forward, can go back', () => {
    const nav = buildDailyDateNav({ dateKey: todayKey, todayKey });
    expect(nav.isToday).toBe(true);
    expect(nav.canGoNext).toBe(false);
    expect(nav.nextDateKey).toBeNull();
    expect(nav.canGoPrev).toBe(true);
    expect(nav.prevDateKey).toBe('2026-08-05');
  });

  test('earliest daily: cannot go back, can go forward', () => {
    const nav = buildDailyDateNav({ dateKey: EARLIEST_DAILY_UTC_DATE, todayKey });
    expect(nav.isToday).toBe(false);
    expect(nav.canGoPrev).toBe(false);
    expect(nav.prevDateKey).toBeNull();
    expect(nav.canGoNext).toBe(true);
    expect(nav.nextDateKey).toBe('2026-07-07');
  });

  test('mid-archive day can go both ways, crossing the month boundary', () => {
    const nav = buildDailyDateNav({ dateKey: '2026-08-01', todayKey });
    expect(nav.canGoPrev).toBe(true);
    expect(nav.prevDateKey).toBe('2026-07-31');
    expect(nav.canGoNext).toBe(true);
    expect(nav.nextDateKey).toBe('2026-08-02');
  });

  test('dates outside the range are clamped', () => {
    const past = buildDailyDateNav({ dateKey: '2020-01-01', todayKey });
    expect(past.dateKey).toBe(EARLIEST_DAILY_UTC_DATE);
    const future = buildDailyDateNav({ dateKey: '2030-01-01', todayKey });
    expect(future.dateKey).toBe(todayKey);
    expect(future.isToday).toBe(true);
  });

  test('degenerate clock before the first daily collapses the range to today', () => {
    const nav = buildDailyDateNav({ dateKey: '2026-07-01', todayKey: '2026-07-01' });
    expect(nav.dateKey).toBe('2026-07-01');
    expect(nav.canGoPrev).toBe(false);
    expect(nav.canGoNext).toBe(false);
    expect(nav.isToday).toBe(true);
  });
});


