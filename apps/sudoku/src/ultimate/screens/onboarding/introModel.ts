/**
 * Pure model for the three-panel first-run intro. The panels themselves are
 * fixed content (see OnboardingIntroScreen); this module owns the navigation
 * arithmetic, the screen-reader announcements, and the mapping from panel 3's
 * choices to game starts — so all of it is unit-testable without rendering.
 */

export type IntroPanel = 1 | 2 | 3;

export const INTRO_PANEL_COUNT = 3;

export function nextIntroPanel(panel: IntroPanel): IntroPanel {
  return panel === 1 ? 2 : 3;
}

export function prevIntroPanel(panel: IntroPanel): IntroPanel {
  return panel === 3 ? 2 : 1;
}

export type IntroStartChoice = 'new' | 'sometimes' | 'daily';

/**
 * Panel 3's routing, mirroring the exact live paths:
 * - Free Play starts go through `newPuzzle` + SELECT_DIFFICULTY (what
 *   FreePlaySetupScreen dispatches);
 * - the daily goes through `loadTodayDaily` + START_DAILY (what the menu's
 *   daily card dispatches). No new navigation machinery.
 */
export type IntroStartAction = { kind: 'freePlay'; difficulty: 'novice' | 'skilled' } | { kind: 'daily' };

export function introStartAction(choice: IntroStartChoice): IntroStartAction {
  if (choice === 'new') return { kind: 'freePlay', difficulty: 'novice' };
  if (choice === 'sometimes') return { kind: 'freePlay', difficulty: 'skilled' };
  return { kind: 'daily' };
}

/** Announced via the shared polite live region whenever a panel becomes current. */
export function introPanelAnnouncement(panel: IntroPanel): string {
  if (panel === 1) return 'Welcome to Ultimate Sudoku, step 1 of 3: what you get.';
  if (panel === 2) return 'Step 2 of 3: how to play.';
  return 'Step 3 of 3: pick your start.';
}
