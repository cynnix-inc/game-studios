/**
 * Pure model for the one-time variant rule card: a single dismissible card
 * shown over the top of the board the first time a player opens a variant
 * whose rules differ from classic. Classic gets no card — its rules are the
 * ones the intro already covers. Seen-state is persisted per-variant alongside
 * the coach flags (see onboardingFlagsModel.ts), so the card appears once per
 * device per variant, ever.
 */

import { extraRuleLine, type PlayVariant } from '../game/variantRules';
import type { OnboardingFlags } from './onboardingFlagsModel';

/** The variants that carry a rule card. Deliberately narrower than PlayVariant. */
export type RuleCardVariant = 'sudoku-x' | 'windoku' | 'even-odd' | 'killer';

/** The rule card a play variant should show, or null (classic). */
export function ruleCardVariantFor(variant: PlayVariant): RuleCardVariant | null {
  if (variant === 'sudoku-x' || variant === 'windoku' || variant === 'even-odd' || variant === 'killer') {
    return variant;
  }
  return null;
}

/** Which persisted flag retires which card. */
export function ruleCardFlagKey(variant: RuleCardVariant): keyof OnboardingFlags {
  if (variant === 'sudoku-x') return 'ruleCardSudokuXSeen';
  if (variant === 'windoku') return 'ruleCardWindokuSeen';
  if (variant === 'even-odd') return 'ruleCardEvenOddSeen';
  return 'ruleCardKillerSeen';
}

export type RuleCardSeenMap = Record<RuleCardVariant, boolean>;

export function seenMapFromFlags(flags: OnboardingFlags): RuleCardSeenMap {
  return {
    'sudoku-x': flags.ruleCardSudokuXSeen,
    windoku: flags.ruleCardWindokuSeen,
    'even-odd': flags.ruleCardEvenOddSeen,
    killer: flags.ruleCardKillerSeen,
  };
}

export type RuleCardContent = {
  title: string;
  body: string;
  /** Accessibility label for the card's dismiss button (unique per variant). */
  dismissLabel: string;
};

/**
 * Copy lives here, not in JSX, so tests can pin it. The body leads with
 * "normal Sudoku rules" then states the variant's extra rule in the shared
 * vocabulary from variantRules.ts (extraRuleLine).
 */
export function ruleCardContent(variant: RuleCardVariant): RuleCardContent {
  if (variant === 'sudoku-x') {
    return {
      title: 'Sudoku X: the diagonals count',
      body: `Normal Sudoku rules apply — plus: ${extraRuleLine('sudoku-x') ?? ''}`,
      dismissLabel: 'Dismiss Sudoku X rules',
    };
  }
  if (variant === 'windoku') {
    return {
      title: 'Windoku: the shaded boxes count',
      body: `Normal Sudoku rules apply — plus: ${extraRuleLine('windoku') ?? ''}`,
      dismissLabel: 'Dismiss Windoku rules',
    };
  }
  if (variant === 'even-odd') {
    return {
      title: 'Even/Odd: circles are even',
      body: `Normal Sudoku rules apply — plus: ${extraRuleLine('even-odd') ?? ''}`,
      dismissLabel: 'Dismiss Even/Odd rules',
    };
  }
  return {
    title: 'Killer: the cages add up',
    body: `Normal Sudoku rules apply — plus: ${extraRuleLine('killer') ?? ''}`,
    dismissLabel: 'Dismiss Killer rules',
  };
}
