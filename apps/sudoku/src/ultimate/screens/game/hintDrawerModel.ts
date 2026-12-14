/**
 * Model for the in-game drawer's hint controls (owner-approved batch 2026-08-06).
 *
 * The drawer used to show a fake dropdown ("Hint Type") that opened a modal picker — a picker
 * inside a modal inside a drawer, three layers to change one setting. The restructure puts the
 * controls directly inline:
 *
 * - "Hint mode": four segmented chips (Direct / Logic / Assist / Escalate). A mode changes what
 *   the toolbar Hint button does; the current mode is visibly selected. Persistence is unchanged
 *   (setGameplaySettings → updateLocalSettings, same as before).
 * - "One-time helpers": Check Square / Check Board / Show Next Move as three visible rows. These
 *   are NOT modes — pressing one performs the hint once, right now (resuming the run first, since
 *   the store rightly refuses hint actions while the timer is frozen).
 *
 * Convention basis: one hint button, one behaviour; check actions must be discoverable, not nested
 * behind a picker-in-a-modal.
 *
 * This module is the pure part — the rows and chips the drawer renders — so labels, ordering,
 * selection and the disabled rule are unit-testable without a renderer.
 */

import { computeScoreMs, type HintType } from '@cynnix-studios/sudoku-core';
import type { HintMode } from '../../../services/settingsModel';

export const HINT_HELP = 'Logic explains a technique. Assist shows possible digits for an empty square. Direct places the answer. Escalate offers those steps in order, one tap at a time.';

export function hintCost(kind: HintType) {
  const ms = computeScoreMs({ raw_time_ms: 0, mistakes_count: 0, hint_breakdown: { [kind]: 1 } });
  return '+' + ms / 1000 + 's';
}

export function toolbarHint(mode: HintMode, step: number, autoCandidates: boolean) {
  const action = mode === 'escalate' ? (step === 0 ? 'logic' : step === 1 ? 'assist' : 'direct') : mode;
  if (action === 'logic') return { action, label: 'Hint', cost: hintCost('explain_technique') };
  if (action === 'assist') return { action, label: 'Assist', cost: autoCandidates ? 'Free' : hintCost('show_candidates') };
  return { action, label: 'Reveal', cost: hintCost('reveal_cell_value') };
}

/** Render order of the segmented chips. */
export const HINT_MODES: readonly HintMode[] = ['direct', 'logic', 'assist', 'escalate'];

export function hintModeLabel(mode: HintMode): string {
  if (mode === 'direct') return 'Direct';
  if (mode === 'logic') return 'Logic';
  if (mode === 'assist') return 'Assist';
  return 'Escalate';
}

export type HintModeChip = {
  mode: HintMode;
  /** Visible text AND accessibility label (identical on purpose: what you see is what you hear). */
  label: string;
  /** Exactly one chip is selected: the persisted hint mode. */
  selected: boolean;
};

export function hintModeChips(current: HintMode): HintModeChip[] {
  return HINT_MODES.map((mode) => ({ mode, label: hintModeLabel(mode), selected: mode === current }));
}

export type OneTimeHelperKind = 'check_selected_cell' | 'check_whole_board' | 'highlight_next_move';

export type OneTimeHelperRow = {
  kind: OneTimeHelperKind;
  /** Visible text AND accessibility label. */
  label: string;
  /** The honest one-liner: what the helper does and, as importantly, what it never reveals. */
  description: string;
  /**
   * Disabled rather than hidden when unavailable, so the requirement is discoverable. Only Check
   * Square has a precondition (one of the player's own entries selected — see checkHints.ts).
   */
  disabled: boolean;
};

export function oneTimeHelperRows(args: { checkCellAvailable: boolean }): OneTimeHelperRow[] {
  return [
    {
      kind: 'check_selected_cell',
      label: 'Check Square',
      description:
        'Says whether the selected square is right or wrong — never the value. Needs one of your own entries selected.',
      disabled: !args.checkCellAvailable,
    },
    {
      kind: 'check_whole_board',
      label: 'Check Board',
      description: 'Counts how many of your entries are wrong — never which ones.',
      disabled: false,
    },
    {
      kind: 'highlight_next_move',
      label: 'Show Next Move',
      description: 'Selects the square where the next move is. No explanation — that is the Logic hint.',
      disabled: false,
    },
  ];
}
