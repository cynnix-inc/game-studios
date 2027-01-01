import { dailyScoreParts, dailyStatusNote, resultDateLabel } from './dailyResultModel';

describe('win card wording', () => {
  it('shows one readable date with its weekday', () => {
    expect(resultDateLabel('2026-12-14')).toBe('Mon, Dec 14');
    expect(resultDateLabel('not-a-date')).toBe('not-a-date');
  });

  it('says a flawless Daily has no penalties, so the score equals the time', () => {
    expect(dailyScoreParts({ rawTimeMs: 252_000, scoreMs: 252_000, mistakes: 0 })).toMatchObject({
      score: '04:12', time: '04:12', note: 'No time penalties',
    });
  });

  it('lists what was added to the time', () => {
    const parts = dailyScoreParts({ rawTimeMs: 200_000, scoreMs: 200_000 + 30_000 + 15_000, mistakes: 1 });
    expect(parts.note).toMatch(/^Time 03:20 · \+\d+s mistakes/);
  });

  it('tells a guest the score stays on the device and offers sign-in for the next Daily', () => {
    expect(dailyStatusNote('queued', null, true)).toEqual({
      title: 'Saved on this device', body: 'Sign in before your next Daily to post a score.', signIn: true,
    });
    expect(dailyStatusNote('queued', null, false).signIn).toBeUndefined();
    expect(dailyStatusNote('submitted', 3, false).title).toBe('Ranked #3 by score');
    expect(dailyStatusNote('error', null, false).alert).toBe(true);
    expect(dailyStatusNote(null, null, true).title).toBe('Saving your result…');
  });
});
