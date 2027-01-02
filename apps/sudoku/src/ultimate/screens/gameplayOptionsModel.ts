import {
  MISTAKE_DISPLAY_DEFAULT,
  MISTAKE_DISPLAY_VALUES,
  type HintMode,
  type MistakeDisplay,
} from '../../services/settingsModel';

/**
 * Settings screen (Gameplay section) — pure option models for the inline
 * choice controls. Kept out of JSX so the labels/order/default flags are
 * testable without rendering.
 */

export type HintModeOption = { value: HintMode; label: string };

/** Ordered as rendered, left to right. */
export const HINT_MODE_OPTIONS: readonly HintModeOption[] = [
  { value: 'direct', label: 'Direct' },
  { value: 'logic', label: 'Logic' },
  { value: 'assist', label: 'Assist' },
  { value: 'escalate', label: 'Escalate' },
];

/**
 * One line per hint mode, shown under each choice (Settings and the pause menu). Settings has no
 * help text, but these stay: the names alone don't say what a hint gives away.
 */
export const HINT_MODE_HELP: Record<HintMode, string> = {
  logic: 'Get a question about the next move.',
  assist: 'See the possible digits for the selected square.',
  escalate: 'Start with a question, then see candidates, then reveal the answer.',
  direct: 'Fill the selected square with the answer.',
};

export type MistakeDisplayOption = {
  value: MistakeDisplay;
  label: string;
  isDefault: boolean;
};

/**
 * Owner-approved names (sudoku.coach-style three-way control). Display-only:
 * mistake counting, lives, scoring and telemetry are identical in every mode.
 */
const MISTAKE_DISPLAY_LABELS: Record<MistakeDisplay, string> = {
  finished: 'Only when finished',
  collision: 'Show conflicts',
  full: 'Show wrong entries',
};

/**
 * Built from MISTAKE_DISPLAY_VALUES so the rendered order and exhaustiveness
 * always match the settings model; the Record above makes a missing name a
 * compile error.
 */
export const MISTAKE_DISPLAY_OPTIONS: readonly MistakeDisplayOption[] = MISTAKE_DISPLAY_VALUES.map((value) => ({
  value,
  label: MISTAKE_DISPLAY_LABELS[value],
  isDefault: value === MISTAKE_DISPLAY_DEFAULT,
}));
