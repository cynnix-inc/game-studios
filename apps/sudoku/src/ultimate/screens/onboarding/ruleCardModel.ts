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
export type RuleCardVariant = 'sudoku-x' | 'windoku';

/** The rule card a play variant should show, or null (classic). */
export function ruleCardVariantFor(variant: PlayVariant): RuleCardVariant | null {
  if (variant === 'sudoku-x' || variant === 'windoku') return variant;
  return null;
}

/** Which persisted flag retires which card. */
export function ruleCardFlagKey(variant: RuleCardVariant): keyof OnboardingFlags {
  return variant === 'sudoku-x' ? 'ruleCardSudokuXSeen' : 'ruleCardWindokuSeen';
}

export type RuleCardSeenMap = Record<RuleCardVariant, boolean>;

export function seenMapFromFlags(flags: OnboardingFlags): RuleCardSeenMap {
  return {
    'sudoku-x': flags.ruleCardSudokuXSeen,
    windoku: flags.ruleCardWindokuSeen,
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
  return {
    title: 'Windoku: the shaded boxes count',
    body: `Normal Sudoku rules apply — plus: ${extraRuleLine('windoku') ?? ''}`,
    dismissLabel: 'Dismiss Windoku rules',
  };
}
