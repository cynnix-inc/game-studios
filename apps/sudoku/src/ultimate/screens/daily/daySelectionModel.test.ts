import { derivePlayButton, formatUtcDateLabel, resolveSelectedDateKey } from './daySelectionModel';

it('distinguishes resuming an unfinished day from replaying a completed day', () => {
  const todayKey = '2026-08-06';
  expect(derivePlayButton({ todayKey, selectedDateKey: todayKey, completed: false, inProgress: true }))
    .toMatchObject({ title: 'Resume', accessibilityLabel: 'Resume today' });
  expect(derivePlayButton({ todayKey, selectedDateKey: '2026-08-04', completed: true, inProgress: true }))
    .toMatchObject({ title: 'Resume', accessibilityLabel: 'Resume August 4', showArchiveNote: true });
});

describe('resolveSelectedDateKey', () => {
  const todayKey = '2026-08-06';
  const available = new Set(['2026-08-06', '2026-08-05', '2026-07-31']);

  it('pre-selects today on load (no requested day)', () => {
    expect(resolveSelectedDateKey({ requested: null, todayKey, availableKeySet: available })).toBe(todayKey);
  });

  it('keeps a requested playable day', () => {
    expect(resolveSelectedDateKey({ requested: '2026-08-05', todayKey, availableKeySet: available })).toBe('2026-08-05');
    expect(resolveSelectedDateKey({ requested: '2026-07-31', todayKey, availableKeySet: available })).toBe('2026-07-31');
  });

  it('falls back to today when the requested day is not playable', () => {
    // Future day
    expect(resolveSelectedDateKey({ requested: '2026-08-07', todayKey, availableKeySet: available })).toBe(todayKey);
    // Before the first published daily (out of window)
    expect(resolveSelectedDateKey({ requested: '2026-07-01', todayKey, availableKeySet: available })).toBe(todayKey);
    // Empty string
    expect(resolveSelectedDateKey({ requested: '', todayKey, availableKeySet: available })).toBe(todayKey);
  });
});

describe('formatUtcDateLabel', () => {
  it('formats YYYY-MM-DD keys as "Month D"', () => {
    expect(formatUtcDateLabel('2026-08-06')).toBe('August 6');
    expect(formatUtcDateLabel('2026-12-31')).toBe('December 31');
    expect(formatUtcDateLabel('2026-01-01')).toBe('January 1');
  });

  it('falls back to the raw key when unparsable', () => {
    expect(formatUtcDateLabel('not-a-date')).toBe('not-a-date');
    expect(formatUtcDateLabel('2026-13-01')).toBe('2026-13-01');
  });
});

describe('derivePlayButton', () => {
  const todayKey = '2026-08-06';

  it('today, not completed: "Play" with the preserved "Play today" label and countdown', () => {
    const b = derivePlayButton({ selectedDateKey: todayKey, todayKey, completed: false });
    expect(b.isToday).toBe(true);
    expect(b.title).toBe('Play');
    expect(b.accessibilityLabel).toBe('Play today');
    expect(b.kicker).toBe('Today');
    expect(b.dateLabel).toBe('August 6');
    expect(b.showCountdown).toBe(true);
    expect(b.showArchiveNote).toBe(false);
  });

  it('today, completed: preserved "Play Again" affordance, countdown stays', () => {
    const b = derivePlayButton({ selectedDateKey: todayKey, todayKey, completed: true });
    expect(b.isToday).toBe(true);
    expect(b.title).toBe('Play Again');
    expect(b.accessibilityLabel).toBe('Play Again');
    expect(b.showCountdown).toBe(true);
    expect(b.showArchiveNote).toBe(false);
  });

  it('archive day, not completed: "Play" with a date label and the archive note', () => {
    const b = derivePlayButton({ selectedDateKey: '2026-07-31', todayKey, completed: false });
    expect(b.isToday).toBe(false);
    expect(b.title).toBe('Play');
    expect(b.accessibilityLabel).toBe('Play July 31');
    expect(b.kicker).toBe('Archive');
    expect(b.dateLabel).toBe('July 31');
    expect(b.showCountdown).toBe(false);
    expect(b.showArchiveNote).toBe(true);
  });

  it('archive day, completed: "Play Again" with a date label and the archive note', () => {
    const b = derivePlayButton({ selectedDateKey: '2026-08-01', todayKey, completed: true });
    expect(b.title).toBe('Play Again');
    expect(b.accessibilityLabel).toBe('Play August 1 again');
    expect(b.showCountdown).toBe(false);
    expect(b.showArchiveNote).toBe(true);
  });
});
