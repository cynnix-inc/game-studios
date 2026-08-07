/**
 * Pure half of the first-run flag persistence: types, defaults, parsing, and
 * the web-read decision table. No react-native imports so jest (node env) can
 * exercise every branch; the impure storage wrapper lives in
 * onboardingFlags.ts.
 *
 * Failure policy (owner-approved scope):
 * - missing or CORRUPT data reads as "not seen" (a broken value must not eat
 *   the one chance to greet a new player);
 * - a read FAILURE (storage itself throwing / unavailable) fails soft to
 *   "seen" so a storage-broken device is never trapped in the intro forever.
 */

// Same naming family as THEME_STORAGE_KEY ('ultimateSudoku.theme').
export const ONBOARDING_WEB_STORAGE_KEY = 'ultimateSudoku.onboarding';

export type OnboardingFlags = {
  hasSeenIntro: boolean;
  coachDigitPadDone: boolean;
  coachNotesDone: boolean;
  coachHintDone: boolean;
  /**
   * First-play variant rule cards (ruleCardModel.ts). Absent on records written
   * before these existed, which parses as "not seen" — deliberate: a player who
   * started a variant before the card shipped was never shown its rule either.
   */
  ruleCardSudokuXSeen: boolean;
  ruleCardWindokuSeen: boolean;
  ruleCardEvenOddSeen: boolean;
  ruleCardKillerSeen: boolean;
};

export const FLAGS_NONE_SEEN: OnboardingFlags = {
  hasSeenIntro: false,
  coachDigitPadDone: false,
  coachNotesDone: false,
  coachHintDone: false,
  ruleCardSudokuXSeen: false,
  ruleCardWindokuSeen: false,
  ruleCardEvenOddSeen: false,
  ruleCardKillerSeen: false,
};

export const FLAGS_ALL_SEEN: OnboardingFlags = {
  hasSeenIntro: true,
  coachDigitPadDone: true,
  coachNotesDone: true,
  coachHintDone: true,
  ruleCardSudokuXSeen: true,
  ruleCardWindokuSeen: true,
  ruleCardEvenOddSeen: true,
  ruleCardKillerSeen: true,
};

/** Pure: coerce whatever was stored into flags. Anything not a plain `true` reads as "not seen". */
export function parseOnboardingFlags(raw: unknown): OnboardingFlags {
  if (typeof raw !== 'object' || raw === null) return { ...FLAGS_NONE_SEEN };
  const o = raw as Record<string, unknown>;
  return {
    hasSeenIntro: o.hasSeenIntro === true,
    coachDigitPadDone: o.coachDigitPadDone === true,
    coachNotesDone: o.coachNotesDone === true,
    coachHintDone: o.coachHintDone === true,
    ruleCardSudokuXSeen: o.ruleCardSudokuXSeen === true,
    ruleCardWindokuSeen: o.ruleCardWindokuSeen === true,
    ruleCardEvenOddSeen: o.ruleCardEvenOddSeen === true,
    ruleCardKillerSeen: o.ruleCardKillerSeen === true,
  };
}

/**
 * Web read with an injectable `getItem` so the failure branches are
 * unit-testable: getItem THROWING is a storage failure (all seen); a missing
 * key or unparseable JSON is merely absent/corrupt data (none seen).
 */
export function readWebFlags(getItem: (key: string) => string | null): OnboardingFlags {
  let raw: string | null;
  try {
    raw = getItem(ONBOARDING_WEB_STORAGE_KEY);
  } catch {
    return { ...FLAGS_ALL_SEEN };
  }
  if (raw == null) return { ...FLAGS_NONE_SEEN };
  try {
    return parseOnboardingFlags(JSON.parse(raw));
  } catch {
    return { ...FLAGS_NONE_SEEN };
  }
}
