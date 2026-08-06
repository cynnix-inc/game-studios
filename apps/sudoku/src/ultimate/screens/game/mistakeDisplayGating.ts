/**
 * Mistake display (owner-approved batch 2026-08-06): how wrongness is SHOWN on the board.
 *
 * Display-only, by contract: mistake counting, lives, scoring and telemetry are identical in every
 * mode — a wrong entry always costs a life exactly as it does today. This module only decides what
 * the player is allowed to see about it. The three modes (persisted as
 * `extra.gameplay.mistakeDisplay`, see settingsModel.ts):
 *
 * - 'finished' (newspaper style): no ambient wrongness UI at all. No rule-conflict highlighting,
 *   no wrong-entry flash. The board only judges you at the end.
 * - 'collision' (DEFAULT — the shipped behaviour, unchanged): visible rule conflicts (duplicates
 *   in a row/column/box/diagonal) highlight persistently until fixed; a wrong-but-consistent entry
 *   flashes the error treatment for ~1.5s when it costs a life (wrongEntryFlash.ts).
 * - 'full' (check against solution): everything in 'collision' PLUS any entry that differs from
 *   the solution stays marked with the error treatment until corrected. The flash is deliberately
 *   OFF in this mode, not merely redundant: the same cell is already persistently marked the
 *   moment the mistake happens, so a timed copy of the identical treatment would only add a
 *   confusing "red that expires while the red stays". Persistent supersedes transient, explicitly.
 *
 * Convention basis: sudoku.coach ships this exact three-way control; NYT defaults to no checking.
 * We default to the middle because this is a ranked game and 'collision' is today's behaviour.
 */

import type { MistakeDisplay } from '../../../services/settingsModel';

export type MistakeDisplayGating = {
  /** Show persistent rule-conflict highlighting (duplicates in a row/column/box/diagonal). */
  showConflicts: boolean;
  /** Show the ~1.5s wrong-entry flash when a counted mistake happens (wrongEntryFlash.ts). */
  flashEnabled: boolean;
  /** Persistently mark every entry that differs from the solution until corrected. */
  markSolutionWrong: boolean;
};

/** What each mode is allowed to show. 'collision' MUST equal today's shipped behaviour. */
export function mistakeDisplayGating(mode: MistakeDisplay): MistakeDisplayGating {
  if (mode === 'finished') {
    return { showConflicts: false, flashEnabled: false, markSolutionWrong: false };
  }
  if (mode === 'full') {
    // flashEnabled false is a decision, not an omission: persistent marking supersedes the flash
    // (see the module comment). Everything the flash would say is already permanently on screen.
    return { showConflicts: true, flashEnabled: false, markSolutionWrong: true };
  }
  // 'collision' — the default and the pre-setting behaviour, bit for bit.
  return { showConflicts: true, flashEnabled: true, markSolutionWrong: false };
}

/**
 * Every non-given filled cell whose entry differs from the solution ('full' mode's persistent
 * set). Computed ONCE per board change and memoised by the caller — cells then answer membership
 * with a Set lookup instead of each comparing itself to the solution on every render.
 *
 * Returns null when the gating does not ask for it, so callers can pass the result straight
 * through as an optional prop without a mode check of their own.
 */
export function solutionWrongCells(args: {
  gating: MistakeDisplayGating;
  puzzle: ReadonlyArray<number>;
  solution: ReadonlyArray<number>;
  givensMask: ReadonlyArray<boolean>;
}): ReadonlySet<number> | null {
  if (!args.gating.markSolutionWrong) return null;
  const out = new Set<number>();
  const n = Math.min(args.puzzle.length, 81);
  for (let i = 0; i < n; i++) {
    if (args.givensMask[i]) continue;
    const v = args.puzzle[i] ?? 0;
    if (v === 0) continue;
    if (v !== args.solution[i]) out.add(i);
  }
  return out;
}
