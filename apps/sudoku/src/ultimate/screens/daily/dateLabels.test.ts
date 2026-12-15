import { longDateLabel, longDateWithYear, shortDateLabel, shortDateWithYear, weekdayName } from './dateLabels';

describe('daily date labels', () => {
  it('writes the short, long and spoken forms of a UTC date key', () => {
    expect(shortDateLabel('2026-12-14')).toBe('Dec 14');
    expect(shortDateWithYear('2026-12-14')).toBe('Dec 14, 2026');
    expect(longDateLabel('2026-07-06')).toBe('July 6');
    expect(longDateWithYear('2026-07-31')).toBe('July 31, 2026');
  });

  it('names the weekday in UTC', () => {
    expect(weekdayName('2026-12-14')).toBe('Monday');
    expect(weekdayName('2026-07-06')).toBe('Monday');
    expect(weekdayName('2026-12-20')).toBe('Sunday');
  });

  it('leaves an unreadable key as it is', () => {
    expect(shortDateLabel('soon')).toBe('soon');
    expect(weekdayName('soon')).toBe('');
  });
});
