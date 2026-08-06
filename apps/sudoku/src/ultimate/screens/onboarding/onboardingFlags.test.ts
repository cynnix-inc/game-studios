import {
  FLAGS_ALL_SEEN,
  FLAGS_NONE_SEEN,
  ONBOARDING_WEB_STORAGE_KEY,
  parseOnboardingFlags,
  readWebFlags,
} from './onboardingFlagsModel';

describe('parseOnboardingFlags: corrupt data reads as "not seen"', () => {
  it('null / non-object / arrays → none seen', () => {
    expect(parseOnboardingFlags(null)).toEqual(FLAGS_NONE_SEEN);
    expect(parseOnboardingFlags(undefined)).toEqual(FLAGS_NONE_SEEN);
    expect(parseOnboardingFlags('true')).toEqual(FLAGS_NONE_SEEN);
    expect(parseOnboardingFlags(42)).toEqual(FLAGS_NONE_SEEN);
  });

  it('empty object → none seen', () => {
    expect(parseOnboardingFlags({})).toEqual(FLAGS_NONE_SEEN);
  });

  it('partial object keeps the true flags and defaults the rest to false', () => {
    expect(parseOnboardingFlags({ hasSeenIntro: true })).toEqual({ ...FLAGS_NONE_SEEN, hasSeenIntro: true });
    expect(parseOnboardingFlags({ coachNotesDone: true })).toEqual({ ...FLAGS_NONE_SEEN, coachNotesDone: true });
  });

  it('only strict `true` counts (truthy junk does not mark anything seen)', () => {
    expect(parseOnboardingFlags({ hasSeenIntro: 'true', coachHintDone: 1 })).toEqual(FLAGS_NONE_SEEN);
  });

  it('a fully-seen record round-trips', () => {
    expect(parseOnboardingFlags({ ...FLAGS_ALL_SEEN })).toEqual(FLAGS_ALL_SEEN);
  });
});

describe('readWebFlags: the three storage outcomes', () => {
  it('missing key → not seen (fresh device gets the intro)', () => {
    expect(readWebFlags(() => null)).toEqual(FLAGS_NONE_SEEN);
  });

  it('corrupt JSON → not seen (bad data must not eat the greeting)', () => {
    expect(readWebFlags(() => '{not json')).toEqual(FLAGS_NONE_SEEN);
  });

  it('valid JSON but wrong shape → not seen', () => {
    expect(readWebFlags(() => '"just a string"')).toEqual(FLAGS_NONE_SEEN);
  });

  it('storage THROWING → all seen (a storage-broken device is never trapped in the intro)', () => {
    expect(
      readWebFlags(() => {
        throw new Error('storage unavailable');
      }),
    ).toEqual(FLAGS_ALL_SEEN);
  });

  it('reads from the documented key', () => {
    const seen: string[] = [];
    readWebFlags((key) => {
      seen.push(key);
      return null;
    });
    expect(seen).toEqual([ONBOARDING_WEB_STORAGE_KEY]);
  });

  it('a stored dismissal is honoured', () => {
    const stored = JSON.stringify({ ...FLAGS_NONE_SEEN, hasSeenIntro: true });
    expect(readWebFlags(() => stored).hasSeenIntro).toBe(true);
  });
});
