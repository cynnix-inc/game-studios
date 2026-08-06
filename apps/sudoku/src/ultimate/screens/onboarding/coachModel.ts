/**
 * Pure model for the one-time coach layer: three anchored tips shown on the
 * first game (digit pad, Notes toggle, Hint button). One tip is visible at a
 * time, in a fixed order; each is retired forever by the first interaction
 * with its target OR its own dismiss control, and retirement is persisted
 * per-tip alongside `hasSeenIntro` (see onboardingFlags.ts).
 */

import type { OnboardingFlags } from './onboardingFlagsModel';

export type CoachTipId = 'digitPad' | 'notes' | 'hint';

/** Presentation order: input first, then notes, then help. */
export const COACH_TIP_ORDER: readonly CoachTipId[] = ['digitPad', 'notes', 'hint'];

export type CoachDoneMap = Record<CoachTipId, boolean>;

/** The single tip that should be visible right now (first undone in order), or null when finished. */
export function activeCoachTip(done: CoachDoneMap): CoachTipId | null {
  for (const id of COACH_TIP_ORDER) {
    if (!done[id]) return id;
  }
  return null;
}

/** Which persisted flag retires which tip. */
export function coachFlagKey(id: CoachTipId): keyof OnboardingFlags {
  if (id === 'digitPad') return 'coachDigitPadDone';
  if (id === 'notes') return 'coachNotesDone';
  return 'coachHintDone';
}

export function doneMapFromFlags(flags: OnboardingFlags): CoachDoneMap {
  return {
    digitPad: flags.coachDigitPadDone,
    notes: flags.coachNotesDone,
    hint: flags.coachHintDone,
  };
}

export type CoachTipContent = {
  title: string;
  body: string;
  /** Accessibility label for the tip's dismiss button (unique per tip). */
  dismissLabel: string;
};

/** Copy lives here, not in JSX, so tests can pin it and screens stay thin. */
export function coachTipContent(id: CoachTipId): CoachTipContent {
  if (id === 'digitPad') {
    return {
      title: 'Enter numbers here',
      body: 'Tap a square on the board, then tap a number below to fill it in.',
      dismissLabel: 'Dismiss tip: enter numbers',
    };
  }
  if (id === 'notes') {
    return {
      title: 'Pencil in notes',
      body: 'Notes lets you jot small candidate numbers in a square while you think.',
      dismissLabel: 'Dismiss tip: notes',
    };
  }
  return {
    title: 'Hints that teach',
    body: 'Stuck? Hint walks you through the next move using real, named techniques.',
    dismissLabel: 'Dismiss tip: hints',
  };
}
