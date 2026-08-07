jest.mock('../../../services/backendConfig', () => ({
  isSupabaseConfigured: jest.fn(() => false),
}));

import { dailyStreakChipValue, variantShortLabel } from '../menuModel';
import { normalizePlayVariant } from '../game/variantRules';

const TODAY = '2026-08-05';

function sameDay(dateKey: string, hourUtc = 12): { completedAtMs: number } {
  return { completedAtMs: Date.parse(`${dateKey}T${String(hourUtc).padStart(2, '0')}:00:00.000Z`) };
}

describe('dailyStreakChipValue (menu Daily Challenge streak chip)', () => {
  it('is null while the completion index has not loaded (no fake 0 flicker)', () => {
    expect(dailyStreakChipValue({ status: 'loading' })).toBeNull();
  });

  it('is null once loaded when there is no streak, so the chip stays hidden', () => {
    expect(dailyStreakChipValue({ status: 'ready', todayKey: TODAY, byDateKey: {} })).toBeNull();
  });

  it('is null for a brand-new player who has never completed a daily', () => {
    expect(
      dailyStreakChipValue({
        status: 'ready',
        todayKey: TODAY,
        byDateKey: { '2026-08-01': sameDay('2026-08-01') },
      }),
    ).toBeNull();
  });

  it('surfaces the real streak once it is at least 1', () => {
    expect(
      dailyStreakChipValue({
        status: 'ready',
        todayKey: TODAY,
        byDateKey: { [TODAY]: sameDay(TODAY) },
      }),
    ).toBe(1);
  });

  it('matches computeDailyStreak exactly for a multi-day run (same source of truth as the calendar screen)', () => {
    expect(
      dailyStreakChipValue({
        status: 'ready',
        todayKey: TODAY,
        byDateKey: {
          [TODAY]: sameDay(TODAY),
          '2026-08-04': sameDay('2026-08-04'),
          '2026-08-03': sameDay('2026-08-03'),
        },
      }),
    ).toBe(3);
  });

  it('does not count archive replays, matching the calendar’s "won’t affect streak" promise', () => {
    expect(
      dailyStreakChipValue({
        status: 'ready',
        todayKey: TODAY,
        byDateKey: {
          // Both back-filled from the calendar today, not played live.
          '2026-08-04': { completedAtMs: Date.parse(`${TODAY}T09:00:00.000Z`) },
          '2026-08-03': { completedAtMs: Date.parse(`${TODAY}T09:05:00.000Z`) },
        },
      }),
    ).toBeNull();
  });
});

describe('variantShortLabel', () => {
  it('names Sudoku X so a saved variant game is not described as Classic', () => {
    expect(variantShortLabel('sudoku-x')).toBe('Sudoku X');
  });

  it('names Windoku so a saved windoku game is not described as Classic', () => {
    expect(variantShortLabel('windoku')).toBe('Windoku');
  });

  it('treats classic, unknown and pre-variant saves as Classic', () => {
    expect(variantShortLabel('classic')).toBe('Classic');
    expect(variantShortLabel(undefined)).toBe('Classic');
    expect(variantShortLabel(null)).toBe('Classic');
    expect(variantShortLabel('jigsaw')).toBe('Classic');
  });

  it('labels a save exactly as normalizePlayVariant would restore it', () => {
    // The label and the resume flow must never disagree: whatever the save
    // actually restores as is what the card has to say. Both go through
    // normalizePlayVariant, so pin that they agree for every input shape,
    // including ids for variants that exist in metadata but are not playable.
    const inputs = ['sudoku-x', 'windoku', 'even-odd', 'killer', 'classic', 'jigsaw', 'thermo', '', undefined, null];
    const expected: Record<string, string> = {
      classic: 'Classic',
      'sudoku-x': 'Sudoku X',
      windoku: 'Windoku',
      'even-odd': 'Even/Odd',
      killer: 'Killer',
    };
    for (const input of inputs) {
      expect(variantShortLabel(input)).toBe(expected[normalizePlayVariant(input)]);
    }
  });
});
